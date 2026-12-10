# Demo Video Script (3.5 Minutes)

## 0:00 – 0:30 | Signup & Private Isolation
- Open `http://localhost:3000`, sign up as **User A** (`alice@example.com`).
- Upload a multi-page PDF containing a pricing/SLA table (`vendor-sla.pdf`).
- Point out the status transition (`Indexing... → Ready`) and expand **Brief** to show the auto-generated summary and 3 clickable starter questions (*addresses "written by other people"*).

## 0:30 – 1:15 | Table-Aware RAG, Citations & Abstention
- Click one of the starter questions or ask for a specific number inside a PDF table.
- Click the inline `[1]` citation pill to open the **Source Inspector Drawer**—show that the exact Markdown table is rendered cleanly with `v1` and `Page N`.
- Ask a question **not** in the document (e.g., *"What is the CEO's home address?"*)—show the amber **"Insufficient evidence in active documents"** refusal badge.

## 1:15 – 1:50 | Document Versioning (v1 → v2)
- Click **New v2** on `vendor-sla.pdf` and upload an updated version where a key number changed.
- Re-ask the same question—show the answer reflects **v2** and the Source Inspector badge says **Version v2** (zero stale v1 answers).

## 1:50 – 2:20 | Multi-Tenant Privacy & Hard Delete
- Open an incognito window, sign up as **User B** (`bob@example.com`), and verify User A's document is completely invisible and unqueryable.
- Switch back to User A, click the **Delete** icon on `vendor-sla.pdf`, confirm permanent deletion, and re-ask the question—confirm DocVault now abstains because the file, rows, and vector embeddings are completely gone.

## 2:20 – 3:30 | The One Decision I Would Defend Hardest
> "The single decision I'd defend hardest is putting everything—users, document versions, chunks, `pgvector` embeddings, and `tsvector` full-text search—inside **one PostgreSQL database** instead of adding Pinecone or Qdrant.
>
> Three of the six user quotes in this brief—strict privacy, instant version replacement, and guaranteed hard deletion—are actually **distributed consistency problems** in disguise. If your metadata lives in Postgres and your vectors live in a separate vector DB, a failed network call during a delete leaves ghost vectors behind, and a version swap creates race conditions where v1 leaks into answers.
>
> With a single ACID Postgres store, `ON DELETE CASCADE` deletes chunks and vectors atomically, a partial unique index makes it mathematically impossible for two versions to be active at once, and tenant isolation runs inside the same query as hybrid vector + keyword search. It's simpler to run in one command, easier to test, and eliminates an entire class of silent data bugs."
