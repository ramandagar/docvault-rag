export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface DocumentItem {
  groupId: string;
  groupName: string;
  documentId: string;
  filename: string;
  version: number;
  versionCount: number;
  status: 'processing' | 'ready' | 'failed';
  pageCount: number;
  sizeBytes: number;
  summary: string | null;
  suggestedQuestions: string[];
  warning: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface Citation {
  index: number;
  chunkId: string;
  documentId: string;
  groupId: string;
  filename: string;
  version: number;
  pageNumber: number;
  chunkType: 'text' | 'table';
  sectionHeading: string | null;
  excerpt: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  abstained: boolean;
  createdAt: string;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export const api = {
  signup: (payload: { name: string; email: string; password: string }) =>
    apiFetch<{ user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiFetch<{ user: User }>('/api/auth/me'),

  listDocuments: () => apiFetch<{ documents: DocumentItem[] }>('/api/documents'),

  uploadDocument: (file: File, groupId?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (groupId) form.append('groupId', groupId);
    return apiFetch<{
      groupId: string;
      documentId: string;
      filename: string;
      version: number;
      status: string;
    }>('/api/documents/upload', {
      method: 'POST',
      body: form,
    });
  },

  deleteDocumentGroup: (groupId: string) =>
    apiFetch<{ deleted: boolean; versionsRemoved: number; filesRemoved: number }>(
      `/api/documents/${groupId}`,
      { method: 'DELETE' }
    ),

  listConversations: () =>
    apiFetch<{ conversations: Conversation[] }>('/api/chat/conversations'),

  createConversation: (title?: string) =>
    apiFetch<{ conversation: Conversation }>('/api/chat/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),

  deleteConversation: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/chat/conversations/${id}`, {
      method: 'DELETE',
    }),

  getMessages: (conversationId: string) =>
    apiFetch<{ messages: ChatMessage[] }>(
      `/api/chat/conversations/${conversationId}/messages`
    ),

  askQuestion: (
    conversationId: string,
    payload: { question: string; documentGroupIds?: string[] }
  ) =>
    apiFetch<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(
      `/api/chat/conversations/${conversationId}/ask`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
};
