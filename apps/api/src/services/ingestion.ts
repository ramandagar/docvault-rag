import { query, withTransaction } from '../db/pool';
import { chunkParsedBlocks } from './chunker';
import { embedTexts, generateDocumentBrief } from './llm';
import { parseDocumentBuffer } from './parser';
import { formatPgVector } from './retrieval';

export async function processDocumentIngestion(params: {
  documentId: string;
  userId: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<void> {
  try {
    const parsed = await parseDocumentBuffer(
      params.buffer,
      params.filename,
      params.mimeType
    );

    const chunks = chunkParsedBlocks(parsed.blocks);

    if (chunks.length === 0) {
      await query(
        `UPDATE documents
         SET status = 'ready',
             page_count = $1,
             warning = $2,
             summary = $3,
             suggested_questions = '[]'::jsonb
         WHERE id = $4 AND user_id = $5`,
        [
          parsed.pageCount,
          parsed.warning || 'No extractable text was found in this document.',
          'No selectable text could be extracted from this file.',
          params.documentId,
          params.userId,
        ]
      );
      return;
    }

    const embeddings = await embedTexts(chunks.map((c) => c.content));

    const sampleText = chunks
      .slice(0, 6)
      .map((c) => c.content)
      .join('\n\n');
    const brief = await generateDocumentBrief(params.filename, sampleText);

    await withTransaction(async (client) => {
      // Confirm document was not hard-deleted while ingestion was running
      const check = await client.query<{ id: string }>(
        'SELECT id FROM documents WHERE id = $1 AND user_id = $2',
        [params.documentId, params.userId]
      );
      if (check.rowCount === 0) {
        return;
      }

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const embedding = embeddings[i];
        await client.query(
          `INSERT INTO chunks (
             document_id, user_id, chunk_index, page_number,
             chunk_type, section_heading, content, token_count, embedding
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector)`,
          [
            params.documentId,
            params.userId,
            chunk.chunkIndex,
            chunk.pageNumber,
            chunk.chunkType,
            chunk.sectionHeading,
            chunk.content,
            chunk.tokenCount,
            formatPgVector(embedding),
          ]
        );
      }

      await client.query(
        `UPDATE documents
         SET status = 'ready',
             page_count = $1,
             warning = $2,
             summary = $3,
             suggested_questions = $4::jsonb
         WHERE id = $5 AND user_id = $6`,
        [
          parsed.pageCount,
          parsed.warning,
          brief.summary,
          JSON.stringify(brief.suggestedQuestions),
          params.documentId,
          params.userId,
        ]
      );
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown ingestion failure';
    await query(
      `UPDATE documents
       SET status = 'failed',
           error_message = $1
       WHERE id = $2 AND user_id = $3`,
      [message.slice(0, 500), params.documentId, params.userId]
    );
  }
}
