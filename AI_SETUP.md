# AI Setup & One Place the AI Was Wrong

## AI Tools & Rules Used
- **Rules files:** [`CLAUDE.md`](./CLAUDE.md) and [`.cursor/rules/docvault.mdc`](./.cursor/rules/docvault.mdc) were written *before* generating application code so every generated route and SQL query respected tenant isolation, active-version filtering, and hard-delete semantics.
- **Core prompting pattern:**
  1. Schema & invariants first (`db/init.sql` with partial unique index and `ON DELETE CASCADE`).
  2. Pure, testable domain modules (`chunker.ts`, `retrieval.ts`, `rag.ts`, `storage.ts`) with Vitest unit tests before wiring Express routes.
  3. UI last, strictly consuming typed endpoints from `apps/web/src/lib/api.ts`.

## One Place the AI Was Wrong (and How We Caught It)

### The Bug: Post-Filtering Tenant & Version Checks After `LIMIT 25`
On the first pass of `apps/api/src/services/retrieval.ts`, the AI generated a `vector_hits` CTE that ran:
```sql
SELECT id, 1 - (embedding <=> $1::vector) AS sim
FROM chunks
ORDER BY embedding <=> $1::vector
LIMIT 25
```
and only joined `documents` with `WHERE d.user_id = $2 AND d.is_active = true` in the **outer** `SELECT` after the CTE.

### Why That Was Broken
1. **Result starvation across tenants:** If User A had 50 documents on similar topics and User B had 1 document, User A's chunks could fill all 25 slots of `vector_hits`, causing User B's query to return 0 results and falsely abstain—even though User B had the exact answer!
2. **Stale version starvation:** If a user uploaded 5 versions of a large policy manual, v1–v4 chunks could crowd out v5 inside `LIMIT 25` before the outer `WHERE d.is_active = true` ran.

### How We Caught & Fixed It
- We caught it while reviewing the CTE execution order against the multi-tenancy and versioning requirements, and locked in a regression test in `apps/api/src/tests/isolation.test.ts` that parses `buildHybridSearchSql()` and asserts that `d.user_id = $1`, `c.user_id = $1`, and `d.is_active = true` appear **inside both** `vector_hits` and `fts_hits` CTEs before `LIMIT`.
- We also added a composite index `idx_chunks_user_doc` and `idx_documents_user_active` so PostgreSQL filters by tenant and active version cleanly during retrieval.
