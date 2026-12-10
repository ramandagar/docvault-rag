'use client';

import { FileText, Table2, X } from 'lucide-react';
import type { Citation } from '@/lib/api';

interface CitationDrawerProps {
  citation: Citation | null;
  onClose: () => void;
}

function renderExcerpt(excerpt: string, chunkType: 'text' | 'table') {
  if (chunkType !== 'table') {
    return (
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
        {excerpt}
      </p>
    );
  }

  const lines = excerpt
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && l.endsWith('|'));

  if (lines.length < 2) {
    return (
      <pre className="whitespace-pre-wrap text-xs font-mono text-slate-200">
        {excerpt}
      </pre>
    );
  }

  const parseRow = (line: string) =>
    line
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());

  const headers = parseRow(lines[0]);
  const bodyLines = lines.slice(1).filter((l) => !/^\|[\s:|-]+\|$/.test(l));
  const rows = bodyLines.map(parseRow);

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-700">
      <table className="min-w-full divide-y divide-slate-700 text-xs">
        <thead className="bg-slate-800/90">
          <tr>
            {headers.map((h, i) => (
              <th
                key={i}
                className="px-3 py-2 text-left font-semibold text-slate-200"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800 bg-slate-950/70">
          {rows.map((row, ri) => (
            <tr key={ri}>
              {row.map((cell, ci) => (
                <td key={ci} className="px-3 py-2 text-slate-300">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CitationDrawer({ citation, onClose }: CitationDrawerProps) {
  if (!citation) return null;

  return (
    <aside className="w-96 shrink-0 border-l border-slate-800 bg-slate-900/95 flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-indigo-500/20 text-indigo-300 text-xs font-semibold">
            {citation.index}
          </span>
          <span className="text-sm font-medium text-white">Source Evidence</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label="Close source inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-white break-all">
            {citation.chunkType === 'table' ? (
              <Table2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <FileText className="w-4 h-4 text-indigo-400 shrink-0" />
            )}
            <span>{citation.filename}</span>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
              Version v{citation.version}
            </span>
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
              Page {citation.pageNumber}
            </span>
            <span
              className={`rounded-md px-2 py-0.5 ${
                citation.chunkType === 'table'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-indigo-500/15 text-indigo-300'
              }`}
            >
              {citation.chunkType === 'table' ? 'Extracted Table' : 'Text Passage'}
            </span>
          </div>

          {citation.sectionHeading && (
            <p className="text-xs text-slate-400">
              Section: <span className="text-slate-200">{citation.sectionHeading}</span>
            </p>
          )}
        </div>

        <div>
          <h4 className="text-xs uppercase tracking-wider text-slate-400 mb-2">
            Verbatim Retrieved Excerpt
          </h4>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
            {renderExcerpt(citation.excerpt, citation.chunkType)}
          </div>
        </div>
      </div>
    </aside>
  );
}
