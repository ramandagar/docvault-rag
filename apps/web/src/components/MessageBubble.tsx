'use client';

import { AlertTriangle, FileText } from 'lucide-react';
import type { ChatMessage, Citation } from '@/lib/api';

interface MessageBubbleProps {
  message: ChatMessage;
  activeCitationId: string | null;
  onSelectCitation: (citation: Citation) => void;
}

export function MessageBubble({
  message,
  activeCitationId,
  onSelectCitation,
}: MessageBubbleProps) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-2xl rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-3 text-sm text-white shadow">
          <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
        </div>
      </div>
    );
  }

  const citationMap = new Map<number, Citation>();
  for (const c of message.citations || []) {
    citationMap.set(c.index, c);
  }

  // Render inline [1] tokens as interactive citation buttons
  const parts = message.content.split(/(\[\d+\])/g);

  return (
    <div className="flex justify-start">
      <div className="max-w-3xl rounded-2xl rounded-bl-sm border border-slate-800 bg-slate-900/90 px-4 py-3.5 text-sm text-slate-100 shadow space-y-3">
        {message.abstained && (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5" />
            Insufficient evidence in active documents
          </div>
        )}

        <div className="whitespace-pre-wrap leading-relaxed">
          {parts.map((part, idx) => {
            const match = part.match(/^\[(\d+)\]$/);
            if (match) {
              const citNum = Number(match[1]);
              const citation = citationMap.get(citNum);
              if (citation) {
                const isSelected = activeCitationId === citation.chunkId;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectCitation(citation)}
                    className={`mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold align-baseline transition ${
                      isSelected
                        ? 'bg-indigo-500 text-white'
                        : 'bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/35'
                    }`}
                    title={`${citation.filename} (v${citation.version}, p.${citation.pageNumber})`}
                  >
                    [{citNum}]
                  </button>
                );
              }
            }
            return <span key={idx}>{part}</span>;
          })}
        </div>

        {message.citations && message.citations.length > 0 && (
          <div className="pt-2.5 border-t border-slate-800 flex flex-wrap gap-2">
            {message.citations.map((c) => {
              const isSelected = activeCitationId === c.chunkId;
              return (
                <button
                  key={c.chunkId + '-' + c.index}
                  type="button"
                  onClick={() => onSelectCitation(c)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/20 text-white'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="font-semibold text-indigo-400">[{c.index}]</span>
                  <FileText className="w-3 h-3 text-slate-400" />
                  <span className="max-w-[160px] truncate">{c.filename}</span>
                  <span className="text-slate-500">
                    v{c.version} · p.{c.pageNumber}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
