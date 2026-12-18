import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Grid, Input, Spin, message } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  MenuOutlined,
  PlusOutlined,
  ReloadOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, copyText, friendlyAiError } from '../api';
import AnswerContent, { answerToPlainText } from '../components/AnswerContent';

const { useBreakpoint } = Grid;

const SUGGESTIONS = [
  '布拉格方程怎么理解？',
  '二次电子和背散射电子有什么区别？',
  '红外和拉曼各自适合测什么？',
  'XRD 物相分析的基本步骤是什么？',
];

function formatSessionTime(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

export default function AiChatPage() {
  const screens = useBreakpoint();
  const isMobile = !screens.md;
  const location = useLocation();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [messages, setMessages] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const seedHandledRef = useRef<string | null>(null);

  const currentTitle = useMemo(() => {
    const s = sessions.find((x) => x.id === sessionId);
    return s?.title || '新对话';
  }, [sessions, sessionId]);

  const refreshSessions = async () => {
    const s = await api.chatSessions();
    setSessions(s.sessions || []);
  };

  useEffect(() => {
    refreshSessions().catch((e) => message.error(e.message));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const newChat = () => {
    setSessionId(undefined);
    setMessages([]);
    setText('');
    setDrawerOpen(false);
  };

  const openSession = async (id: string) => {
    setSessionId(id);
    setDrawerOpen(false);
    const data = await api.chatSession(id);
    setMessages(
      (data.messages || []).map((m: any) => ({
        role: m.role,
        content: m.content,
        citations: JSON.parse(m.citations_json || '[]'),
      })),
    );
  };

  const removeSession = async (id: string, e?: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    try {
      await api.deleteChatSession(id);
      if (sessionId === id) newChat();
      await refreshSessions();
    } catch (err: any) {
      message.error(err.message || '删除失败');
    }
  };

  const send = async (preset?: string, opts?: { fresh?: boolean }) => {
    const userMsg = (preset ?? text).trim();
    if (!userMsg || loading) return;
    const activeSessionId = opts?.fresh ? undefined : sessionId;
    if (opts?.fresh) {
      setSessionId(undefined);
      setMessages([{ role: 'user', content: userMsg }]);
    } else {
      setMessages((m) => [...m, { role: 'user', content: userMsg }]);
    }
    setLoading(true);
    setText('');
    try {
      const res = await api.aiChat({
        session_id: activeSessionId,
        message: userMsg,
      });
      setSessionId(res.session_id);
      setMessages((m) => [...m, { role: 'assistant', content: res.content, citations: res.citations }]);
      await refreshSessions();
    } catch (e: any) {
      if (e?.status !== 401) {
        setMessages((m) => [...m, { role: 'error', content: friendlyAiError(e), retryText: userMsg }]);
      }
    } finally {
      setLoading(false);
    }
  };

  /** 失败后重试：用户问题已入库时走重新生成，否则重新发送 */
  const retry = async () => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'error' || loading) return;
    setMessages((m) => m.slice(0, -1));
    if (sessionId) {
      await regenerate({ dropLast: false });
    } else {
      setMessages((m) => m.slice(0, -1));
      await send(last.retryText);
    }
  };

  const regenerate = async (opts?: { dropLast?: boolean }) => {
    if (!sessionId || loading) return;
    if (opts?.dropLast !== false) {
      setMessages((m) => (m[m.length - 1]?.role === 'assistant' ? m.slice(0, -1) : m));
    }
    setLoading(true);
    try {
      const res = await api.regenerateChat(sessionId);
      setMessages((m) => [...m, { role: 'assistant', content: res.content, citations: res.citations }]);
    } catch (e: any) {
      if (e?.status !== 401) setMessages((m) => [...m, { role: 'error', content: friendlyAiError(e) }]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const state = location.state as { askFromWrong?: string; askTitle?: string } | null;
    const seed = state?.askFromWrong?.trim();
    if (!seed || seedHandledRef.current === seed) return;
    seedHandledRef.current = seed;
    navigate(location.pathname, { replace: true, state: null });
    void send(seed, { fresh: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const archiveList = (
    <div className="llm-archive">
      <Button type="primary" block icon={<PlusOutlined />} onClick={newChat}>
        新对话
      </Button>
      <div className="llm-archive-label">历史对话</div>
      <div className="llm-archive-list">
        {sessions.length === 0 && <div className="llm-archive-empty">暂无归档对话</div>}
        {sessions.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`llm-archive-item ${sessionId === s.id ? 'active' : ''}`}
            onClick={() => openSession(s.id)}
          >
            <div className="llm-archive-item-main">
              <div className="llm-archive-item-title">{s.title || '未命名对话'}</div>
              <div className="llm-archive-item-time">{formatSessionTime(s.updated_at)}</div>
            </div>
            <span
              className="llm-archive-delete"
              onClick={(e) => removeSession(s.id, e)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') removeSession(s.id);
              }}
            >
              <DeleteOutlined />
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="llm-shell">
      {!isMobile && <aside className="llm-sidebar">{archiveList}</aside>}

      <section className="llm-main">
        <header className="llm-top">
          <div className="llm-top-left">
            {isMobile && (
              <Button type="text" icon={<MenuOutlined />} onClick={() => setDrawerOpen(true)} />
            )}
            <div>
              <div className="llm-top-title">{currentTitle}</div>
              <div className="llm-top-sub">结合老师课件 PPT · DeepSeek 自动检索作答</div>
            </div>
          </div>
          {isMobile && (
            <Button type="text" icon={<PlusOutlined />} onClick={newChat}>
              新对话
            </Button>
          )}
        </header>

        <div className="llm-messages">
          {messages.length === 0 ? (
            <div className="llm-empty">
              <h2>有什么想问的？</h2>
              <p>直接提问即可。系统会检索课程 PPT，并由 DeepSeek 判断相关知识点后回答。</p>
              <div className="llm-suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="llm-chip" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) => {
              const isLast = idx === messages.length - 1;
              if (m.role === 'error') {
                return (
                  <div key={idx} className="llm-row assistant">
                    <div className="llm-avatar">AI</div>
                    <div className="llm-bubble llm-bubble-error">
                      <div>{m.content}</div>
                      {isLast && (
                        <Button size="small" icon={<ReloadOutlined />} onClick={retry} disabled={loading}>
                          重试
                        </Button>
                      )}
                    </div>
                  </div>
                );
              }
              return (
                <div key={idx} className={`llm-row ${m.role}`}>
                  <div className="llm-avatar">{m.role === 'user' ? '我' : 'AI'}</div>
                  <div className="llm-bubble">
                    {m.role === 'user' ? (
                      <div className="llm-bubble-text">{m.content}</div>
                    ) : (
                      <>
                        <AnswerContent content={m.content} citations={m.citations} />
                        <div className="llm-actions">
                          <Button
                            size="small"
                            type="text"
                            icon={<CopyOutlined />}
                            onClick={async () =>
                              (await copyText(answerToPlainText(m.content)))
                                ? message.success('已复制')
                                : message.error('复制失败')
                            }
                          >
                            复制
                          </Button>
                          {isLast && sessionId && (
                            <Button
                              size="small"
                              type="text"
                              icon={<ReloadOutlined />}
                              onClick={() => regenerate()}
                              disabled={loading}
                            >
                              重新生成
                            </Button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {loading && (
            <div className="llm-row assistant">
              <div className="llm-avatar">AI</div>
              <div className="llm-bubble thinking">
                <Spin size="small" />
                <span>正在检索课件并生成回答…</span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="llm-composer-wrap">
          <div className="llm-composer">
            <Input.TextArea
              autoSize={{ minRows: 1, maxRows: 5 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="输入你的问题…"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <Button
              type="primary"
              shape="circle"
              icon={<SendOutlined />}
              loading={loading}
              disabled={!text.trim()}
              onClick={() => send()}
            />
          </div>
          <div className="llm-composer-tip">Enter 发送 · Shift+Enter 换行</div>
        </div>
      </section>

      <Drawer
        title="对话归档"
        placement="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={300}
      >
        {archiveList}
      </Drawer>
    </div>
  );
}
