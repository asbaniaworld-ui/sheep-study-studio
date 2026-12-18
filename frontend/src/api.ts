const BASE = import.meta.env.VITE_API_BASE_URL || '';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'include',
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
    if (res.status === 401 && !path.includes('/auth/')) {
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        window.location.assign('/login');
      }
    }
    throw err;
  }
  return data as T;
}

export const api = {
  health: () => request<any>('/api/health'),
  authAccounts: () => request<any>('/api/auth/accounts'),
  me: () => request<{ authenticated: boolean; user: any }>('/api/auth/me'),
  login: (username: string, password: string) =>
    request<any>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<any>('/api/auth/logout', { method: 'POST', body: '{}' }),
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
  regenerateChat: (sessionId: string) =>
    request<any>(`/api/ai/chat/sessions/${sessionId}/regenerate`, { method: 'POST', body: '{}' }),
  memorizeQuestions: (chapter: string, type: string) =>
    request<any>(`/api/memorize/questions?chapter=${encodeURIComponent(chapter)}&type=${encodeURIComponent(type)}`),
  memorizeState: () => request<any>('/api/memorize/state'),
  saveMemorizeState: (body: { chapter: string; type: string; question_id: string | null; position: number }) =>
    request<any>('/api/memorize/state', { method: 'PUT', body: JSON.stringify(body) }),
  setMemorizeMastered: (question_id: string, mastered: boolean) =>
    request<any>('/api/memorize/mastered', { method: 'POST', body: JSON.stringify({ question_id, mastered }) }),
  knowledgePoint: (questionId: string, refresh = false) =>
    request<any>(`/api/memorize/knowledge/${questionId}${refresh ? '?refresh=1' : ''}`),
  exportRecordsUrl: `${BASE}/api/export/my-records`,
  kbPage: (page: number) => request<any>(`/api/kb/page/${page}`),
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

/** 把网络/接口错误转成学生能看懂的提示，不暴露内部细节 */
export function friendlyAiError(e: any): string {
  const msg = String(e?.message || '');
  const status = e?.status;
  if (e?.code === 'NO_API_KEY' || /未配置/.test(msg)) return 'AI 服务暂未配置，请稍后再试。';
  if (e?.code === 'TIMEOUT' || status === 504 || /超时/.test(msg)) return 'AI 回答超时了，请点击“重试”。';
  if (status === 402 || /余额|balance/i.test(msg)) return 'AI 服务额度不足，请联系管理员。';
  if (status === 429) return '请求太频繁，请稍等几秒再试。';
  if (e instanceof TypeError || /Failed to fetch|NetworkError/i.test(msg)) return '网络连接不稳定，请检查网络后重试。';
  return 'AI 暂时无法回答，请稍后重试。';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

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
