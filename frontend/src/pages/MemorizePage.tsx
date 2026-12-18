import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Empty, InputNumber, Segmented, Select, Spin, message } from 'antd';
import {
  AppstoreOutlined,
  CheckCircleFilled,
  EyeInvisibleOutlined,
  EyeOutlined,
  LeftOutlined,
  ReloadOutlined,
  RightOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { api, typeLabel } from '../api';
import RichMarkdown, { MathBlock } from '../components/RichMarkdown';
import PptPageLink from '../components/PptPageLink';

const LOCAL_KEY = 'sss_memorize_last';
const BLANK_RE = /[（(][\s　]*[）)]/g;

const TYPE_OPTIONS = [
  { label: '全部', value: 'all' },
  { label: '选择', value: 'single_choice' },
  { label: '填空', value: 'fill_blank' },
  { label: '判断', value: 'true_false' },
];

type Scope = { chapter: string; type: string };

function readLocal(): (Scope & { question_id?: string }) | null {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
  } catch {
    return null;
  }
}

function FillStem({ q, revealed }: { q: any; revealed: boolean }) {
  const pieces = String(q.question).split(BLANK_RE);
  const blanks: string[] = q.answer?.blanks || [];
  return (
    <>
      {pieces.map((p, i) => (
        <span key={i}>
          {p}
          {i < pieces.length - 1 && (
            <span className={`mem-blank ${revealed && blanks[i] ? 'filled' : ''}`}>
              {revealed && blanks[i] ? blanks[i] : `\u00a0${i + 1}\u00a0`}
            </span>
          )}
        </span>
      ))}
    </>
  );
}

function KnowledgeBlock({ questionId }: { questionId: string }) {
  const [kp, setKp] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        setKp(await api.knowledgePoint(questionId, refresh));
      } catch {
        setError('知识点加载失败，可点击重试。');
      } finally {
        setLoading(false);
      }
    },
    [questionId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading) {
    return (
      <div className="mem-kp loading">
        <Spin size="small" /> 正在整理知识点…
      </div>
    );
  }
  if (error || !kp) {
    return (
      <div className="mem-kp error">
        {error}{' '}
        <Button size="small" onClick={() => load(false)}>
          重试
        </Button>
      </div>
    );
  }

  const hasBody = kp.knowledge_point || kp.answer_reason || kp.formula;
  return (
    <div className="mem-kp">
      <div className="mem-kp-head">
        <span className="mem-kp-title">知识点</span>
        <span className={`mem-kp-source ${kp.supplementary ? 'supp' : ''}`}>
          {kp.source === 'ppt_deepseek'
            ? '依据课件提炼'
            : kp.source === 'general_deepseek'
              ? '补充知识'
              : kp.source === 'ppt_excerpt'
                ? '课件片段'
                : '暂无'}
        </span>
      </div>
      {kp.note && <div className="mem-kp-note">{kp.note}</div>}
      {hasBody && (
        <>
          {kp.knowledge_point && <RichMarkdown content={kp.knowledge_point} className="mem-kp-main" />}
          {kp.answer_reason && (
            <div className="mem-kp-reason">
              <span>为什么：</span>
              <RichMarkdown content={kp.answer_reason} className="rich-md-inline" />
            </div>
          )}
          {kp.formula && <MathBlock latex={kp.formula} />}
          {!!kp.key_terms?.length && (
            <div className="mem-kp-terms">
              {kp.key_terms.map((t: string) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          )}
        </>
      )}
      <div className="mem-kp-foot">
        {kp.sources?.length ? (
          kp.sources.map((s: any) => (
            <span key={s.pdf_page} className="mem-kp-src">
              <PptPageLink page={s.pdf_page} slide={s.slide_number} />
              {s.description && <em>{s.description}</em>}
            </span>
          ))
        ) : (
          <span className="mem-kp-nosrc">PPT 中未检索到明确对应页</span>
        )}
        <Button size="small" type="text" icon={<ReloadOutlined />} onClick={() => load(true)}>
          重新生成
        </Button>
      </div>
    </div>
  );
}

function AnswerBlock({ q }: { q: any }) {
  const a = q.answer || {};
  if (a.kind === 'single_choice') {
    return (
      <div className="mem-answer">
        <span className="mem-answer-label">正确答案</span>
        <strong>
          {a.key}
          {a.text ? `. ${a.text}` : ''}
        </strong>
      </div>
    );
  }
  if (a.kind === 'true_false') {
    return (
      <div className="mem-answer">
        <span className="mem-answer-label">判断</span>
        <strong className={a.value ? 'tf-true' : 'tf-false'}>
          {a.value === true ? '✓ 正确' : a.value === false ? '✗ 错误' : a.raw}
        </strong>
      </div>
    );
  }
  return (
    <div className="mem-answer">
      <span className="mem-answer-label">参考答案</span>
      {a.blanks?.length ? (
        <ol className="mem-blank-list">
          {a.blanks.map((b: string, i: number) => (
            <li key={i}>
              <span className="mem-blank-no">空{i + 1}</span>
              <strong>{b}</strong>
            </li>
          ))}
        </ol>
      ) : (
        <strong>{a.raw}</strong>
      )}
    </div>
  );
}

export default function MemorizePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [chapters, setChapters] = useState<any[]>([]);
  const [supplemental, setSupplemental] = useState<any>(null);
  const [scope, setScope] = useState<Scope | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [gridOpen, setGridOpen] = useState(false);
  const [jumpTo, setJumpTo] = useState<number | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const savedState = useRef<any>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  // 初始化：URL > 服务端上次位置 > 本地缓存 > 全部
  useEffect(() => {
    (async () => {
      try {
        const [ch, st] = await Promise.all([api.chapters(), api.memorizeState().catch(() => null)]);
        setChapters((ch.chapters || []).filter((c: any) => c.question_count > 0));
        setSupplemental(ch.supplemental?.question_count ? ch.supplemental : null);
        savedState.current = st;
        const local = readLocal();
        const urlChapter = searchParams.get('chapter');
        const urlType = searchParams.get('type');
        setScope({
          chapter: urlChapter || st?.last?.chapter || local?.chapter || 'all',
          type: urlType || st?.last?.type || local?.type || 'all',
        });
      } catch (e: any) {
        message.error(e.message || '加载失败');
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 范围变化：加载题目并恢复该范围的上次位置
  useEffect(() => {
    if (!scope) return;
    let cancelled = false;
    setLoading(true);
    api
      .memorizeQuestions(scope.chapter, scope.type)
      .then((res) => {
        if (cancelled) return;
        const list = res.items || [];
        setItems(list);
        const key = `${scope.chapter}|${scope.type}`;
        const pos = savedState.current?.positions?.[key];
        const local = readLocal();
        const targetId =
          pos?.question_id ||
          (local && local.chapter === scope.chapter && local.type === scope.type ? local.question_id : null);
        let idx = targetId ? list.findIndex((x: any) => x.id === targetId) : -1;
        if (idx < 0 && pos?.position != null) idx = Math.min(pos.position, list.length - 1);
        setIndex(Math.max(0, idx));
        setRevealed({});
        setLoadedKey(key);
      })
      .catch((e) => message.error(e.message || '题目加载失败'))
      .finally(() => !cancelled && setLoading(false));
    setSearchParams({ chapter: scope.chapter, type: scope.type }, { replace: true });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope?.chapter, scope?.type]);

  const current = items[index];

  // 位置持久化（服务端按账号保存 + 本地兜底）
  useEffect(() => {
    if (!scope || !current) return;
    const key = `${scope.chapter}|${scope.type}`;
    if (loadedKey !== key) return;
    const payload = { chapter: scope.chapter, type: scope.type, question_id: current.id, position: index };
    localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
    if (savedState.current) {
      savedState.current.positions = {
        ...(savedState.current.positions || {}),
        [key]: { question_id: current.id, position: index },
      };
    }
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      api.saveMemorizeState(payload).catch(() => undefined);
    }, 400);
  }, [scope, current, index, loadedKey]);

  const go = useCallback(
    (i: number) => {
      if (!items.length) return;
      setIndex(Math.min(items.length - 1, Math.max(0, i)));
    },
    [items.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
      if (e.key === ' ' && current) {
        e.preventDefault();
        setRevealed((r) => ({ ...r, [current.id]: !r[current.id] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, index, current]);

  const chapterOptions = useMemo(
    () => [
      { label: '全部章节', value: 'all' },
      ...chapters.map((c) => ({ label: `${c.title}（${c.question_count}）`, value: String(c.id) })),
      ...(supplemental ? [{ label: `${supplemental.title}（${supplemental.question_count}）`, value: 'supplemental' }] : []),
    ],
    [chapters, supplemental],
  );

  // 全部章节模式下的“跳到章节”
  const chapterStarts = useMemo(() => {
    const starts: Array<{ label: string; value: number }> = [];
    let last: string | null = null;
    items.forEach((q, i) => {
      const key = q.section_id === 'supplemental' ? 'supplemental' : String(q.course_chapter_id);
      if (key !== last) {
        starts.push({ label: q.section_id === 'supplemental' ? supplemental?.title || '补充题' : q.course_chapter_title, value: i });
        last = key;
      }
    });
    return starts;
  }, [items, supplemental]);

  const masteredCount = items.filter((x) => x.mastered).length;

  const toggleMastered = async () => {
    if (!current) return;
    const next = !current.mastered;
    setItems((list) => list.map((x) => (x.id === current.id ? { ...x, mastered: next } : x)));
    try {
      await api.setMemorizeMastered(current.id, next);
    } catch {
      setItems((list) => list.map((x) => (x.id === current.id ? { ...x, mastered: !next } : x)));
      message.error('标记失败，请重试');
    }
  };

  const isRevealed = current ? !!revealed[current.id] : false;

  return (
    <div className="memorize-page">
      <div className="page-head">
        <div>
          <h1>背题模式</h1>
          <p>只浏览客观题与标准答案，不计分、不进错题本、不影响正确率统计。</p>
        </div>
      </div>

      <div className="panel mem-filter">
        <div className="mem-filter-row">
          <Select
            className="mem-chapter-select"
            value={scope?.chapter}
            options={chapterOptions}
            onChange={(v) => setScope((s) => ({ chapter: v, type: s?.type || 'all' }))}
            popupMatchSelectWidth={false}
          />
          <Segmented
            value={scope?.type}
            options={TYPE_OPTIONS}
            onChange={(v) => setScope((s) => ({ chapter: s?.chapter || 'all', type: String(v) }))}
          />
        </div>
      </div>

      {loading ? (
        <Spin />
      ) : !current ? (
        <div className="panel">
          <Empty description="该范围内没有题目，换个章节或题型试试" />
        </div>
      ) : (
        <>
          <div className="mem-progress">
            <div className="mem-progress-text">
              第 <strong>{index + 1}</strong> / {items.length} 题
              <span className="mem-progress-mastered">已掌握 {masteredCount}</span>
            </div>
            <div className="mem-progress-bar">
              <div style={{ width: `${((index + 1) / items.length) * 100}%` }} />
            </div>
          </div>

          <div className="panel mem-card">
            <div className="mem-card-meta">
              <span className="mem-tag">{typeLabel[current.question_type]}</span>
              <span className="mem-chapter">
                {current.section_id === 'supplemental' ? supplemental?.title || '补充题' : current.course_chapter_title}
              </span>
              <button
                type="button"
                className={`mem-star ${current.mastered ? 'on' : ''}`}
                onClick={toggleMastered}
                title="仅背题模式内的标记，不影响错题本"
              >
                {current.mastered ? <StarFilled /> : <StarOutlined />} {current.mastered ? '已掌握' : '标记掌握'}
              </button>
            </div>

            <div className="mem-stem">
              {current.question_type === 'fill_blank' ? <FillStem q={current} revealed={isRevealed} /> : current.question}
            </div>

            {current.question_type === 'single_choice' && (
              <div className="mem-options">
                {current.options.map((o: any) => {
                  const correct = isRevealed && o.key === current.answer?.key;
                  return (
                    <div key={o.key} className={`mem-option ${correct ? 'correct' : ''}`}>
                      <span className="mem-option-key">{o.key}</span>
                      <span className="mem-option-text">{o.text}</span>
                      {correct && <CheckCircleFilled className="mem-option-check" />}
                    </div>
                  );
                })}
              </div>
            )}

            <Button
              block
              size="large"
              type={isRevealed ? 'default' : 'primary'}
              icon={isRevealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
              className="mem-reveal-btn"
              onClick={() => setRevealed((r) => ({ ...r, [current.id]: !r[current.id] }))}
            >
              {isRevealed ? '隐藏答案' : '显示答案与知识点'}
            </Button>

            {isRevealed && (
              <div className="mem-reveal">
                <AnswerBlock q={current} />
                <KnowledgeBlock key={current.id} questionId={current.id} />
              </div>
            )}
          </div>

          <div className="mem-nav">
            <Button icon={<LeftOutlined />} disabled={index <= 0} onClick={() => go(index - 1)}>
              上一题
            </Button>
            <Button icon={<AppstoreOutlined />} onClick={() => setGridOpen(true)}>
              题号
            </Button>
            <Button type="primary" disabled={index >= items.length - 1} onClick={() => go(index + 1)}>
              下一题 <RightOutlined />
            </Button>
          </div>

          <div className="mem-jump">
            {scope?.chapter === 'all' && chapterStarts.length > 1 && (
              <Select
                className="mem-jump-chapter"
                placeholder="跳到章节"
                value={null}
                options={chapterStarts}
                onChange={(v) => go(Number(v))}
                popupMatchSelectWidth={false}
              />
            )}
            <InputNumber
              min={1}
              max={items.length}
              value={jumpTo}
              placeholder="题号"
              onChange={(v) => setJumpTo(v == null ? null : Number(v))}
              onPressEnter={() => jumpTo && go(jumpTo - 1)}
            />
            <Button onClick={() => jumpTo && go(jumpTo - 1)}>跳转</Button>
          </div>
        </>
      )}

      <Drawer title={`题号（共 ${items.length} 题）`} open={gridOpen} onClose={() => setGridOpen(false)} placement="bottom" height="60%">
        <div className="mem-grid">
          {items.map((q, i) => (
            <button
              key={q.id}
              type="button"
              className={`mem-grid-item ${i === index ? 'active' : ''} ${q.mastered ? 'mastered' : ''}`}
              onClick={() => {
                go(i);
                setGridOpen(false);
              }}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </Drawer>
    </div>
  );
}
