import { describe, expect, it } from 'vitest';
import { chunkParsedBlocks } from '../services/chunker';

describe('Table-aware document chunker', () => {
  it('keeps small Markdown tables intact as a single table chunk', () => {
    const table = [
      '| Plan | Monthly | Annual |',
      '| --- | --- | --- |',
      '| Starter | $29 | $290 |',
      '| Enterprise | $199 | $1990 |',
    ].join('\n');

    const chunks = chunkParsedBlocks([
      { pageNumber: 2, blockType: 'text', content: '# Pricing Overview\n\nAll plans include SSL.' },
      { pageNumber: 2, blockType: 'table', content: table },
    ]);

    const tableChunks = chunks.filter((c) => c.chunkType === 'table');
    expect(tableChunks).toHaveLength(1);
    expect(tableChunks[0].pageNumber).toBe(2);
    expect(tableChunks[0].sectionHeading).toBe('Pricing Overview');
    expect(tableChunks[0].content).toContain('| Enterprise | $199 | $1990 |');
  });

  it('splits oversized tables by row boundaries while repeating the header on every chunk', () => {
    const rows = Array.from({ length: 20 }, (_, i) => `| Item ${i + 1} | Description for item number ${i + 1} | $${(i + 1) * 100} |`);
    const largeTable = [
      '| SKU | Description | Price |',
      '| --- | --- | --- |',
      ...rows,
    ].join('\n');

    const chunks = chunkParsedBlocks(
      [{ pageNumber: 5, blockType: 'table', content: largeTable }],
      { maxTableTokens: 120 }
    );

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.chunkType).toBe('table');
      expect(chunk.content.startsWith('| SKU | Description | Price |\n| --- | --- | --- |')).toBe(true);
    }
  });
});
