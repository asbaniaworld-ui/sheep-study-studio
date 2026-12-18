import { useState } from 'react';
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import RichMarkdown, { MathBlock } from './RichMarkdown';
import PptPageLink from './PptPageLink';

export interface StructuredAnswer {
  format: 'structured_v1';
  title: string;
  direct_answer: string;
  sections: Array<{ heading: string; content: string }>;
  formulas: Array<{ latex: string; explanation: string }>;
  comparison_table: { headers: string[]; rows: string[][] } | null;
  key_points: string[];
  confusions: string[];
  sources: Array<{ pdf_page: number; slide_number?: string | null; description: string }>;
  ppt_note: string;
  supplementary_notes: string[];
}

export function parseStructured(content: string): StructuredAnswer | null {
  const t = (content || '').trim();
  if (!t.startsWith('{')) return null;
  try {
    const o = JSON.parse(t);
    return o && o.format === 'structured_v1' ? (o as StructuredAnswer) : null;
  } catch {
    return null;
  }
}

/** 复制用纯文本（不含 JSON/Markdown 符号噪音） */
export function answerToPlainText(content: string): string {
  const s = parseStructured(content);
  if (!s) return content;
  const out: string[] = [];
  if (s.title) out.push(s.title, '');
  if (s.direct_answer) out.push(`结论：${s.direct_answer}`, '');
  for (const sec of s.sections) out.push(sec.heading ? `【${sec.heading}】` : '', sec.content, '');
  for (const f of s.formulas) out.push(`公式：${f.latex}${f.explanation ? `（${f.explanation}）` : ''}`);
  if (s.comparison_table) {
    out.push('', s.comparison_table.headers.join(' | '));
    for (const r of s.comparison_table.rows) out.push(r.join(' | '));
  }
  if (s.key_points.length) out.push('', '考试要点：', ...s.key_points.map((p) => `· ${p}`));
  if (s.confusions.length) out.push('', '易混淆：', ...s.confusions.map((p) => `· ${p}`));
  if (s.sources.length) out.push('', '参考课件：', ...s.sources.map((x) => `· PDF第${x.pdf_page}页 ${x.description}`));
  if (s.supplementary_notes.length) out.push('', '补充知识：', ...s.supplementary_notes.map((p) => `· ${p}`));
  return out.join('\n').replace(/\*\*/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

function StructuredView({ data }: { data: StructuredAnswer }) {
  const [expanded, setExpanded] = useState(true);
  const hasDetail = data.sections.length > 0 || data.formulas.length > 0 || !!data.comparison_table;

  return (
    <div className="sa">
      {data.title && <div className="sa-title">{data.title}</div>}
      {data.direct_answer && (
        <div className="sa-direct">
          <span className="sa-direct-label">结论</span>
          <RichMarkdown content={data.direct_answer} />
        </div>
      )}

      {hasDetail && expanded && (
        <div className="sa-detail">
          {data.comparison_table && (
            <section className="sa-block">
              <h4 className="sa-h">对比一览</h4>
              <div className="md-table-wrap">
                <table className="md-table">
                  <thead>
                    <tr>
                      {data.comparison_table.headers.map((h, i) => (
                        <th key={i}>
                          <RichMarkdown content={h} className="rich-md-inline" />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.comparison_table.rows.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci}>
                            <RichMarkdown content={c} className="rich-md-inline" />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {data.formulas.length > 0 && (
            <section className="sa-block">
              <h4 className="sa-h">关键公式</h4>
              {data.formulas.map((f, i) => (
                <div key={i} className="sa-formula">
                  <MathBlock latex={f.latex} />
                  {f.explanation && <RichMarkdown content={f.explanation} className="sa-formula-note" />}
                </div>
              ))}
            </section>
          )}

          {data.sections.map((sec, i) => (
            <section key={i} className="sa-block">
              {sec.heading && <h4 className="sa-h">{sec.heading}</h4>}
              <RichMarkdown content={sec.content} />
            </section>
          ))}
        </div>
      )}

      {data.key_points.length > 0 && (
        <section className="sa-block sa-points">
          <h4 className="sa-h">考试要点</h4>
          <ul>
            {data.key_points.map((p, i) => (
              <li key={i}>
                <RichMarkdown content={p} className="rich-md-inline" />
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.confusions.length > 0 && expanded && (
        <section className="sa-block sa-confusions">
          <h4 className="sa-h">易混淆</h4>
          <ul>
            {data.confusions.map((p, i) => (
              <li key={i}>
                <RichMarkdown content={p} className="rich-md-inline" />
              </li>
            ))}
          </ul>
        </section>
      )}

      {hasDetail && (
        <button type="button" className="sa-toggle" onClick={() => setExpanded((v) => !v)}>
          {expanded ? (
            <>
              收起详细解析 <UpOutlined />
            </>
          ) : (
            <>
              展开详细解析 <DownOutlined />
            </>
          )}
        </button>
      )}

      <section className="sa-sources">
        <div className="sa-sources-head">参考课件</div>
        {data.sources.length > 0 ? (
          <ul>
            {data.sources.map((s) => (
              <li key={s.pdf_page}>
                <PptPageLink page={s.pdf_page} slide={s.slide_number} />
                {s.description && <span className="sa-source-desc">{s.description}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="sa-sources-empty">{data.ppt_note || '老师提供的课程 PPT 中未检索到明确依据。'}</div>
        )}
        {data.sources.length > 0 && data.ppt_note && <div className="sa-sources-note">{data.ppt_note}</div>}
      </section>

      {data.supplementary_notes.length > 0 && (
        <section className="sa-supplement">
          <div className="sa-supplement-head">补充知识 · 非课件内容</div>
          <ul>
            {data.supplementary_notes.map((p, i) => (
              <li key={i}>
                <RichMarkdown content={p} className="rich-md-inline" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** AI 回答统一出口：结构化 JSON → 结构化视图；其余 → 完整 Markdown 渲染 */
export default function AnswerContent(props: { content: string; citations?: any[] }) {
  const structured = parseStructured(props.content);
  if (structured) return <StructuredView data={structured} />;
  return (
    <div className="sa">
      <RichMarkdown content={props.content} />
      {!!props.citations?.length && (
        <section className="sa-sources">
          <div className="sa-sources-head">检索到的课件页</div>
          <ul>
            {props.citations.slice(0, 5).map((c: any) => (
              <li key={c.pdf_page}>
                <PptPageLink page={c.pdf_page} slide={c.slide_number} />
                {c.title && <span className="sa-source-desc">{c.title}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
