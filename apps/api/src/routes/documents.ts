import { Router, Request, Response } from 'express';
import multer from 'multer';
import { query, withTransaction } from '../db/pool';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { processDocumentIngestion } from '../services/ingestion';
import { deleteStoredFile, saveUserFile } from '../services/storage';

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB limit
});

interface DocumentGroupRow {
  groupId: string;
  groupName: string;
  documentId: string;
  filename: string;
  version: number;
  status: 'processing' | 'ready' | 'failed';
  pageCount: number;
  sizeBytes: number;
  summary: string | null;
  suggestedQuestions: string[];
  warning: string | null;
  errorMessage: string | null;
  createdAt: string;
  versionCount: number;
}

router.get('/', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;

  const result = await query<DocumentGroupRow>(
    `SELECT
       g.id AS "groupId",
       g.name AS "groupName",
       d.id AS "documentId",
       d.filename,
       d.version,
       d.status,
       d.page_count AS "pageCount",
       d.size_bytes AS "sizeBytes",
       d.summary,
       d.suggested_questions AS "suggestedQuestions",
       d.warning,
       d.error_message AS "errorMessage",
       d.created_at AS "createdAt",
       (SELECT COUNT(*)::int FROM documents d2 WHERE d2.group_id = g.id AND d2.user_id = $1) AS "versionCount"
     FROM document_groups g
     INNER JOIN documents d ON d.group_id = g.id AND d.is_active = true
     WHERE g.user_id = $1 AND d.user_id = $1
     ORDER BY g.updated_at DESC`,
    [userId]
  );

  res.json({ documents: result.rows });
});

router.post('/upload', upload.single('file'), async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  const requestedGroupId =
    typeof req.body?.groupId === 'string' && req.body.groupId.trim()
      ? req.body.groupId.trim()
      : null;

  const { storagePath, contentHash } = await saveUserFile(
    userId,
    file.originalname,
    file.buffer
  );

  try {
    const created = await withTransaction(async (client) => {
      let groupId = requestedGroupId;

      if (groupId) {
        // Verify ownership before replacing a version
        const existingGroup = await client.query<{ id: string }>(
          'SELECT id FROM document_groups WHERE id = $1 AND user_id = $2',
          [groupId, userId]
        );
        if (existingGroup.rowCount === 0) {
          throw new Error('NOT_FOUND');
        }
      } else {
        // Auto-match existing document group with the same filename for seamless version replacement
        const matchedByName = await client.query<{ id: string }>(
          'SELECT id FROM document_groups WHERE user_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1',
          [userId, file.originalname]
        );
        if (matchedByName.rows[0]) {
          groupId = matchedByName.rows[0].id;
        }
      }

      let nextVersion = 1;
      if (groupId) {
        const versionRes = await client.query<{ max_version: number }>(
          'SELECT COALESCE(MAX(version), 0)::int AS max_version FROM documents WHERE group_id = $1 AND user_id = $2',
          [groupId, userId]
        );
        nextVersion = (versionRes.rows[0]?.max_version ?? 0) + 1;

        // Immediately deactivate prior versions inside the transaction so stale answers can NEVER be served
        await client.query(
          'UPDATE documents SET is_active = false WHERE group_id = $1 AND user_id = $2 AND is_active = true',
          [groupId, userId]
        );
        await client.query(
          'UPDATE document_groups SET name = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3',
          [file.originalname, groupId, userId]
        );
      } else {
        const groupInsert = await client.query<{ id: string }>(
          'INSERT INTO document_groups (user_id, name) VALUES ($1, $2) RETURNING id',
          [userId, file.originalname]
        );
        groupId = groupInsert.rows[0].id;
      }

      const docInsert = await client.query<{
        id: string;
        version: number;
        status: string;
      }>(
        `INSERT INTO documents (
           group_id, user_id, filename, mime_type, size_bytes,
           storage_path, content_hash, version, is_active, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, 'processing')
         RETURNING id, version, status`,
        [
          groupId,
          userId,
          file.originalname,
          file.mimetype || 'application/octet-stream',
          file.size,
          storagePath,
          contentHash,
          nextVersion,
        ]
      );

      return {
        groupId,
        documentId: docInsert.rows[0].id,
        version: docInsert.rows[0].version,
        status: docInsert.rows[0].status,
      };
    });

    // Fire-and-forget async ingestion; client polls /api/documents until status === 'ready'
    void processDocumentIngestion({
      documentId: created.documentId,
      userId,
      filename: file.originalname,
      mimeType: file.mimetype || 'application/octet-stream',
      buffer: file.buffer,
    });

    res.status(202).json({
      groupId: created.groupId,
      documentId: created.documentId,
      filename: file.originalname,
      version: created.version,
      status: created.status,
    });
  } catch (err: unknown) {
    await deleteStoredFile(storagePath).catch(() => undefined);
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Document group not found' });
      return;
    }
    res.status(500).json({ error: 'Failed to upload document' });
  }
});

/**
 * Hard cascading delete: removes the document group, all versions, all vector chunks,
 * and every stored raw file on disk.
 */
router.delete('/:groupId', async (req: Request, res: Response) => {
  const { userId } = req as AuthenticatedRequest;
  const { groupId } = req.params;

  const removedFiles = await withTransaction(async (client) => {
    const filesRes = await client.query<{ storage_path: string }>(
      'SELECT storage_path FROM documents WHERE group_id = $1 AND user_id = $2',
      [groupId, userId]
    );

    const deleteRes = await client.query(
      'DELETE FROM document_groups WHERE id = $1 AND user_id = $2',
      [groupId, userId]
    );

    if (deleteRes.rowCount === 0) {
      return null;
    }

    return filesRes.rows.map((r) => r.storage_path);
  });

  if (removedFiles === null) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  let filesUnlinked = 0;
  for (const filePath of removedFiles) {
    const deleted = await deleteStoredFile(filePath).catch(() => false);
    if (deleted) filesUnlinked++;
  }

  res.json({
    deleted: true,
    versionsRemoved: removedFiles.length,
    filesRemoved: filesUnlinked,
  });
});

export default router;
