import { Button, Collapse, Spin, message } from 'antd';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';
import { copyText } from '../api';
import RichMarkdown from './RichMarkdown';
import PptPageLink from './PptPageLink';
import AnswerContent, { answerToPlainText, parseStructured } from './AnswerContent';

/** 从模型 Markdown 中拆出简短 / 详细两部分 */
export function splitAnalysis(content: string): { brief: string; detailed: string; raw: string } {
  const raw = (content || '').trim();
  if (!raw) return { brief: '', detailed: '', raw: '' };

  const briefMatch = raw.match(/##\s*简短解析\s*([\s\S]*?)(?=##\s*详细解析|$)/i);
  const detailedMatch = raw.match(/##\s*详细解析\s*([\s\S]*?)$/i);

  if (briefMatch || detailedMatch) {
    return {
      brief: (briefMatch?.[1] || '').trim(),
      detailed: (detailedMatch?.[1] || '').trim(),
      raw,
    };
  }

  const parts = raw.split(/^##\s+/m).filter(Boolean);
  if (parts.length >= 2) {
    const brief = parts.slice(0, 2).map((p) => `## ${p.trim()}`).join('\n\n');
    const detailed = parts.slice(2).map((p) => `## ${p.trim()}`).join('\n\n');
    return { brief: brief.trim(), detailed: detailed.trim(), raw };
  }

  return { brief: raw, detailed: '', raw };
}

function splitDetailedSections(detailed: string): { knowledge: string; ppt: string; rest: string } {
  const text = (detailed || '').trim();
  if (!text) return { knowledge: '', ppt: '', rest: '' };

  const knowledgeMatch = text.match(/###\s*知识点讲解\s*([\s\S]*?)(?=###\s*PPT|###\s*课件|$)/i);
  const pptMatch = text.match(/###\s*(?:PPT对应位置|PPT\s*对应位置|课件对应|课件依据)\s*([\s\S]*?)$/i);

  if (knowledgeMatch || pptMatch) {
    return {
      knowledge: (knowledgeMatch?.[1] || '').trim(),
      ppt: (pptMatch?.[1] || '').trim(),
      rest: '',
    };
  }

  return { knowledge: '', ppt: '', rest: text };
}

/** 给未加粗的旧内容补一层轻量重点识别 */
function autoMarkPlain(text: string): string {
  let s = text;
  if (!/\*\*[^*]+\*\*/.test(s)) {
    s = s
      .replace(/(正确答案|标准答案|参考答案)\s*(是|为)?\s*[：:]?\s*([^。；;\n【]+)/g, '$1是 **$3**')
      .replace(/(错因|核心考点|易错点)\s*[：:]\s*([^。；;\n]+)/g, '$1：**$2**')
      .replace(/「([^」]{1,24})」/g, '「**$1**」');
  }
  return s;
}

function extractBriefTag(brief: string): { tag: string | null; body: string } {
  const m = brief.trim().match(/^【([^】]+)】\s*/);
  if (!m) return { tag: null, body: brief.trim() };
  return { tag: m[1], body: brief.trim().slice(m[0].length).trim() };
}

function isErrorTag(tag: string) {
  return /张冠李戴|概念混淆|漏项|多答|公式|计算|审题|条件|顺序|选项|其他|易错|注意/.test(tag);
}

function renderBlocks(text: string) {
  return <RichMarkdown content={autoMarkPlain(text)} />;
}

function extractPptRefs(text: string): Array<{ page: number; slide: string | null }> {
  const refs = new Map<number, string | null>();
  const re = /PDF\s*第?\s*(\d+)\s*页(?:\s*[\/／]\s*幻灯片\s*(\d+))?|第\s*(\d+)\s*页(?:\s*[\/／]\s*幻灯片\s*(\d+))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const page = Number(m[1] || m[3]);
    if (!refs.has(page)) refs.set(page, m[2] || m[4] || null);
  }
  return [...refs].map(([page, slide]) => ({ page, slide }));
}

function SectionCard(props: { title: string; eyebrow?: string; children: ReactNode; tone?: 'knowledge' | 'ppt' }) {
  return (
    <section className={`analysis-section analysis-section-${props.tone || 'knowledge'}`}>
      <div className="analysis-section-head">
        {props.eyebrow && <span className="analysis-section-eyebrow">{props.eyebrow}</span>}
        <h4>{props.title}</h4>
      </div>
      <div className="analysis-section-body">{props.children}</div>
    </section>
  );
}

export default function AnalysisView(props: {
  content?: string | null;
  loading?: boolean;
  emptyText?: string;
  defaultOpenDetailed?: boolean;
  /** 传入则显示“重新生成”按钮 */
  onRegenerate?: () => void;
  regenerating?: boolean;
}) {
  const { brief, detailed, raw } = splitAnalysis(props.content || '');
  const sections = splitDetailedSections(detailed);
  const pptRefs = extractPptRefs(sections.ppt || detailed || raw);

  if (props.loading) {
    return (
      <div className="analysis-view loading">
        <Spin size="small" />
        <span>正在生成辨析…</span>
      </div>
    );
  }

  if (!raw) {
    return <div className="analysis-view empty">{props.emptyText || '暂无辨析'}</div>;
  }

  const toolbar = (
    <div className="analysis-toolbar">
      <Button
        size="small"
        type="text"
        icon={<CopyOutlined />}
        onClick={async () =>
          (await copyText(answerToPlainText(raw).replace(/\*\*/g, ''))) ? message.success('已复制') : message.error('复制失败')
        }
      >
        复制
      </Button>
      {props.onRegenerate && (
        <Button
          size="small"
          type="text"
          icon={<ReloadOutlined />}
          loading={props.regenerating}
          onClick={props.onRegenerate}
        >
          重新生成
        </Button>
      )}
    </div>
  );

  if (parseStructured(raw)) {
    return (
      <div className="analysis-view">
        <AnswerContent content={raw} />
        {toolbar}
      </div>
    );
  }

  const detailedBody = (
    <div className="analysis-detailed-grid">
      {(sections.knowledge || sections.rest) && (
        <SectionCard title="知识点讲解" eyebrow="Concept" tone="knowledge">
          {renderBlocks(sections.knowledge || sections.rest)}
        </SectionCard>
      )}
      {!!sections.ppt && (
        <SectionCard title="PPT 对应位置" eyebrow="Slides" tone="ppt">
          {!!pptRefs.length && (
            <div className="analysis-ppt-ref-row">
              {pptRefs.map((ref) => (
                <PptPageLink key={ref.page} page={ref.page} slide={ref.slide} />
              ))}
            </div>
          )}
          {renderBlocks(sections.ppt)}
        </SectionCard>
      )}
      {!sections.knowledge && !sections.ppt && !sections.rest && (
        <div className="analysis-body detailed">{renderBlocks(detailed)}</div>
      )}
    </div>
  );

  const briefSource = brief || raw;
  const { tag: briefTag, body: briefBody } = extractBriefTag(briefSource);

  return (
    <div className="analysis-view">
      <div className="analysis-brief">
        <div className="analysis-brief-top">
          <div className="analysis-label">一眼看懂</div>
          {briefTag && (
            <span className={`analysis-brief-tag ${isErrorTag(briefTag) ? 'is-warn' : 'is-ok'}`}>{briefTag}</span>
          )}
        </div>
        <div className="analysis-body">{renderBlocks(briefBody || briefSource)}</div>
      </div>

      {!!detailed && (
        <Collapse
          ghost
          className="analysis-collapse"
          defaultActiveKey={props.defaultOpenDetailed ? ['detail'] : []}
          items={[
            {
              key: 'detail',
              label: '展开详细解析 · 知识点与课件定位',
              children: detailedBody,
            },
          ]}
        />
      )}

      {!detailed && brief !== raw && (
        <Collapse
          ghost
          className="analysis-collapse"
          items={[
            {
              key: 'raw',
              label: '查看完整内容',
              children: <div className="analysis-body detailed">{renderBlocks(raw)}</div>,
            },
          ]}
        />
      )}

      {toolbar}
    </div>
  );
}
