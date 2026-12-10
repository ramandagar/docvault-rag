'use client';

import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Loader2,
  LogOut,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  api,
  ChatMessage,
  Citation,
  Conversation,
  DocumentItem,
  User,
} from '@/lib/api';
import { CitationDrawer } from '@/components/CitationDrawer';
import { MessageBubble } from '@/components/MessageBubble';

export default function WorkspacePage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const versionInputRef = useRef<HTMLInputElement | null>(null);
  const [versionTargetGroupId, setVersionTargetGroupId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadDocuments = useCallback(async () => {
    const res = await api.listDocuments();
    setDocuments(res.documents);
  }, []);

  const loadConversations = useCallback(async () => {
    const res = await api.listConversations();
    setConversations(res.conversations);
    if (res.conversations.length > 0 && !activeConversationId) {
      setActiveConversationId(res.conversations[0].id);
    }
  }, [activeConversationId]);

  useEffect(() => {
    api
      .me()
      .then(async ({ user: u }) => {
        setUser(u);
        await Promise.all([loadDocuments(), loadConversations()]);
      })
      .catch(() => {
        router.replace('/login');
      });
  }, [router, loadDocuments, loadConversations]);

  // Poll while any document is processing
  useEffect(() => {
    const hasProcessing = documents.some((d) => d.status === 'processing');
    if (!hasProcessing) return;
    const timer = setInterval(() => {
      void loadDocuments();
    }, 2500);
    return () => clearInterval(timer);
  }, [documents, loadDocuments]);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    api
      .getMessages(activeConversationId)
      .then((res) => setMessages(res.messages))
      .catch(() => setMessages([]));
  }, [activeConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>, groupId?: string) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorBanner(null);
    setUploading(true);
    try {
      await api.uploadDocument(file, groupId);
      await loadDocuments();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      setVersionTargetGroupId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setErrorBanner(null);
    try {
      await api.deleteDocumentGroup(deleteTarget.groupId);
      setSelectedGroupIds((prev) => prev.filter((id) => id !== deleteTarget.groupId));
      if (activeCitation?.groupId === deleteTarget.groupId) {
        setActiveCitation(null);
      }
      setDeleteTarget(null);
      await loadDocuments();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function handleNewChat() {
    const res = await api.createConversation();
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConversationId(res.conversation.id);
    setMessages([]);
    setActiveCitation(null);
  }

  async function sendQuestionText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || asking) return;
    setErrorBanner(null);
    setAsking(true);

    try {
      let convId = activeConversationId;
      if (!convId) {
        const created = await api.createConversation();
        convId = created.conversation.id;
        setConversations((prev) => [created.conversation, ...prev]);
        setActiveConversationId(convId);
      }

      setQuestion('');
      const res = await api.askQuestion(convId, {
        question: trimmed,
        documentGroupIds: selectedGroupIds.length > 0 ? selectedGroupIds : undefined,
      });

      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (res.assistantMessage.citations.length > 0) {
        setActiveCitation(res.assistantMessage.citations[0]);
      }
      await loadConversations();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to get answer');
    } finally {
      setAsking(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestionText(question);
  }

  async function handleLogout() {
    await api.logout();
    router.replace('/login');
  }

  function toggleDocSelection(groupId: string) {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  }

  const readyDocs = documents.filter((d) => d.status === 'ready');
  const starterSuggestions = readyDocs
    .flatMap((d) => d.suggestedQuestions || [])
    .slice(0, 4);

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b0f17] text-slate-400 text-sm">
        Loading your private vault...
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0b0f17] text-slate-100 overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 shrink-0 border-b border-slate-800 bg-slate-950/80 px-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-indigo-400" />
          <span className="font-semibold text-white tracking-tight">DocVault</span>
          <span className="hidden sm:inline-block rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
            Private Vault · Active Versions Only
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400 hidden sm:inline">
            {user.name} ({user.email})
          </span>
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="bg-red-500/15 border-b border-red-500/40 px-4 py-2 text-xs text-red-200 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorBanner(null)} className="underline ml-4">
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar: Documents + Conversations */}
        <aside className="w-80 shrink-0 border-r border-slate-800 bg-slate-900/60 flex flex-col min-h-0">
          {/* Upload Section */}
          <div className="p-3.5 border-b border-slate-800">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              onChange={(e) => void handleFileUpload(e)}
            />
            <input
              ref={versionInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              onChange={(e) => void handleFileUpload(e, versionTargetGroupId || undefined)}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-3 py-2.5 text-sm font-medium text-white transition"
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {uploading ? 'Uploading...' : 'Upload Document'}
            </button>
            <p className="mt-1.5 text-[11px] text-slate-400 text-center">
              PDF (table-aware), DOCX, TXT, MD · Re-uploading same name replaces v1
            </p>
          </div>

          {/* Document List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <div className="flex items-center justify-between px-1 mb-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Your Documents ({documents.length})
              </span>
              {selectedGroupIds.length > 0 && (
                <button
                  onClick={() => setSelectedGroupIds([])}
                  className="text-[11px] text-indigo-400 hover:underline"
                >
                  Clear filter
                </button>
              )}
            </div>

            {documents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                No documents uploaded yet. Upload a PDF or Word file to start asking grounded questions.
              </div>
            ) : (
              documents.map((doc) => {
                const isExpanded = expandedDocId === doc.documentId;
                const isChecked = selectedGroupIds.includes(doc.groupId);
                return (
                  <div
                    key={doc.documentId}
                    className={`rounded-xl border p-2.5 transition ${
                      isChecked
                        ? 'border-indigo-500/60 bg-indigo-500/10'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleDocSelection(doc.groupId)}
                        className="mt-1 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                        title="Scope chat to this document"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="text-xs font-medium text-white truncate">
                            {doc.filename}
                          </span>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 font-medium">
                            v{doc.version}
                          </span>
                          {doc.status === 'ready' && (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" /> Ready · {doc.pageCount}p
                            </span>
                          )}
                          {doc.status === 'processing' && (
                            <span className="inline-flex items-center gap-1 text-indigo-400">
                              <Loader2 className="w-3 h-3 animate-spin" /> Indexing...
                            </span>
                          )}
                          {doc.status === 'failed' && (
                            <span className="inline-flex items-center gap-1 text-red-400">
                              <AlertCircle className="w-3 h-3" /> Failed
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {doc.warning && (
                      <p className="mt-2 rounded bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300">
                        {doc.warning}
                      </p>
                    )}
                    {doc.errorMessage && (
                      <p className="mt-2 rounded bg-red-500/10 px-2 py-1 text-[11px] text-red-300">
                        {doc.errorMessage}
                      </p>
                    )}

                    {/* Actions Row */}
                    <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                      <button
                        onClick={() =>
                          setExpandedDocId(isExpanded ? null : doc.documentId)
                        }
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        Brief
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setVersionTargetGroupId(doc.groupId);
                            versionInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300"
                          title="Upload a newer version (supersedes old version immediately)"
                        >
                          <RefreshCw className="w-3 h-3" />
                          New v{doc.version + 1}
                        </button>

                        <button
                          onClick={() => setDeleteTarget(doc)}
                          className="inline-flex items-center gap-1 text-slate-400 hover:text-red-400"
                          title="Permanently delete file and all embeddings"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Auto-Generated Summary & Starter Questions */}
                    {isExpanded && (
                      <div className="mt-2.5 pt-2.5 border-t border-slate-800 space-y-2 text-xs">
                        {doc.summary && (
                          <p className="text-slate-300 leading-relaxed">{doc.summary}</p>
                        )}
                        {doc.suggestedQuestions && doc.suggestedQuestions.length > 0 && (
                          <div className="space-y-1">
                            <span className="text-[10px] uppercase tracking-wider text-slate-500">
                              Suggested Questions
                            </span>
                            {doc.suggestedQuestions.map((sq, i) => (
                              <button
                                key={i}
                                onClick={() => void sendQuestionText(sq)}
                                className="block w-full text-left rounded-lg bg-slate-900 hover:bg-slate-800 px-2 py-1.5 text-[11px] text-indigo-300 transition"
                              >
                                {sq}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Conversations Footer */}
          <div className="border-t border-slate-800 p-3 max-h-48 overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Chats
              </span>
              <button
                onClick={() => void handleNewChat()}
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" /> New
              </button>
            </div>
            <div className="space-y-1">
              {conversations.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => {
                    setActiveConversationId(conv.id);
                    setActiveCitation(null);
                  }}
                  className={`w-full text-left truncate rounded-lg px-2.5 py-1.5 text-xs transition ${
                    conv.id === activeConversationId
                      ? 'bg-slate-800 text-white font-medium'
                      : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                  }`}
                >
                  {conv.title}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Pane: Grounded Chat */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#0b0f17]">
          <div className="px-5 py-2.5 border-b border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <span>
              {selectedGroupIds.length > 0
                ? `Searching ${selectedGroupIds.length} selected active document(s)`
                : `Searching all ${readyDocs.length} active document(s)`}
            </span>
            <span>Answers are strictly grounded with inline citations</span>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-6 space-y-5">
            {messages.length === 0 ? (
              <div className="max-w-xl mx-auto mt-12 text-center space-y-4">
                <div className="inline-flex p-3 rounded-2xl bg-indigo-500/10 text-indigo-400">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-medium text-white">
                  Ask anything about your documents
                </h2>
                <p className="text-sm text-slate-400">
                  Every claim is linked to its exact page, version, and verbatim table or text excerpt. If your documents don&apos;t contain the answer, DocVault will say so.
                </p>

                {starterSuggestions.length > 0 && (
                  <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                    {starterSuggestions.map((sq, i) => (
                      <button
                        key={i}
                        onClick={() => void sendQuestionText(sq)}
                        className="rounded-xl border border-slate-800 bg-slate-900/70 hover:border-indigo-500/50 hover:bg-slate-900 p-3 text-xs text-slate-200 transition"
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  activeCitationId={activeCitation?.chunkId ?? null}
                  onSelectCitation={setActiveCitation}
                />
              ))
            )}

            {asking && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                Searching active documents and verifying citations...
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Prompt Composer */}
          <form
            onSubmit={handleSubmit}
            className="p-4 border-t border-slate-800 bg-slate-950/60"
          >
            <div className="max-w-3xl mx-auto flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={asking || readyDocs.length === 0}
                placeholder={
                  readyDocs.length === 0
                    ? 'Upload a document first to ask questions...'
                    : 'Ask a question about your uploaded documents...'
                }
                className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={asking || !question.trim() || readyDocs.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-4 py-3 text-sm font-medium text-white transition"
              >
                <Send className="w-4 h-4" />
                Ask
              </button>
            </div>
          </form>
        </main>

        {/* Right Drawer: Source Inspector */}
        <CitationDrawer
          citation={activeCitation}
          onClose={() => setActiveCitation(null)}
        />
      </div>

      {/* Hard Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-white">
              Permanently delete &ldquo;{deleteTarget.filename}&rdquo;?
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              This will permanently erase all {deleteTarget.versionCount} version(s), all extracted chunks and vector embeddings, and the raw uploaded file(s) from disk. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmDelete()}
                className="rounded-lg bg-red-600 hover:bg-red-500 px-3.5 py-2 text-xs font-medium text-white"
              >
                Delete permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
