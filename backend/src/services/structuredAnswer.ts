import type { KbHit } from './knowledgeBase.js';

export interface StructuredSource {
  pdf_page: number;
  slide_number?: string | null;
  description: string;
}

export interface StructuredAnswer {
  format: 'structured_v1';
  title: string;
  direct_answer: string;
  sections: Array<{ heading: string; content: string }>;
  formulas: Array<{ latex: string; explanation: string }>;
  comparison_table: { headers: string[]; rows: string[][] } | null;
  key_points: string[];
  confusions: string[];
  sources: StructuredSource[];
  ppt_note: string;
  supplementary_notes: string[];
}

const asText = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const asTextList = (v: unknown) =>
  Array.isArray(v) ? v.map(asText).filter(Boolean) : asText(v) ? [asText(v)] : [];

/** 从模型输出中取出 JSON 对象（兼容 ```json 包裹或前后夹杂文字） */
export function extractJsonObject(raw: string): unknown | null {
  const text = (raw || '').trim();
  if (!text) return null;
  const candidates: string[] = [text];
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1]);
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // try next
    }
  }
  return null;
}

function normalizeTable(v: any): StructuredAnswer['comparison_table'] {
  if (!v || typeof v !== 'object') return null;
  const headers = asTextList(v.headers);
  if (headers.length < 2 || !Array.isArray(v.rows)) return null;
  const rows = (v.rows as unknown[])
    .filter(Array.isArray)
    .map((r) => {
      const cells = (r as unknown[]).map(asText);
      while (cells.length < headers.length) cells.push('');
      return cells.slice(0, headers.length);
    })
    .filter((r) => r.some(Boolean));
  return rows.length ? { headers, rows } : null;
}

/**
 * 校验并规范化模型 JSON；页码只保留真实 RAG 命中页，杜绝编造。
 * 返回 null 表示不可用（调用方走 Markdown 兜底）。
 */
export function normalizeStructured(raw: unknown, hits: KbHit[]): StructuredAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, any>;

  const sections = Array.isArray(o.sections)
    ? o.sections
        .map((s: any) => ({ heading: asText(s?.heading), content: asText(s?.content) }))
        .filter((s: { heading: string; content: string }) => s.content)
    : [];
  const formulas = Array.isArray(o.formulas)
    ? o.formulas
        .map((f: any) => ({
          latex: asText(f?.latex).replace(/^\$+|\$+$/g, '').trim(),
          explanation: asText(f?.explanation),
        }))
        .filter((f: { latex: string }) => f.latex)
    : [];

  const direct = asText(o.direct_answer);
  if (!direct && !sections.length) return null;

  const hitByPage = new Map(hits.map((h) => [h.pdf_page, h]));
  const seen = new Set<number>();
  const sources: StructuredSource[] = [];
  for (const s of Array.isArray(o.sources) ? o.sources : []) {
    const page = Number(s?.pdf_page);
    const hit = hitByPage.get(page);
    if (!hit || seen.has(page)) continue;
    seen.add(page);
    sources.push({
      pdf_page: page,
      slide_number: hit.slide_number,
      description: asText(s?.description) || hit.title || hit.chapter_title || '',
    });
  }

  return {
    format: 'structured_v1',
    title: asText(o.title),
    direct_answer: direct,
    sections,
    formulas,
    comparison_table: normalizeTable(o.comparison_table),
    key_points: asTextList(o.key_points),
    confusions: asTextList(o.confusions),
    sources,
    ppt_note: hits.length ? asText(o.ppt_note) : '老师提供的课程 PPT 中未检索到明确依据。',
    supplementary_notes: asTextList(o.supplementary_notes),
  };
}

export function isStructuredContent(content: string): boolean {
  const t = (content || '').trim();
  return t.startsWith('{') && t.includes('"structured_v1"');
}

/** 结构化回答转成纯文本：用于多轮对话历史回灌模型 */
export function structuredToPlain(content: string): string {
  if (!isStructuredContent(content)) return content;
  const parsed = extractJsonObject(content) as StructuredAnswer | null;
  if (!parsed) return content;
  const lines: string[] = [];
  if (parsed.title) lines.push(parsed.title);
  if (parsed.direct_answer) lines.push(`结论：${parsed.direct_answer}`);
  for (const s of parsed.sections || []) lines.push(`${s.heading}：${s.content}`);
  for (const p of parsed.key_points || []) lines.push(`- ${p}`);
  return lines.join('\n');
}
