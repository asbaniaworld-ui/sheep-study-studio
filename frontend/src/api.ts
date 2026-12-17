const BASE = import.meta.env.VITE_API_BASE_URL || '';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || data.message || `请求失败 ${res.status}`) as Error & {
      status?: number;
      available?: number;
      code?: string;
    };
    err.status = res.status;
    err.available = data.available;
    err.code = data.code;
    throw err;
  }
  return data as T;
}

export const api = {
  health: () => request<any>('/api/health'),
  dashboard: () => request<any>('/api/dashboard'),
  chapters: () => request<any>('/api/chapters'),
  analytics: () => request<any>('/api/analytics'),
  createChapterSession: (body: any) =>
    request<any>('/api/practice/chapter', { method: 'POST', body: JSON.stringify(body) }),
  createFullCourseSession: (body: any = {}) =>
    request<any>('/api/practice/chapter', {
      method: 'POST',
      body: JSON.stringify({ full_course: true, resume: true, ...body }),
    }),
  createRandomSession: (body: any) =>
    request<any>('/api/practice/random', { method: 'POST', body: JSON.stringify(body) }),
  getSession: (id: string) => request<any>(`/api/practice/sessions/${id}`),
  navigate: (id: string, index: number) =>
    request<any>(`/api/practice/sessions/${id}/navigate`, {
      method: 'POST',
      body: JSON.stringify({ index }),
    }),
  answer: (id: string, body: any) =>
    request<any>(`/api/practice/sessions/${id}/answer`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  finish: (id: string) =>
    request<any>(`/api/practice/sessions/${id}/finish`, { method: 'POST', body: '{}' }),
  report: (id: string) => request<any>(`/api/practice/sessions/${id}/report`),
  wrongBook: (query = '') => request<any>(`/api/wrong-book${query}`),
  ensureWrongBookAi: (limit = 5) =>
    request<any>('/api/wrong-book/ensure-ai', { method: 'POST', body: JSON.stringify({ limit }) }),
  aiExplain: (body: any) =>
    request<any>('/api/ai/explain', { method: 'POST', body: JSON.stringify(body) }),
  getExplanation: (questionId: string) => request<any>(`/api/ai/explanation/${questionId}`),
  aiChat: (body: any) => request<any>('/api/ai/chat', { method: 'POST', body: JSON.stringify(body) }),
  aiStatus: () => request<any>('/api/ai/status'),
  chatSessions: () => request<any>('/api/ai/chat/sessions'),
  chatSession: (id: string) => request<any>(`/api/ai/chat/sessions/${id}`),
  deleteChatSession: (id: string) =>
    request<any>(`/api/ai/chat/sessions/${id}`, { method: 'DELETE' }),
  kbStatus: () => request<any>('/api/kb/status'),
  kbBuild: (force = false) =>
    request<any>('/api/kb/build', { method: 'POST', body: JSON.stringify({ force }) }),
};

export const typeLabel: Record<string, string> = {
  single_choice: '选择题',
  fill_blank: '填空题',
  true_false: '判断题',
};

export const masteryLabel: Record<string, string> = {
  pending_review: '待复习',
  reviewing: '复习中',
  mastered: '已掌握',
};

export function formatPercent(v: number | null | undefined) {
  if (v == null || Number.isNaN(v)) return '—';
  return `${(v * 100).toFixed(1)}%`;
}

export function formatDuration(ms: number | null | undefined) {
  if (!ms) return '0 分钟';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (m <= 0) return `${s} 秒`;
  return `${m} 分 ${s} 秒`;
}
