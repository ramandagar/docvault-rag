import { describe, expect, it } from 'vitest';
import { buildHybridSearchSql } from '../services/retrieval';
import { resolveSafeUserFilePath } from '../services/storage';

describe('Multi-tenant isolation & version-scoping invariants', () => {
  it('enforces user_id and is_active = true INSIDE both vector and FTS CTEs before LIMIT', () => {
    const sql = buildHybridSearchSql(false);
    const vectorCte = sql.split('fts_hits AS')[0];
    const ftsCte = sql.split('fts_hits AS')[1].split('combined AS')[0];

    expect(vectorCte).toContain('d.user_id = $1');
    expect(vectorCte).toContain('c.user_id = $1');
    expect(vectorCte).toContain('d.is_active = true');

    expect(ftsCte).toContain('d.user_id = $1');
    expect(ftsCte).toContain('c.user_id = $1');
    expect(ftsCte).toContain('d.is_active = true');
  });

  it('isolates file storage per user and strips path traversal sequences', () => {
    const safePath = resolveSafeUserFilePath('user-abc-123', '../../etc/passwd');
    expect(safePath).toContain('user-abc-123');
    expect(safePath.endsWith('passwd')).toBe(true);
    expect(safePath).not.toContain('..');
  });
});
