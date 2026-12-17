import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Collapse, Spin, Tag, message } from 'antd';
import {
  LeftOutlined,
  LockOutlined,
  RightOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { api, typeLabel } from '../api';
import AnalysisView from '../components/AnalysisView';

type WrongItem = any;

export default function WrongBookPage() {
  const [data, setData] = useState<any>(null);
  const [chapters, setChapters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [ensuring, setEnsuring] = useState(false);
  const [starting, setStarting] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [deckIndex, setDeckIndex] = useState(0);
  const navigate = useNavigate();
  const dragRef = useRef<{ x: number; active: boolean; moved: boolean }>({
    x: 0,
    active: false,
    moved: false,
  });
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [wrong, ch] = await Promise.all([api.wrongBook(''), api.chapters()]);
      setData(wrong);
      setChapters(ch.chapters || []);
      return wrong;
    } catch (e: any) {
      message.error(e.message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const ensureMissing = async () => {
    setEnsuring(true);
    try {
      let guard = 0;
      while (guard < 8) {
        const r = await api.ensureWrongBookAi(3);
        if (!r.remaining || r.processed === 0) break;
        guard += 1;
        await load();
      }
      await load();
    } catch (e: any) {
      console.warn(e);
    } finally {
      setEnsuring(false);
    }
  };

  useEffect(() => {
    load().then((res) => {
      const missing = (res?.items || []).some((i: WrongItem) => !i.ai_explanation);
      if (missing) ensureMissing();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grouped = useMemo(() => {
    const items: WrongItem[] = data?.items || [];
    const byKey = new Map<string, { key: string; title: string; unlocked: boolean; items: WrongItem[] }>();

    for (const ch of chapters) {
      byKey.set(String(ch.id), {
        key: String(ch.id),
        title: ch.title,
        unlocked: false,
        items: [],
      });
    }
    byKey.set('supplemental', {
      key: 'supplemental',
      title: '附录：补充题',
      unlocked: false,
      items: [],
    });

    for (const item of items) {
      const key =
        item.course_chapter_id == null || item.section_id === 'supplemental'
          ? 'supplemental'
          : String(item.course_chapter_id);
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          title: item.course_chapter_title || `章节 ${key}`,
          unlocked: true,
          items: [],
        });
      }
      const g = byKey.get(key)!;
      g.items.push(item);
      g.unlocked = true;
    }

    const ordered: Array<{ key: string; title: string; unlocked: boolean; items: WrongItem[] }> = [];
    for (let i = 1; i <= 13; i++) {
      const g = byKey.get(String(i));
      if (g) ordered.push(g);
    }
    const supp = byKey.get('supplemental');
    if (supp) ordered.push(supp);
    for (const [k, g] of byKey) {
      if (k === 'supplemental' || (/^\d+$/.test(k) && Number(k) >= 1 && Number(k) <= 13)) continue;
      ordered.push(g);
    }
    return ordered;
  }, [data, chapters]);

  const allItems = useMemo(() => {
    const items: WrongItem[] = [];
    for (const g of grouped) {
      if (!g.unlocked) continue;
      for (const row of g.items) {
        items.push({ ...row, _chapterTitle: g.title });
      }
    }
    return items;
  }, [grouped]);

  const enterReview = async () => {
    if (!allItems.length) {
      message.info('暂无错题可复习');
      return;
    }
    setStarting(true);
    try {
      const session = await api.createRandomSession({ count: 'all', only_wrong: true });
      navigate(`/practice/${session.id}`);
    } catch (e: any) {
      message.error(e.message);
    } finally {
      setStarting(false);
    }
  };

  const openAllDeck = () => {
    if (!allItems.length) {
      message.info('暂无错题');
      return;
    }
    setDeckIndex(0);
    setDragOffset(0);
    setDeckOpen(true);
  };

  const goDeck = (next: number) => {
    if (!allItems.length) return;
    const clamped = Math.max(0, Math.min(allItems.length - 1, next));
    setDeckIndex(clamped);
    setDragOffset(0);
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    return !!el?.closest?.(
      'button, a, input, textarea, .ant-btn, .ant-collapse-header, .ant-collapse-content, .ant-tag',
    );
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (isInteractiveTarget(e.target)) return;
    dragRef.current = { x: e.clientX, active: true, moved: false };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    if (Math.abs(dx) > 8) dragRef.current.moved = true;
    setDragOffset(dx);
  };

  const onPointerUp = () => {
    if (!dragRef.current.active) return;
    const dx = dragOffset;
    const moved = dragRef.current.moved;
    dragRef.current.active = false;
    setDragging(false);
    const threshold = 64;
    if (moved && dx <= -threshold) goDeck(deckIndex + 1);
    else if (moved && dx >= threshold) goDeck(deckIndex - 1);
    else setDragOffset(0);
  };

  const askAbout = (row: WrongItem) => {
    const seed = [
      '我想围绕这道错题继续请教。',
      '',
      `【所属章节】${row._chapterTitle || row.course_chapter_title || '未标注'}`,
      `【题号】${row.question_id}`,
      `【题型】${typeLabel[row.question_type] || row.question_type}`,
      `【题目】${row.question}`,
      `【标准答案】${row.correct_option_key || row.correct_answer}`,
      row.last_user_answer ? `【我的答案】${row.last_user_answer}` : '【我的答案】未记录',
      '',
      '请先简要指出我可能错在哪里，并结合课件知识点解释。然后给出 2～3 个我可以继续追问的方向，方便我接着问。',
    ].join('\n');
    navigate('/ai', { state: { askFromWrong: seed, askTitle: `错题 ${row.question_id}` } });
  };

  if (loading && !data) return <Spin />;

  const unlockedCount = grouped.filter((g) => g.unlocked).length;
  const current = allItems[deckIndex];

  if (deckOpen) {
    return (
      <div className="wrong-deck">
        <div className="wrong-deck-top">
          <Button type="text" onClick={() => setDeckOpen(false)}>
            返回列表
          </Button>
          <div className="wrong-deck-progress">
            全部章节 · {allItems.length ? deckIndex + 1 : 0} / {allItems.length}
          </div>
          <div style={{ width: 72 }} />
        </div>

        {!current ? (
          <div className="panel" style={{ textAlign: 'center' }}>
            暂无错题
          </div>
        ) : (
          <>
            <div
              className="wrong-deck-stage"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <div
                className="wrong-deck-card panel"
                style={{
                  transform: `translateX(${dragOffset}px) rotate(${dragOffset / 40}deg)`,
                  transition: dragging ? 'none' : 'transform 0.22s ease',
                }}
              >
                <div className="wrong-card-head">
                  <div>
                    <Tag color="blue">{current._chapterTitle}</Tag>
                    <Tag>{current.question_id}</Tag>
                    <Tag>{typeLabel[current.question_type] || current.question_type}</Tag>
                    <span style={{ color: 'var(--muted)', fontSize: 12 }}>错 {current.wrong_count} 次</span>
                  </div>
                  <Button
                    type="link"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => askAbout(current)}
                  >
                    问问
                  </Button>
                </div>
                <div className="question-stem" style={{ fontSize: 16, margin: '10px 0 12px' }}>
                  {current.question}
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
                  标准答案：{current.correct_option_key || current.correct_answer}
                  {current.last_user_answer ? ` · 你的答案：${current.last_user_answer}` : ''}
                </div>
                <div
                  className="wrong-deck-interactive"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <AnalysisView
                    content={current.ai_explanation}
                    emptyText={ensuring ? '正在自动生成辨析…' : '辨析生成中'}
                  />
                </div>
                <div className="wrong-deck-hint">左右滑动切换题目</div>
              </div>
            </div>

            <div className="wrong-deck-nav">
              <Button
                size="large"
                shape="circle"
                icon={<LeftOutlined />}
                disabled={deckIndex <= 0}
                onClick={() => goDeck(deckIndex - 1)}
              />
              <div className="wrong-deck-dots" aria-hidden>
                {allItems.slice(0, 12).map((_, i) => (
                  <span
                    key={i}
                    className={`wrong-deck-dot ${i === Math.min(deckIndex, 11) ? 'active' : ''}`}
                  />
                ))}
                {allItems.length > 12 && <span className="wrong-deck-more">…</span>}
              </div>
              <Button
                size="large"
                shape="circle"
                type="primary"
                icon={<RightOutlined />}
                disabled={deckIndex >= allItems.length - 1}
                onClick={() => goDeck(deckIndex + 1)}
              />
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>错题本</h1>
          <p>
            共 {data?.stats?.total || 0} 题 · 已解锁 {unlockedCount} 个章节
            {ensuring ? ' · 正在补齐辨析…' : ''}
          </p>
        </div>
        <Button type="primary" size="large" loading={starting} onClick={enterReview}>
          进入复习
        </Button>
      </div>

      <div className="wrong-chapter-list">
        <div
          className={`panel wrong-chapter full-course-card ${allItems.length ? 'unlocked' : 'locked'}`}
          role="button"
          tabIndex={0}
          onClick={openAllDeck}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openAllDeck();
            }
          }}
        >
          <div className="wrong-chapter-head">
            <div className="wrong-chapter-title">
              <UnlockOutlined />
              <strong>全部章节</strong>
            </div>
            <span className={`tag ${allItems.length ? '' : 'warn'}`}>
              {allItems.length ? `${allItems.length} 道错题` : '暂无错题'}
            </span>
          </div>
          <p className="wrong-chapter-hint">
            {allItems.length
              ? '点开后以卡片形式左右滑动，一张一张浏览全部错题。'
              : '练习答错后会出现在这里。'}
          </p>
          {!!allItems.length && (
            <div className="actions" style={{ marginTop: 8 }}>
              <Button type="primary" onClick={(e) => { e.stopPropagation(); openAllDeck(); }}>
                卡片浏览
              </Button>
            </div>
          )}
        </div>

        {grouped.map((g) => (
          <div key={g.key} className={`panel wrong-chapter ${g.unlocked ? 'unlocked' : 'locked'}`}>
            <div className="wrong-chapter-head">
              <div className="wrong-chapter-title">
                {g.unlocked ? <UnlockOutlined /> : <LockOutlined />}
                <strong>{g.title}</strong>
              </div>
              <span className={`tag ${g.unlocked ? '' : 'warn'}`}>
                {g.unlocked ? `${g.items.length} 道错题` : '未解锁'}
              </span>
            </div>

            {!g.unlocked && (
              <p className="wrong-chapter-hint">该章暂无错题，练习答错后自动解锁。</p>
            )}

            {g.unlocked && (
              <Collapse
                ghost
                items={[
                  {
                    key: g.key,
                    label: `查看本错题（${g.items.length}）`,
                    children: (
                      <div className="wrong-card-list">
                        {g.items.map((row) => (
                          <div className="wrong-mini-card" key={row.question_id}>
                            <div className="wrong-card-head">
                              <div>
                                <Tag>{row.question_id}</Tag>
                                <Tag>{typeLabel[row.question_type] || row.question_type}</Tag>
                                <span style={{ color: 'var(--muted)', fontSize: 12 }}>错 {row.wrong_count} 次</span>
                              </div>
                              <Button type="link" onClick={() => askAbout({ ...row, _chapterTitle: g.title })}>
                                问问
                              </Button>
                            </div>
                            <div className="question-stem" style={{ fontSize: 14, margin: '8px 0' }}>
                              {row.question}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                              标准答案：{row.correct_option_key || row.correct_answer}
                              {row.last_user_answer ? ` · 你的答案：${row.last_user_answer}` : ''}
                            </div>
                            <AnalysisView
                              content={row.ai_explanation}
                              emptyText={ensuring ? '正在自动生成辨析…' : '辨析生成中'}
                            />
                          </div>
                        ))}
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
