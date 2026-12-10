import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../db/pool';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { answerQuestionWithRag } from '../services/rag';

const router = Router();
router.use(requireAuth);

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

const askSchema = z.object({
  question: z.string().trim().min(1, 'Question cannot be empty').max(4000),
  documentGroupIds: z.array(z.string().uuid()).optional(),
});

router.get('/conversations', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;
  const result = await query<{
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
  }>(
    `SELECT id, title, created_at AS "createdAt", updated_at AS "updatedAt"
     FROM conversations
     WHERE user_id = $1
     ORDER BY updated_at DESC`,
    [userId]
  );
  res.json({ conversations: result.rows });
});

router.post('/conversations', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;
  const parsed = createConversationSchema.safeParse(req.body || {});
  const title = parsed.success && parsed.data.title ? parsed.data.title : 'New Conversation';

  const result = await query<{
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
  }>(
    `INSERT INTO conversations (user_id, title)
     VALUES ($1, $2)
     RETURNING id, title, created_at AS "createdAt", updated_at AS "updatedAt"`,
    [userId, title]
  );
  res.status(201).json({ conversation: result.rows[0] });
});

router.delete('/conversations/:id', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;
  const result = await query(
    'DELETE FROM conversations WHERE id = $1 AND user_id = $2',
    [req.params.id, userId]
  );
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json({ deleted: true });
});

router.get('/conversations/:id/messages', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;

  const conv = await query(
    'SELECT id FROM conversations WHERE id = $1 AND user_id = $2',
    [req.params.id, userId]
  );
  if (conv.rowCount === 0) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }

  const messages = await query<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    citations: unknown[];
    abstained: boolean;
    createdAt: string;
  }>(
    `SELECT id, role, content, citations, abstained, created_at AS "createdAt"
     FROM messages
     WHERE conversation_id = $1 AND user_id = $2
     ORDER BY created_at ASC`,
    [req.params.id, userId]
  );

  res.json({ messages: messages.rows });
});

router.post('/conversations/:id/ask', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;
  const conversationId = req.params.id;

  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question' });
    return;
  }

  const convRes = await query<{ id: string; title: string }>(
    'SELECT id, title FROM conversations WHERE id = $1 AND user_id = $2',
    [conversationId, userId]
  );
  const conversation = convRes.rows[0];
  if (!conversation) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }

  const { question, documentGroupIds } = parsed.data;

  // Fetch recent conversation history for follow-up context
  const historyRes = await query<{ role: 'user' | 'assistant'; content: string }>(
    `SELECT role, content
     FROM messages
     WHERE conversation_id = $1 AND user_id = $2
     ORDER BY created_at DESC
     LIMIT 6`,
    [conversationId, userId]
  );
  const history = historyRes.rows.reverse();

  // Persist user message
  const userMsgRes = await query<{ id: string; createdAt: string }>(
    `INSERT INTO messages (conversation_id, user_id, role, content)
     VALUES ($1, $2, 'user', $3)
     RETURNING id, created_at AS "createdAt"`,
    [conversationId, userId, question]
  );

  try {
    const ragResult = await answerQuestionWithRag({
      userId,
      question,
      history,
      documentGroupIds,
    });

    const assistantMsgRes = await query<{ id: string; createdAt: string }>(
      `INSERT INTO messages (conversation_id, user_id, role, content, citations, abstained)
       VALUES ($1, $2, 'assistant', $3, $4::jsonb, $5)
       RETURNING id, created_at AS "createdAt"`,
      [
        conversationId,
        userId,
        ragResult.answer,
        JSON.stringify(ragResult.citations),
        ragResult.abstained,
      ]
    );

    // Auto-title conversation on first question
    if (conversation.title === 'New Conversation') {
      const autoTitle = question.slice(0, 64) + (question.length > 64 ? '…' : '');
      await query(
        'UPDATE conversations SET title = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3',
        [autoTitle, conversationId, userId]
      );
    } else {
      await query(
        'UPDATE conversations SET updated_at = NOW() WHERE id = $1 AND user_id = $2',
        [conversationId, userId]
      );
    }

    res.json({
      userMessage: {
        id: userMsgRes.rows[0].id,
        role: 'user',
        content: question,
        citations: [],
        abstained: false,
        createdAt: userMsgRes.rows[0].createdAt,
      },
      assistantMessage: {
        id: assistantMsgRes.rows[0].id,
        role: 'assistant',
        content: ragResult.answer,
        citations: ragResult.citations,
        abstained: ragResult.abstained,
        createdAt: assistantMsgRes.rows[0].createdAt,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate answer';
    res.status(500).json({ error: message });
  }
});

export default router;
