import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Progress, Spin, Tag, message } from 'antd';
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import { api, friendlyAiError, typeLabel } from '../api';
import AnalysisView from '../components/AnalysisView';
import {
  blanksFromPreviousAnswer,
  inferBlankOrderMode,
  parseFillBlankStem,
} from '../utils/fillBlank';

function initAnswer(question: any, prevUserAnswer?: unknown) {
  if (!question) return '';
  if (question.question_type === 'fill_blank') {
    const { blankCount } = parseFillBlankStem(question.question || '');
    const n = Math.max(blankCount, 1);
    return blanksFromPreviousAnswer(prevUserAnswer, n);
  }
  return prevUserAnswer ?? '';
}

function modeLabel(session: any) {
  if (session?.config?.full_course) return '全章节练习';
  if (session?.mode === 'chapter') return '章节练习';
  if (session?.mode === 'wrongbook') return '错题复习';
  return '随机练习';
}

export default function PracticePage() {
  const { sessionId = '' } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [answer, setAnswer] = useState<any>('');
  const [grade, setGrade] = useState<any>(null);
  const [aiContent, setAiContent] = useState<string>('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [dotsOpen, setDotsOpen] = useState(false);
  const [startedAt] = useState(Date.now());

  const loadCachedAi = async (questionId: string) => {
    try {
      const cached = await api.getExplanation(questionId);
      if (cached?.content) setAiContent(cached.content);
    } catch {
      // 无缓存时忽略
    }
  };

  const applyQuestionState = async (data: any) => {
    setSession(data);
    const question = data.current_question;
    const prev = question?.previous_answer;
    if (prev) {
      setAnswer(initAnswer(question, prev.user_answer));
      setGrade({
        result: prev.grade_result,
        is_correct: prev.is_correct,
        standard_answer: prev.standard_answer,
        message:
          prev.grade_result === 'correct'
            ? '回答正确'
            : prev.grade_result === 'needs_review'
              ? '待核对'
              : '回答错误',
        normalized_user_answer: prev.user_answer,
      });
      setAiContent('');
      await loadCachedAi(question.id);
    } else {
      setAnswer(initAnswer(question));
      setGrade(null);
      setAiContent('');
    }
  };

  const load = async () => {
    const data = await api.getSession(sessionId);
    await applyQuestionState(data);
  };

  useEffect(() => {
    setLoading(true);
    load()
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, [sessionId]);

  const q = session?.current_question;

  const fillMeta = useMemo(() => {
    if (!q || q.question_type !== 'fill_blank') return null;
    const parsed = parseFillBlankStem(q.question || '');
    const order = inferBlankOrderMode(q.question || '', '');
    return { ...parsed, ...order };
  }, [q]);

  type DotItem = {
    qid: string;
    index: number;
    localIndex: number;
    isCurrent: boolean;
    grade?: string;
  };

  const chapterDots = useMemo(() => {
    const outline: Array<{
      id: string;
      index: number;
      chapter_key: string;
      course_chapter_title?: string;
    }> = session?.question_outline?.length
      ? session.question_outline
      : (session?.question_ids || []).map((id: string, index: number) => ({
          id,
          index,
          chapter_key: 'all',
        }));

    const current =
      outline.find((o) => o.index === session?.current_index) ||
      outline[session?.current_index || 0];
    const chapterKey = current?.chapter_key || 'all';
    const inChapter = outline.filter((o) => o.chapter_key === chapterKey);
    const map = session?.answered_map || {};

    const dots: DotItem[] = inChapter.map((o, localIndex) => ({
      qid: o.id,
      index: o.index,
      localIndex,
      isCurrent: o.index === session?.current_index,
      grade: map[o.id]?.grade_result as string | undefined,
    }));

    return {
      dots,
      chapterKey,
      chapterTitle: current?.course_chapter_title || q?.course_chapter_title || '',
      chapterTotal: inChapter.length,
      chapterPos: Math.max(1, dots.findIndex((d) => d.isCurrent) + 1),
      correctCount: dots.filter((d) => d.grade === 'correct').length,
    };
  }, [session, q?.course_chapter_title]);

  const go = async (index: number) => {
    const data = await api.navigate(sessionId, index);
    await applyQuestionState(data);
  };

  const setBlankValue = (index: number, value: string) => {
    setAnswer((prev: any) => {
      const next = Array.isArray(prev) ? [...prev] : [];
      next[index] = value;
      return next;
    });
  };

  const submit = async () => {
    if (!q) return;
    if (q.question_type === 'fill_blank') {
      const blanks = Array.isArray(answer) ? answer : [String(answer ?? '')];
      if (!blanks.length || blanks.some((x) => !String(x ?? '').trim())) {
        message.warning('请把每个空都填完');
        return;
      }
    } else if (answer === '' || answer == null) {
      message.warning('请先作答');
      return;
    }
    setSubmitting(true);
    setAiLoading(true);
    setAiContent('');
    try {
      const result = await api.answer(sessionId, {
        question_id: q.id,
        user_answer: answer,
        time_spent_ms: Date.now() - startedAt,
      });
      setGrade(result.grade);
      setSession(result.session);
      setAiContent(result.ai_explanation || '');
      setAiError(result.ai_explanation ? null : friendlyAiError({ message: result.ai_error || '' }));
    } catch (e: any) {
      message.error(e.message);
    } finally {
      setSubmitting(false);
      setAiLoading(false);
    }
  };

  const finish = async () => {
    const report = await api.finish(sessionId);
    navigate(`/report/${sessionId}`, { state: report });
  };

  const loadAi = async () => {
    if (!q) return;
    setAiLoading(true);
    try {
      const ai = await api.aiExplain({
        question_id: q.id,
        user_answer: grade?.normalized_user_answer || answer,
        force: true,
        grade_result: grade?.result || 'incorrect',
      });
      setAiContent(ai.content);
      setAiError(null);
      if (grade?.result === 'incorrect') {
        message.success('辨析已生成并写入错题本');
      }
    } catch (e: any) {
      setAiError(friendlyAiError(e));
    } finally {
      setAiLoading(false);
    }
  };

  if (loading || !session) return <Spin />;
  if (!q) {
    return (
      <div className="panel">
        <p>本轮没有当前题目。</p>
        <Button type="primary" onClick={finish}>
          查看报告
        </Button>
      </div>
    );
  }

  const blankValues = Array.isArray(answer) ? answer : [];
  const chapterTitle =
    chapterDots.chapterTitle ||
    q.course_chapter_title ||
    (session.config?.full_course ? '全章节连贯练习' : modeLabel(session));

  return (
    <div className="practice-page">
      <header className="practice-chapter-head">
        <div className="practice-kicker">
          {modeLabel(session)}
          {session.config?.full_course ? ` · 总进度 ${session.current_index + 1}/${session.total}` : ''}
          {' · '}
          {typeLabel[q.question_type]} · {q.id}
        </div>
        <h1>{chapterTitle}</h1>
        <div className="practice-chapter-progress">
          <div className="practice-chapter-progress-meta">
            第 {chapterDots.chapterPos} / {chapterDots.chapterTotal} 题
            {chapterDots.correctCount > 0 ? ` · 已点亮 ${chapterDots.correctCount}` : ''}
          </div>
          <Progress
            percent={
              chapterDots.chapterTotal
                ? Math.round((chapterDots.chapterPos / chapterDots.chapterTotal) * 100)
                : 0
            }
            showInfo={false}
            strokeColor="#2F80FF"
          />
        </div>
      </header>

      <div className="panel practice-main-panel">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Tag color="blue">{typeLabel[q.question_type]}</Tag>
          {!q.auto_grade && <Tag color="gold">不自动判分</Tag>}
          {q.answer_status && <Tag>{q.answer_status}</Tag>}
          {fillMeta && fillMeta.blankCount > 1 && (
            <Tag color={fillMeta.mode === 'ordered' ? 'purple' : 'cyan'}>
              {fillMeta.mode === 'ordered' ? '按序填写' : fillMeta.mode === 'grouped' ? '分段可乱序' : '可乱序'}
            </Tag>
          )}
        </div>

        {q.question_type === 'fill_blank' && fillMeta && fillMeta.blankCount > 0 ? (
          <>
            <div className="question-stem blank-stem">
              {fillMeta.parts.map((part, idx) =>
                part.type === 'text' ? (
                  <span key={`t-${idx}`}>{part.text}</span>
                ) : (
                  <input
                    key={`b-${part.blankIndex}`}
                    className="blank-input"
                    value={blankValues[part.blankIndex!] ?? ''}
                    disabled={!!grade}
                    placeholder={`空${(part.blankIndex ?? 0) + 1}`}
                    onChange={(e) => setBlankValue(part.blankIndex!, e.target.value)}
                  />
                ),
              )}
            </div>
            <p className="blank-hint">{fillMeta.hint}</p>
          </>
        ) : (
          <div className="question-stem">{q.question}</div>
        )}

        {q.question_type === 'single_choice' && (
          <div className="option-list">
            {q.options.map((opt: any) => {
              let cls = 'option-item';
              if (answer === opt.key) cls += ' selected';
              if (grade && answer === opt.key) {
                cls += grade.result === 'correct' ? ' correct' : grade.result === 'incorrect' ? ' incorrect' : '';
              }
              return (
                <button
                  key={opt.key}
                  className={cls}
                  disabled={!!grade}
                  onClick={() => setAnswer(opt.key)}
                >
                  <strong>{opt.key}.</strong> {opt.text}
                </button>
              );
            })}
          </div>
        )}

        {q.question_type === 'true_false' && (
          <div className="option-list">
            {['正确', '错误'].map((v) => (
              <button
                key={v}
                className={`option-item ${answer === v ? 'selected' : ''}`}
                disabled={!!grade}
                onClick={() => setAnswer(v)}
              >
                {v}
              </button>
            ))}
          </div>
        )}

        {q.question_type === 'fill_blank' && (!fillMeta || fillMeta.blankCount === 0) && (
          <div className="blank-fallback">
            <p className="blank-hint">题干未识别到括号空，请按空分别填写：</p>
            {(Array.isArray(answer) ? answer : ['']).map((val: string, idx: number) => (
              <Input
                key={idx}
                className="blank-fallback-input"
                value={val}
                disabled={!!grade}
                placeholder={`第 ${idx + 1} 空`}
                onChange={(e) => setBlankValue(idx, e.target.value)}
                addonBefore={`空${idx + 1}`}
              />
            ))}
            {!grade && (
              <Button
                type="dashed"
                size="small"
                onClick={() => setAnswer((prev: any) => [...(Array.isArray(prev) ? prev : ['']), ''])}
              >
                增加一空
              </Button>
            )}
          </div>
        )}

        {grade && (
          <div
            className={`feedback ${
              grade.result === 'correct' ? 'ok' : grade.result === 'needs_review' ? 'warn' : 'bad'
            }`}
          >
            <div>
              <strong>{grade.message}</strong>
            </div>
            <div>你的答案：{grade.normalized_user_answer || '（空）'}</div>
            <div>标准答案：{grade.standard_answer}</div>
            {q.answer_note && <div style={{ marginTop: 6 }}>备注：{q.answer_note}</div>}
          </div>
        )}

        {grade && (
          <div className="analysis-inline">
            <div className="analysis-inline-title">
              题目辨析
              {grade.result === 'incorrect' && <span className="tag">已写入错题本</span>}
            </div>
            <AnalysisView
              content={aiContent}
              loading={aiLoading || submitting}
              emptyText={`${aiError || '辨析暂未生成'}（不影响本题判分）`}
              defaultOpenDetailed={false}
              onRegenerate={loadAi}
              regenerating={aiLoading}
            />
            {!aiLoading && !aiContent && (
              <Button size="small" loading={aiLoading} onClick={loadAi} style={{ marginTop: 8 }}>
                重试生成辨析
              </Button>
            )}
          </div>
        )}

        <div className="actions">
          <Button disabled={session.current_index <= 0} onClick={() => go(session.current_index - 1)}>
            上一题
          </Button>
          <Button
            disabled={session.current_index >= session.total - 1}
            onClick={() => go(session.current_index + 1)}
          >
            下一题
          </Button>
          {!grade && (
            <Button type="primary" className="span-2" loading={submitting} onClick={submit}>
              提交答案
            </Button>
          )}
          <Button className="span-2" onClick={finish}>
            结束本次练习
          </Button>
        </div>
      </div>

      <nav className={`practice-dotbar ${dotsOpen ? 'is-open' : 'is-collapsed'}`} aria-label="本章题目进度">
        <button
          type="button"
          className="practice-dotbar-toggle"
          onClick={() => setDotsOpen((v) => !v)}
          aria-expanded={dotsOpen}
        >
          <span>
            本章 {chapterDots.chapterTotal} 题
            {chapterDots.correctCount > 0 ? ` · 已点亮 ${chapterDots.correctCount}` : ''}
          </span>
          {dotsOpen ? <UpOutlined /> : <DownOutlined />}
        </button>
        {dotsOpen && (
          <>
            <div className="practice-dotbar-meta">
              <span>蓝点 = 正确</span>
              <span>空点继续刷 · 点击跳转</span>
            </div>
            <div className="practice-dots">
              {chapterDots.dots.map((d) => (
                <button
                  key={d.qid}
                  type="button"
                  title={`本章第 ${d.localIndex + 1} 题`}
                  className={[
                    'practice-dot',
                    d.grade === 'correct' ? 'is-correct' : '',
                    d.isCurrent ? 'is-current' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => go(d.index)}
                />
              ))}
            </div>
          </>
        )}
      </nav>
    </div>
  );
}
