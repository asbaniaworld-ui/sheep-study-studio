import { useEffect, useMemo, useState } from 'react';
import { Button, Spin, message } from 'antd';
import { Link, useNavigate } from 'react-router-dom';
import { DownloadOutlined } from '@ant-design/icons';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, formatPercent } from '../api';

export default function HomePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .dashboard()
      .then(setData)
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  const chartData = useMemo(() => {
    return (data?.chapters || []).map((ch: any) => ({
      id: ch.id,
      name: `${ch.id}`,
      label: ch.title,
      practiced: ch.practiced_count || 0,
      total: ch.question_count || 0,
      accuracy:
        ch.accuracy == null || ch.status === '未测试'
          ? null
          : Number((ch.accuracy * 100).toFixed(1)),
      status: ch.status,
      wrong: ch.wrong_count || 0,
      progress: Math.round((ch.progress || 0) * 100),
    }));
  }, [data]);

  if (loading) return <Spin />;
  if (!data) return null;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>材料科学研究方法</h1>
          <p>AI 智能学习系统 · 当前进度基于真实答题记录</p>
        </div>
      </div>

      <div className="entry-grid entry-grid-three">
        <Link to="/chapters" className="entry-card primary">
          <div>
            <h3>章节练习</h3>
            <p>按老师 13 章课程体系逐章刷题，适合系统复习与查漏补缺。</p>
          </div>
          <Button type="default">进入章节</Button>
        </Link>
        <Link to="/random" className="entry-card secondary">
          <div>
            <h3>随机抽题</h3>
            <p>打乱章节与题型综合检测，适合模拟考试与掌握度检验。</p>
          </div>
          <Button>开始抽题</Button>
        </Link>
        <Link to="/memorize" className="entry-card tertiary">
          <div>
            <h3>背题模式</h3>
            <p>按原题库顺序浏览客观题，点开即看答案与知识点，不计分、不进错题本。</p>
          </div>
          <Button>开始背题</Button>
        </Link>
      </div>

      <div className="panel home-chart-panel">
        <div className="home-chart-head">
          <div>
            <h3 style={{ margin: 0 }}>章节掌握概览</h3>
            <p className="home-chart-sub">柱状：已练习题数 · 折线：正确率（未测试不计入 0%）</p>
          </div>
          <Button type="link" onClick={() => navigate('/chapters')}>
            去练习
          </Button>
        </div>

        <div className="chart-wrap home-mastery-chart">
          <ResponsiveContainer>
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
              onClick={(state: any) => {
                if (state?.activePayload?.[0]) navigate('/chapters');
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(47,128,255,0.12)" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: '#7a8699' }}
                tickLine={false}
                axisLine={{ stroke: 'rgba(47,128,255,0.15)' }}
                label={{ value: '章', position: 'insideBottomRight', offset: -2, fontSize: 11, fill: '#7a8699' }}
              />
              <YAxis
                yAxisId="left"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#7a8699' }}
                width={36}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: '#7a8699' }}
                width={36}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                cursor={{ fill: 'rgba(47,128,255,0.06)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as (typeof chartData)[number];
                  return (
                    <div className="home-chart-tooltip">
                      <strong>{row.label}</strong>
                      <div>已练习 {row.practiced} / {row.total} 题（完成 {row.progress}%）</div>
                      <div>
                        正确率{' '}
                        {row.status === '未测试'
                          ? '未测试'
                          : row.accuracy == null
                            ? '样本不足'
                            : `${row.accuracy}%`}
                      </div>
                      <div>错题 {row.wrong} · 状态 {row.status}</div>
                    </div>
                  );
                }}
              />
              <Legend
                verticalAlign="top"
                height={28}
                formatter={(value) => <span style={{ color: '#5b6b7c', fontSize: 12 }}>{value}</span>}
              />
              <Bar
                yAxisId="left"
                dataKey="practiced"
                name="已练习题数"
                fill="#2F80FF"
                radius={[8, 8, 0, 0]}
                maxBarSize={28}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="accuracy"
                name="正确率%"
                stroke="#78B0FF"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#2F80FF', strokeWidth: 0 }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="home-chart-summary">
          <div className="home-chart-chip">
            <span>已练习</span>
            <strong>
              {data.practiced_questions ?? 0}/{data.total_questions ?? 0}
            </strong>
          </div>
          <div className="home-chart-chip">
            <span>总正确率</span>
            <strong>{formatPercent(data.accuracy)}</strong>
          </div>
          <div className="home-chart-chip">
            <span>错题</span>
            <strong>{data.wrong_count ?? 0}</strong>
          </div>
          <div className="home-chart-chip muted">横轴为章节号 · 点击图表可去练习</div>
        </div>
      </div>

      <div className="panel home-backup">
        <div>
          <strong>备份我的学习记录</strong>
          <p>把做题、错题、答疑和背题进度下载成一个文件，留在手机或电脑里。服务器每天也会自动备份。</p>
        </div>
        <Button icon={<DownloadOutlined />} href={api.exportRecordsUrl} download>
          下载备份
        </Button>
      </div>
    </div>
  );
}
