import path from 'node:path';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';
import { env } from '../config/env';

export interface ParsedBlock {
  pageNumber: number;
  blockType: 'text' | 'table';
  content: string;
}

export interface ParsedDocument {
  pageCount: number;
  isScanned: boolean;
  warning: string | null;
  blocks: ParsedBlock[];
}

interface ParserServiceResponse {
  page_count: number;
  is_scanned: boolean;
  warning: string | null;
  blocks: Array<{
    page_number: number;
    block_type: 'text' | 'table';
    content: string;
  }>;
}

async function parsePdfWithSidecar(buffer: Buffer, filename: string): Promise<ParsedDocument> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: 'application/pdf' });
  form.append('file', blob, filename);

  const response = await fetch(`${env.PARSER_SERVICE_URL}/parse`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Parser sidecar returned ${response.status}: ${detail}`);
  }

  const data = (await response.json()) as ParserServiceResponse;
  return {
    pageCount: data.page_count,
    isScanned: data.is_scanned,
    warning: data.warning,
    blocks: data.blocks.map((b) => ({
      pageNumber: b.page_number,
      blockType: b.block_type,
      content: b.content,
    })),
  };
}

async function parsePdfFallback(buffer: Buffer): Promise<ParsedDocument> {
  const parsed = await pdfParse(buffer);
  const text = (parsed.text || '').trim();
  const pageCount = parsed.numpages || 1;
  const isScanned = pageCount > 0 && text.length < 50;

  return {
    pageCount,
    isScanned,
    warning: isScanned
      ? 'This PDF appears to be scanned or image-only. Very little selectable text was found; OCR is not enabled in v1.'
      : 'Table-aware parser service was unavailable; fell back to basic PDF text extraction.',
    blocks: text
      ? [{ pageNumber: 1, blockType: 'text', content: text }]
      : [],
  };
}

function splitMarkdownBlocks(rawText: string): ParsedBlock[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let textBuffer: string[] = [];
  let tableBuffer: string[] = [];

  const flushText = () => {
    const content = textBuffer.join('\n').trim();
    if (content) {
      blocks.push({ pageNumber: 1, blockType: 'text', content });
    }
    textBuffer = [];
  };

  const flushTable = () => {
    const content = tableBuffer.join('\n').trim();
    if (content) {
      blocks.push({ pageNumber: 1, blockType: 'table', content });
    }
    tableBuffer = [];
  };

  for (const line of lines) {
    const isTableLine = /^\s*\|.*\|\s*$/.test(line);
    if (isTableLine) {
      if (textBuffer.length > 0) flushText();
      tableBuffer.push(line);
    } else {
      if (tableBuffer.length > 0) flushTable();
      textBuffer.push(line);
    }
  }

  flushTable();
  flushText();
  return blocks;
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<ParsedDocument> {
  const ext = path.extname(filename).toLowerCase();

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    try {
      return await parsePdfWithSidecar(buffer, filename);
    } catch {
      return await parsePdfFallback(buffer);
    }
  }

  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value.trim();
    return {
      pageCount: 1,
      isScanned: false,
      warning: null,
      blocks: text ? splitMarkdownBlocks(text) : [],
    };
  }

  if (ext === '.txt' || ext === '.md' || mimeType.startsWith('text/')) {
    const text = buffer.toString('utf-8').trim();
    return {
      pageCount: 1,
      isScanned: false,
      warning: null,
      blocks: text ? splitMarkdownBlocks(text) : [],
    };
  }

  throw new Error(`Unsupported file type "${ext || mimeType}". Please upload PDF, DOCX, TXT, or Markdown.`);
}
