import { useEffect, useState } from 'react';
import { Button, Spin, Table, message } from 'antd';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useNavigate } from 'react-router-dom';
import { api, formatPercent, typeLabel } from '../api';

export default function AnalyticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .analytics()
      .then(setData)
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Spin />;
  if (!data) return null;

  const chapterChart = (data.chapters || []).map((c: any) => ({
    name: `第${c.id}章`,
    accuracy: c.accuracy == null ? null : Number((c.accuracy * 100).toFixed(1)),
    practiced: c.practiced_count,
    status: c.status,
  }));

  const historyChart = (data.history || []).map((h: any, idx: number) => ({
    name: `${idx + 1}`,
    accuracy: h.accuracy == null ? null : Number((h.accuracy * 100).toFixed(1)),
    answered: h.answered_count,
    date: String(h.started_at || '').slice(5, 16),
  }));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>学习分析</h1>
          <p>未练习章节显示“未测试”，不会记为 0 分。</p>
        </div>
      </div>

      <div className="stats-grid">
        {[
          ['总题数', data.dashboard.total_questions],
          ['已练习', data.dashboard.practiced_questions],
          ['正确率', formatPercent(data.dashboard.accuracy)],
          ['错题', data.dashboard.wrong_count],
          ['已掌握', data.dashboard.mastered_questions],
          ['未练习', data.dashboard.unpracticed_questions],
        ].map(([k, v]) => (
          <div className="stat-card" key={String(k)}>
            <div className="label">{k}</div>
            <div className="value">{v}</div>
          </div>
        ))}
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <h3>章节正确率</h3>
        <div className="chart-wrap">
          <ResponsiveContainer>
            <BarChart data={chapterChart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={36} />
              <Tooltip
                formatter={(value, _n, item: any) => {
                  if (item?.payload?.status === '未测试') return ['未测试', '状态'];
                  return [value == null ? '样本不足/未测试' : `${value}%`, '正确率'];
                }}
              />
              <Bar dataKey="accuracy" fill="#2F80FF" name="正确率%" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <h3>历史学习趋势</h3>
        <div className="chart-wrap" style={{ height: 220 }}>
          <ResponsiveContainer>
            <LineChart data={historyChart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={36} />
              <Tooltip />
              <Line type="monotone" dataKey="accuracy" stroke="#5B9DFF" name="正确率%" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <h3>题型掌握</h3>
        <div className="table-scroll">
          <Table
            pagination={false}
            size="small"
            scroll={{ x: 520 }}
            rowKey="question_type"
            dataSource={data.types || []}
            columns={[
              { title: '题型', dataIndex: 'question_type', render: (t) => typeLabel[t] || t },
              { title: '题量', dataIndex: 'total' },
              { title: '正确', dataIndex: 'correct' },
              { title: '错误', dataIndex: 'incorrect' },
              {
                title: '正确率',
                dataIndex: 'accuracy',
                render: (v: number | null, row: any) => (row.status === '未测试' ? '未测试' : formatPercent(v)),
              },
              { title: '状态', dataIndex: 'status' },
            ]}
          />
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <h3>薄弱章节</h3>
        <div className="chapter-list">
          {(data.weak_points?.weak_chapters || []).length === 0 && (
            <div style={{ color: 'var(--muted)' }}>暂无明显薄弱章节（或练习样本不足）</div>
          )}
          {(data.weak_points?.weak_chapters || []).map((ch: any) => (
            <div className="chapter-row weak-row" key={ch.id}>
              <div>
                <strong>{ch.title}</strong>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  正确率 {formatPercent(ch.accuracy)} · 错题 {ch.wrong_count}
                </div>
              </div>
              <div>
                <span className="tag bad">{ch.status}</span>
              </div>
              <div>
                <Button type="link" onClick={() => navigate('/chapters')}>
                  专项练习
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="panel">
        <h3>薄弱知识点线索（来自错题题干统计，非虚构）</h3>
        <p>{(data.weak_points?.keyword_hints || []).join('；') || '暂无足够错题样本'}</p>
        <div className="table-scroll">
          <Table
            size="small"
            scroll={{ x: 640 }}
            rowKey="question_id"
            dataSource={data.weak_points?.frequent_wrong || []}
            columns={[
              { title: 'ID', dataIndex: 'question_id', width: 90 },
              { title: '章节', dataIndex: 'course_chapter_title', width: 140 },
              { title: '题干', dataIndex: 'question', ellipsis: true },
              { title: '错误次数', dataIndex: 'wrong_count', width: 90 },
              {
                title: '操作',
                width: 90,
                render: () => (
                  <Button type="link" onClick={() => navigate('/wrong-book')}>
                    查看错题
                  </Button>
                ),
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
