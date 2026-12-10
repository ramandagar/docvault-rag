import { ParsedBlock } from './parser';

export interface DocumentChunk {
  chunkIndex: number;
  pageNumber: number;
  chunkType: 'text' | 'table';
  sectionHeading: string | null;
  content: string;
  tokenCount: number;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

function detectHeading(paragraph: string): string | null {
  const firstLine = paragraph.split('\n')[0]?.trim() || '';
  if (/^#{1,4}\s+.+/.test(firstLine)) {
    return firstLine.replace(/^#{1,4}\s+/, '').slice(0, 120);
  }
  if (
    firstLine.length > 3 &&
    firstLine.length <= 80 &&
    !firstLine.endsWith('.') &&
    /^(\d+(\.\d+)*\.?\s+[A-Z]|[A-Z][A-Z0-9\s,&/-]{3,})$/.test(firstLine)
  ) {
    return firstLine.slice(0, 120);
  }
  return null;
}

/**
 * Splits a Markdown table into row-intact chunks while repeating the header
 * and separator rows on every chunk so each chunk remains self-contained.
 */
function chunkMarkdownTable(
  tableContent: string,
  pageNumber: number,
  sectionHeading: string | null,
  maxTableTokens: number
): Omit<DocumentChunk, 'chunkIndex'>[] {
  const lines = tableContent
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length <= 2 || estimateTokens(tableContent) <= maxTableTokens) {
    return [
      {
        pageNumber,
        chunkType: 'table',
        sectionHeading,
        content: tableContent.trim(),
        tokenCount: estimateTokens(tableContent),
      },
    ];
  }

  const hasSeparator = lines.length >= 2 && /^\|[\s:|-]+\|$/.test(lines[1].trim());
  const headerLines = hasSeparator ? lines.slice(0, 2) : [lines[0]];
  const dataLines = hasSeparator ? lines.slice(2) : lines.slice(1);
  const headerTokens = estimateTokens(headerLines.join('\n'));

  const chunks: Omit<DocumentChunk, 'chunkIndex'>[] = [];
  let currentRows: string[] = [];
  let currentTokens = headerTokens;

  for (const row of dataLines) {
    const rowTokens = estimateTokens(row);
    if (currentRows.length > 0 && currentTokens + rowTokens > maxTableTokens) {
      const content = [...headerLines, ...currentRows].join('\n');
      chunks.push({
        pageNumber,
        chunkType: 'table',
        sectionHeading,
        content,
        tokenCount: estimateTokens(content),
      });
      currentRows = [row];
      currentTokens = headerTokens + rowTokens;
    } else {
      currentRows.push(row);
      currentTokens += rowTokens;
    }
  }

  if (currentRows.length > 0) {
    const content = [...headerLines, ...currentRows].join('\n');
    chunks.push({
      pageNumber,
      chunkType: 'table',
      sectionHeading,
      content,
      tokenCount: estimateTokens(content),
    });
  }

  return chunks;
}

function splitLongParagraph(paragraph: string, maxTokens: number): string[] {
  const sentences = paragraph.split(/(?<=[.!?])\s+/);
  const pieces: string[] = [];
  let buffer = '';

  for (const sentence of sentences) {
    if (estimateTokens(buffer + ' ' + sentence) > maxTokens && buffer) {
      pieces.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer = buffer ? `${buffer} ${sentence}` : sentence;
    }
  }

  if (buffer.trim()) {
    pieces.push(buffer.trim());
  }
  return pieces;
}

/**
 * Structure-aware chunker:
 * - Preserves Markdown tables intact (repeating headers if a large table is split).
 * - Chunks prose on paragraph/sentence boundaries with configurable token overlap.
 */
export function chunkParsedBlocks(
  blocks: ParsedBlock[],
  options?: { maxTextTokens?: number; overlapTokens?: number; maxTableTokens?: number }
): DocumentChunk[] {
  const maxTextTokens = options?.maxTextTokens ?? 450;
  const overlapTokens = options?.overlapTokens ?? 75;
  const maxTableTokens = options?.maxTableTokens ?? 800;

  const rawChunks: Omit<DocumentChunk, 'chunkIndex'>[] = [];
  let currentHeading: string | null = null;

  for (const block of blocks) {
    if (block.blockType === 'table') {
      const tableChunks = chunkMarkdownTable(
        block.content,
        block.pageNumber,
        currentHeading,
        maxTableTokens
      );
      rawChunks.push(...tableChunks);
      continue;
    }

    const paragraphs = block.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    let buffer: string[] = [];
    let bufferTokens = 0;

    const flushBuffer = () => {
      const text = buffer.join('\n\n').trim();
      if (!text) return;
      rawChunks.push({
        pageNumber: block.pageNumber,
        chunkType: 'text',
        sectionHeading: currentHeading,
        content: text,
        tokenCount: estimateTokens(text),
      });

      // Keep trailing overlap for context continuity
      const overlapParts: string[] = [];
      let overlapCount = 0;
      for (let i = buffer.length - 1; i >= 0; i--) {
        const t = estimateTokens(buffer[i]);
        if (overlapCount + t <= overlapTokens) {
          overlapParts.unshift(buffer[i]);
          overlapCount += t;
        } else {
          break;
        }
      }
      buffer = overlapParts;
      bufferTokens = overlapCount;
    };

    for (const para of paragraphs) {
      const detected = detectHeading(para);
      if (detected) {
        currentHeading = detected;
      }

      const subParts =
        estimateTokens(para) > maxTextTokens
          ? splitLongParagraph(para, maxTextTokens)
          : [para];

      for (const part of subParts) {
        const partTokens = estimateTokens(part);
        if (buffer.length > 0 && bufferTokens + partTokens > maxTextTokens) {
          flushBuffer();
        }
        buffer.push(part);
        bufferTokens += partTokens;
      }
    }

    if (buffer.length > 0) {
      const text = buffer.join('\n\n').trim();
      if (text) {
        rawChunks.push({
          pageNumber: block.pageNumber,
          chunkType: 'text',
          sectionHeading: currentHeading,
          content: text,
          tokenCount: estimateTokens(text),
        });
      }
    }
  }

  return rawChunks.map((chunk, idx) => ({
    ...chunk,
    chunkIndex: idx,
  }));
}
