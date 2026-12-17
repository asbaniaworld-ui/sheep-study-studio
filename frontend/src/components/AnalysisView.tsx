import { Collapse, Spin } from 'antd';
import type { ReactNode } from 'react';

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

function inlineFormat(text: string): ReactNode[] {
  const source = autoMarkPlain(text);
  const nodes: ReactNode[] = [];
  const re =
    /(\*\*[^*]+\*\*|`[^`]+`|【[^】]+】|PDF\s*第?\s*\d+\s*页(?:\s*[\/／]\s*幻灯片\s*\d+)?|第\s*\d+\s*页(?:\s*[\/／]\s*幻灯片\s*\d+)?|幻灯片\s*\d+)/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(source))) {
    if (m.index > last) nodes.push(source.slice(last, m.index));
    const token = m[0];
    if (token.startsWith('**')) {
      const inner = token.slice(2, -2);
      const isWarn = /错因|易错|注意|误|错误/.test(inner);
      nodes.push(
        <mark key={key++} className={`analysis-mark ${isWarn ? 'is-warn' : 'is-key'}`}>
          {inner}
        </mark>,
      );
    } else if (token.startsWith('`')) {
      nodes.push(
        <code key={key++} className="analysis-code">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('【')) {
      const tagText = token.slice(1, -1);
      nodes.push(
        <mark key={key++} className={`analysis-mark is-tag ${isErrorTag(tagText) ? 'is-warn-tag' : 'is-ok-tag'}`}>
          {token}
        </mark>,
      );
    } else {
      nodes.push(
        <span key={key++} className="analysis-ppt-chip">
          {token.replace(/\s+/g, '')}
        </span>,
      );
    }
    last = m.index + token.length;
  }
  if (last < source.length) nodes.push(source.slice(last));
  return nodes;
}

function renderBlocks(text: string) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let listBuf: { ordered: boolean; items: string[] } | null = null;
  let key = 0;

  const flushList = () => {
    if (!listBuf) return;
    const Tag = listBuf.ordered ? 'ol' : 'ul';
    blocks.push(
      <Tag key={key++} className="analysis-list">
        {listBuf.items.map((item, i) => (
          <li key={i}>{inlineFormat(item)}</li>
        ))}
      </Tag>,
    );
    listBuf = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    if (/^###\s+/.test(line)) {
      flushList();
      blocks.push(
        <h4 key={key++} className="analysis-h4">
          {line.replace(/^###\s+/, '')}
        </h4>,
      );
      continue;
    }
    if (/^##\s+/.test(line)) {
      flushList();
      blocks.push(
        <h3 key={key++} className="analysis-h3">
          {line.replace(/^##\s+/, '')}
        </h3>,
      );
      continue;
    }

    const bullet = line.match(/^[-*•]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)、]\s*(.+)$/);
    if (bullet || numbered) {
      const ordered = !!numbered;
      const item = (bullet?.[1] || numbered?.[1] || '').trim();
      if (!listBuf || listBuf.ordered !== ordered) {
        flushList();
        listBuf = { ordered, items: [item] };
      } else {
        listBuf.items.push(item);
      }
      continue;
    }

    flushList();
    blocks.push(
      <p key={key++} className={/^\*\*.+\*\*$/.test(line) ? 'analysis-lead' : undefined}>
        {inlineFormat(line)}
      </p>,
    );
  }
  flushList();
  return blocks;
}

function extractPptRefs(text: string): string[] {
  const refs = new Set<string>();
  const re = /PDF\s*第?\s*(\d+)\s*页(?:\s*[\/／]\s*幻灯片\s*(\d+))?|第\s*(\d+)\s*页(?:\s*[\/／]\s*幻灯片\s*(\d+))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const page = m[1] || m[3];
    const slide = m[2] || m[4];
    refs.add(slide ? `PDF第${page}页 / 幻灯片${slide}` : `PDF第${page}页`);
  }
  return [...refs];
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
                <span key={ref} className="analysis-ppt-chip solid">
                  {ref}
                </span>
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
            <span className={`analysis-brief-tag ${isErrorTag(briefTag) ? 'is-warn' : 'is-ok'}`}>
              {briefTag}
            </span>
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
    </div>
  );
}
