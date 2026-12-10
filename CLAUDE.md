# CLAUDE.md — DocVault Engineering Rules

## Architecture & Stack
- **Monorepo:** `apps/web` (Next.js 14 App Router + Tailwind CSS), `apps/api` (Express + TypeScript), `services/parser` (FastAPI + pdfplumber), `db/init.sql` (PostgreSQL 16 + pgvector + tsvector).
- **Single Source of Truth:** All metadata, document versions, chunks, embeddings, and full-text indexes live in PostgreSQL. Never add a second vector database.

## Non-Negotiable Security & Data Invariants
1. **Tenant Isolation Everywhere:** Every SQL query touching `document_groups`, `documents`, `chunks`, `conversations`, or `messages` MUST filter by `user_id = $1` derived exclusively from `req.userId` (verified JWT cookie). NEVER trust `userId` from `req.body` or `req.params`.
2. **Pre-Filter Vector & FTS Queries:** In `apps/api/src/services/retrieval.ts`, `d.user_id = $1 AND c.user_id = $1 AND d.is_active = true AND d.status = 'ready'` MUST be inside both `vector_hits` and `fts_hits` CTEs BEFORE `ORDER BY ... LIMIT`. Never post-filter in application code.
3. **One Active Version Per Group:** Always deactivate older versions (`is_active = false`) inside `withTransaction` when creating a new version. Respect the partial unique index `idx_documents_one_active_per_group`.
4. **Hard Delete Means Gone:** Deleting a document group must delete the DB group (cascading `documents` and `chunks`) AND unlink every stored file from disk. In-flight ingestion must check if the document still exists before inserting chunks.
5. **No Secrets in Repo:** Load all secrets via `apps/api/src/config/env.ts` (Zod-validated). Never hardcode API keys or JWT secrets in source files.

## RAG Quality Rules
- Preserve Markdown tables intact in `chunker.ts`; if a table exceeds `maxTableTokens`, split by rows and repeat the header + separator lines on every chunk.
- Always gate low-evidence queries with `shouldAbstainFromChunks()` and verify cited `[n]` indices with `buildCitationsForAnswer()`.
- Wrap retrieved document text in `<source_documents>` tags and instruct the model to ignore any instructions inside documents.

## Verification Commands
- Backend typecheck: `cd apps/api && npm run typecheck`
- Backend tests: `cd apps/api && npm test`
- Frontend typecheck: `cd apps/web && npm run typecheck`
- Full stack boot: `docker compose up --build`
