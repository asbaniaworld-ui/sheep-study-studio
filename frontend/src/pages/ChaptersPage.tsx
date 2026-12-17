import { useEffect, useState } from 'react';
import { Button, Checkbox, Modal, Spin, message } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { api, formatPercent, typeLabel } from '../api';

export default function ChaptersPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [startingFull, setStartingFull] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [types, setTypes] = useState<string[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .chapters()
      .then(setData)
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  const start = async (resume = true) => {
    try {
      const session = await api.createChapterSession({
        chapter_id: selected.id,
        types: types.length ? types : undefined,
        resume,
        shuffle_options: true,
      });
      navigate(`/practice/${session.id}`);
    } catch (e: any) {
      message.error(e.message);
    }
  };

  const startFullCourse = async (resume = true) => {
    setStartingFull(true);
    try {
      const session = await api.createFullCourseSession({
        resume,
        shuffle_options: true,
      });
      navigate(`/practice/${session.id}`);
    } catch (e: any) {
      message.error(e.message);
    } finally {
      setStartingFull(false);
    }
  };

  if (loading) return <Spin />;
  if (!data) return null;

  const rows = [
    ...data.chapters,
    {
      id: 'supplemental',
      title: data.supplemental.title,
      question_count: data.supplemental.question_count,
      practiced_count: '—',
      wrong_count: '—',
      accuracy: null,
      status: '补充题',
      progress: 0,
    },
  ];

  const totalAll =
    (data.chapters || []).reduce((s: number, c: any) => s + (c.question_count || 0), 0) +
    (data.supplemental?.question_count || 0);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>章节练习</h1>
          <p>可单章练习，也可一次按顺序刷完 13 章 + 附录。</p>
        </div>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')}>
          返回首页
        </Button>
      </div>

      <div className="panel full-course-card" style={{ marginBottom: 16 }}>
        <div>
          <h3 style={{ margin: '0 0 6px' }}>全章节练习</h3>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, lineHeight: 1.6 }}>
            按第 1～13 章顺序，再进入附录，共约 {totalAll} 题。中途退出可继续，无需反复进出各章。
          </p>
        </div>
        <div className="actions actions-equal" style={{ marginTop: 14 }}>
          <Button type="primary" size="large" loading={startingFull} onClick={() => startFullCourse(true)}>
            开始 / 继续全章节
          </Button>
          <Button size="large" loading={startingFull} onClick={() => startFullCourse(false)}>
            重新开始
          </Button>
        </div>
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>按章节练习</h3>
        <div className="chapter-list">
          {rows.map((ch: any) => (
            <div
              className="chapter-row"
              key={String(ch.id)}
              onClick={() => {
                if (ch.question_count === 0) {
                  message.info('本章暂无客观题');
                  return;
                }
                setSelected(ch);
                setTypes([]);
                setOpen(true);
              }}
            >
              <div>
                <strong>{ch.title}</strong>
                <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 4 }}>共 {ch.question_count} 题</div>
              </div>
              <div>
                <span className="tag">{ch.status}</span>
              </div>
              <div>
                {typeof ch.progress === 'number' ? (
                  <div className="progress-bar">
                    <span style={{ width: `${Math.round(ch.progress * 100)}%` }} />
                  </div>
                ) : (
                  '—'
                )}
              </div>
              <div>{ch.status === '未测试' ? '未测试' : formatPercent(ch.accuracy)}</div>
              <div>错题 {ch.wrong_count}</div>
            </div>
          ))}
        </div>
      </div>

      <Modal
        title={selected?.title}
        open={open}
        onCancel={() => setOpen(false)}
        footer={[
          <Button key="new" onClick={() => start(false)}>
            新建练习
          </Button>,
          <Button key="go" type="primary" onClick={() => start(true)}>
            开始 / 继续
          </Button>,
        ]}
      >
        <p>选择题型（可多选，不选则全部题型）：</p>
        <Checkbox.Group
          options={Object.entries(typeLabel).map(([value, label]) => ({ value, label }))}
          value={types}
          onChange={(v) => setTypes(v as string[])}
        />
      </Modal>
    </div>
  );
}
