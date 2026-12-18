import { useState } from 'react';
import { Modal, Spin } from 'antd';
import { FilePptOutlined } from '@ant-design/icons';
import { api } from '../api';

/** 可点击的 PPT 页码：弹窗展示该页课件文字 */
export default function PptPageLink(props: { page: number; slide?: string | null; label?: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const show = async () => {
    setOpen(true);
    if (data || loading) return;
    setLoading(true);
    setError(null);
    try {
      setData(await api.kbPage(props.page));
    } catch (e: any) {
      setError(e?.status === 404 ? '课件知识库中没有这一页的文字内容。' : '课件内容加载失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  };

  const text = props.label || `PDF第${props.page}页${props.slide ? ` / 幻灯片${props.slide}` : ''}`;
  return (
    <>
      <button type="button" className="ppt-link" onClick={show}>
        <FilePptOutlined /> {text}
      </button>
      <Modal
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        title={`课件 · ${text}`}
        width={640}
        destroyOnHidden
      >
        {loading && (
          <div className="ppt-page-loading">
            <Spin size="small" /> 正在加载课件内容…
          </div>
        )}
        {error && <div className="ppt-page-error">{error}</div>}
        {data && (
          <div className="ppt-page-body">
            {(data.chapter_title || data.title) && (
              <div className="ppt-page-meta">
                {data.chapter_title}
                {data.title ? ` · ${data.title}` : ''}
              </div>
            )}
            <pre className="ppt-page-text">{data.content}</pre>
          </div>
        )}
      </Modal>
    </>
  );
}
