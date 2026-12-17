import { useEffect, useState } from 'react';
import { Button, Checkbox, Form, InputNumber, Radio, Select, Spin, message } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { api, typeLabel } from '../api';

export default function RandomPage() {
  const [chapters, setChapters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const [form] = Form.useForm();

  useEffect(() => {
    api
      .chapters()
      .then((d) => setChapters(d.chapters || []))
      .catch((e) => message.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  const onFinish = async (values: any) => {
    setSubmitting(true);
    try {
      const count = values.count_mode === 'custom' ? values.custom_count : values.count_mode;
      const body: any = {
        count,
        types: values.types?.length ? values.types : undefined,
        shuffle_options: true,
      };
      if (values.scope === 'chapters') body.chapter_ids = values.chapter_ids;
      if (values.scope === 'supplemental') body.only_supplemental = true;
      if (values.scope === 'wrong') body.only_wrong = true;
      if (values.scope === 'unmastered') body.only_unmastered = true;
      if (values.scope === 'all_plus_supp') body.include_supplemental = true;

      const session = await api.createRandomSession(body);
      navigate(`/practice/${session.id}`);
    } catch (e: any) {
      if (e.available != null) message.warning(`${e.message}（可抽 ${e.available} 题）`);
      else message.error(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spin />;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>随机抽题</h1>
          <p>每次新建练习重新随机；中途退出会保留本轮题目列表。</p>
        </div>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')}>
          返回首页
        </Button>
      </div>

      <div className="panel mobile-stack-form" style={{ maxWidth: 720, width: '100%' }}>
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            count_mode: 20,
            scope: 'all',
            types: [],
            custom_count: 15,
          }}
          onFinish={onFinish}
        >
          <Form.Item name="count_mode" label="抽题数量" rules={[{ required: true }]}>
            <Radio.Group optionType="button" buttonStyle="solid">
              <Radio.Button value={20}>20 题</Radio.Button>
              <Radio.Button value={30}>30 题</Radio.Button>
              <Radio.Button value={50}>50 题</Radio.Button>
              <Radio.Button value="all">全部</Radio.Button>
              <Radio.Button value="custom">自定义</Radio.Button>
            </Radio.Group>
          </Form.Item>

          <Form.Item noStyle shouldUpdate={(p, c) => p.count_mode !== c.count_mode}>
            {({ getFieldValue }) =>
              getFieldValue('count_mode') === 'custom' ? (
                <Form.Item name="custom_count" label="自定义数量" rules={[{ required: true }]}>
                  <InputNumber min={1} max={234} style={{ width: '100%', maxWidth: 200 }} />
                </Form.Item>
              ) : null
            }
          </Form.Item>

          <Form.Item name="scope" label="抽题范围" rules={[{ required: true }]}>
            <Radio.Group>
              <Radio value="all">全部 13 章</Radio>
              <Radio value="chapters">指定章节</Radio>
              <Radio value="supplemental">仅补充题</Radio>
              <Radio value="wrong">仅错题本</Radio>
              <Radio value="unmastered">仅未掌握</Radio>
              <Radio value="all_plus_supp">13 章 + 补充题</Radio>
            </Radio.Group>
          </Form.Item>

          <Form.Item noStyle shouldUpdate={(p, c) => p.scope !== c.scope}>
            {({ getFieldValue }) =>
              getFieldValue('scope') === 'chapters' ? (
                <Form.Item name="chapter_ids" label="选择章节" rules={[{ required: true, message: '请选择至少一个章节' }]}>
                  <Select
                    mode="multiple"
                    style={{ width: '100%' }}
                    options={chapters.map((c) => ({
                      value: c.id,
                      label: `${c.title}（${c.question_count}题）`,
                    }))}
                  />
                </Form.Item>
              ) : null
            }
          </Form.Item>

          <Form.Item name="types" label="题型（可多选，不选则混合）">
            <Checkbox.Group options={Object.entries(typeLabel).map(([value, label]) => ({ value, label }))} />
          </Form.Item>

          <Button type="primary" htmlType="submit" loading={submitting} size="large" block>
            开始随机练习
          </Button>
        </Form>
      </div>
    </div>
  );
}
