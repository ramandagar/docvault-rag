import { query } from '../db/pool';

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  groupId: string;
  filename: string;
  version: number;
  pageNumber: number;
  chunkType: 'text' | 'table';
  sectionHeading: string | null;
  content: string;
  vectorSimilarity: number;
  ftsRank: number;
  rrfScore: number;
}

export interface RankedCandidate {
  id: string;
  vectorRank?: number;
  ftsRank?: number;
  vectorSimilarity: number;
  ftsScore: number;
}

/**
 * Pure Reciprocal Rank Fusion (RRF) helper used both in testing and ranking verification.
 */
export function computeRrfScore(
  vectorRank?: number,
  ftsRank?: number,
  k = 60
): number {
  const vecPart = vectorRank !== undefined ? 1 / (k + vectorRank) : 0;
  const ftsPart = ftsRank !== undefined ? 1 / (k + ftsRank) : 0;
  return vecPart + ftsPart;
}

export function formatPgVector(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

/**
 * Builds the tenant-isolated, active-version-only hybrid search SQL query.
 * CRITICAL SECURITY INVARIANT:
 * `d.user_id = $1 AND d.is_active = true AND d.status = 'ready'` is enforced
 * INSIDE both CTEs before any ranking or LIMIT is applied.
 */
export function buildHybridSearchSql(filterByGroups: boolean): string {
  const groupClause = filterByGroups ? 'AND d.group_id = ANY($5::uuid[])' : '';

  return `
    WITH vector_hits AS (
      SELECT
        c.id,
        1 - (c.embedding <=> $2::vector) AS vector_similarity,
        ROW_NUMBER() OVER (ORDER BY c.embedding <=> $2::vector ASC) AS vec_rank
      FROM chunks c
      INNER JOIN documents d ON d.id = c.document_id
      WHERE d.user_id = $1
        AND c.user_id = $1
        AND d.is_active = true
        AND d.status = 'ready'
        ${groupClause}
      ORDER BY c.embedding <=> $2::vector ASC
      LIMIT 25
    ),
    fts_hits AS (
      SELECT
        c.id,
        ts_rank_cd(c.tsv, websearch_to_tsquery('english', $3)) AS fts_rank_score,
        ROW_NUMBER() OVER (ORDER BY ts_rank_cd(c.tsv, websearch_to_tsquery('english', $3)) DESC) AS fts_rank
      FROM chunks c
      INNER JOIN documents d ON d.id = c.document_id
      WHERE d.user_id = $1
        AND c.user_id = $1
        AND d.is_active = true
        AND d.status = 'ready'
        AND c.tsv @@ websearch_to_tsquery('english', $3)
        ${groupClause}
      ORDER BY fts_rank_score DESC
      LIMIT 25
    ),
    combined AS (
      SELECT
        COALESCE(v.id, f.id) AS chunk_id,
        COALESCE(v.vector_similarity, 0) AS vector_similarity,
        COALESCE(f.fts_rank_score, 0) AS fts_rank_score,
        (COALESCE(1.0 / (60 + v.vec_rank), 0) + COALESCE(1.0 / (60 + f.fts_rank), 0)) AS rrf_score
      FROM vector_hits v
      FULL OUTER JOIN fts_hits f ON v.id = f.id
    )
    SELECT
      c.id AS "chunkId",
      c.document_id AS "documentId",
      d.group_id AS "groupId",
      d.filename,
      d.version,
      c.page_number AS "pageNumber",
      c.chunk_type AS "chunkType",
      c.section_heading AS "sectionHeading",
      c.content,
      comb.vector_similarity AS "vectorSimilarity",
      comb.fts_rank_score AS "ftsRank",
      comb.rrf_score AS "rrfScore"
    FROM combined comb
    INNER JOIN chunks c ON c.id = comb.chunk_id
    INNER JOIN documents d ON d.id = c.document_id
    WHERE d.user_id = $1
      AND d.is_active = true
    ORDER BY comb.rrf_score DESC, comb.vector_similarity DESC
    LIMIT $4;
  `;
}

export async function hybridSearchChunks(params: {
  userId: string;
  queryEmbedding: number[];
  queryText: string;
  limit?: number;
  documentGroupIds?: string[];
}): Promise<RetrievedChunk[]> {
  const limit = params.limit ?? 8;
  const hasGroupFilter =
    Array.isArray(params.documentGroupIds) && params.documentGroupIds.length > 0;

  const sql = buildHybridSearchSql(hasGroupFilter);
  const queryParams: unknown[] = [
    params.userId,
    formatPgVector(params.queryEmbedding),
    params.queryText,
    limit,
  ];

  if (hasGroupFilter) {
    queryParams.push(params.documentGroupIds);
  }

  const result = await query<RetrievedChunk>(sql, queryParams);
  return result.rows.map((row) => ({
    ...row,
    vectorSimilarity: Number(row.vectorSimilarity),
    ftsRank: Number(row.ftsRank),
    rrfScore: Number(row.rrfScore),
  }));
}
