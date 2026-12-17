import { useEffect, useMemo, useState } from 'react';
import { Button, Spin, message } from 'antd';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';

export default function ReportPage() {
  const { sessionId = '' } = useParams();
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .report(sessionId)
      .then(setReport)
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, [sessionId]);

  const wrongChapterStats = useMemo(() => {
    const wrongs: any[] = report?.wrong_questions || [];
    const byChapter = new Map<
      string,
      { key: string; title: string; wrong: number; samples: string[] }
    >();

    for (const w of wrongs) {
      const key =
        w.course_chapter_id == null || w.section_id === 'supplemental'
          ? 'supplemental'
          : String(w.course_chapter_id);
      const title = w.course_chapter_title || (key === 'supplemental' ? '附录：补充题' : `章节 ${key}`);
      if (!byChapter.has(key)) {
        byChapter.set(key, { key, title, wrong: 0, samples: [] });
      }
      const row = byChapter.get(key)!;
      row.wrong += 1;
      if (row.samples.length < 2 && w.question) {
        row.samples.push(String(w.question).replace(/\s+/g, ' ').slice(0, 48));
      }
    }

    return [...byChapter.values()].sort((a, b) => b.wrong - a.wrong);
  }, [report]);

  const startWrongReview = async () => {
    const wrongIds = (report?.wrong_questions || []).map((w: any) => w.question_id).filter(Boolean);
    if (!wrongIds.length) {
      message.info('本轮没有错题可练');
      return;
    }
    setStarting(true);
    try {
      const session = await api.createRandomSession({
        count: wrongIds.length,
        question_ids: wrongIds,
      });
      navigate(`/practice/${session.id}`);
    } catch (e: any) {
      // 兜底：若按本轮 ID 失败，则进入错题本全量复习
      try {
        const session = await api.createRandomSession({ count: 'all', only_wrong: true });
        navigate(`/practice/${session.id}`);
      } catch (err: any) {
        message.error(err.message || e.message);
      }
    } finally {
      setStarting(false);
    }
  };

  if (loading) return <Spin />;
  if (!report) return null;

  const wrongTotal = report.wrong_questions?.length || 0;
  const weakTitles = (report.weak_chapters || []).map((c: any) => c.title).filter(Boolean);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>练习报告</h1>
          <p>只看错题落在哪些章节，以及可以立刻回炉的内容</p>
        </div>
        <Button onClick={() => navigate('/')}>返回首页</Button>
      </div>

      <div className="panel full-course-card" style={{ marginBottom: 16 }}>
        <h3 style={{ margin: '0 0 8px' }}>本轮错题概览</h3>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, lineHeight: 1.7 }}>
          你这轮共错了 <strong style={{ color: 'var(--brand-deep)' }}>{wrongTotal}</strong> 题
          {wrongChapterStats.length
            ? `，分布在 ${wrongChapterStats.length} 个章节。`
            : '。'}
          {weakTitles.length
            ? `相对更薄弱：${weakTitles.slice(0, 3).join('、')}${weakTitles.length > 3 ? ' 等' : ''}。`
            : wrongTotal
              ? '建议优先回看下方错题较多的章节。'
              : '继续保持，可以去挑战新章节。'}
        </p>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>错题章节分析</h3>
        {!wrongChapterStats.length ? (
          <p style={{ margin: 0, color: 'var(--muted)' }}>本轮没有错题，暂无薄弱章节。</p>
        ) : (
          <div className="chapter-list">
            {wrongChapterStats.map((ch) => (
              <div className="chapter-row report-wrong-row" key={ch.key}>
                <div>
                  <strong>{ch.title}</strong>
                  {!!ch.samples.length && (
                    <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 4 }}>
                      例如：{ch.samples.join('；')}
                      {ch.samples.length ? '…' : ''}
                    </div>
                  )}
                </div>
                <div>
                  <span className="tag bad">错 {ch.wrong} 题</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel full-course-card">
        <h3 style={{ margin: '0 0 6px' }}>重新练习错题</h3>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, lineHeight: 1.6 }}>
          {wrongTotal
            ? `把本轮 ${wrongTotal} 道错题再刷一遍，巩固刚才暴露的薄弱点。`
            : '当前没有本轮错题。也可前往错题本查看历史错题。'}
        </p>
        <div className="actions actions-equal" style={{ marginTop: 14 }}>
          <Button type="primary" size="large" loading={starting} disabled={!wrongTotal} onClick={startWrongReview}>
            练习本轮错题
          </Button>
          <Button size="large" onClick={() => navigate('/wrong-book')}>
            打开错题本
          </Button>
        </div>
      </div>
    </div>
  );
}
