import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { config } from '../config.js';
import { getDb, getMeta, setMeta } from '../db/index.js';

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse') as (buf: Buffer, opts?: any) => Promise<{ text: string; numpages: number; info?: any }>;

export interface KbHit {
  pdf_page: number;
  slide_number: string | null;
  chapter_id: number | null;
  chapter_title: string | null;
  title: string | null;
  content: string;
  score: number;
}

const CHAPTER_PAGE_RANGES: Array<{ id: number; title: string; ranges: Array<[number, number]> }> = [
  { id: 1, title: '第一章 绪论', ranges: [[1, 73]] },
  { id: 2, title: '第二章 X射线物理学基础', ranges: [[74, 226]] },
  { id: 3, title: '第三章 X射线衍射理论基础', ranges: [[227, 349]] },
  { id: 4, title: '第四章 X射线衍射方法及在多晶物相分析中的应用', ranges: [[350, 470]] },
  { id: 5, title: '第五章 电子与物质的相互作用', ranges: [[471, 482]] },
  { id: 7, title: '第七章 扫描电子显微分析', ranges: [[483, 576]] },
  { id: 6, title: '第六章 透射电子显微分析（电子衍射和成像分析）', ranges: [[577, 714]] },
  { id: 8, title: '第八章 X射线光电子和俄歇电子能谱分析', ranges: [[715, 790]] },
  { id: 10, title: '第十章 红外和拉曼分析', ranges: [[791, 856]] },
];

function chapterForPage(page: number): { id: number | null; title: string | null } {
  for (const ch of CHAPTER_PAGE_RANGES) {
    for (const [a, b] of ch.ranges) {
      if (page >= a && page <= b) return { id: ch.id, title: ch.title };
    }
  }
  return { id: null, title: null };
}

function extractSlideNumber(text: string): string | null {
  const patterns = [
    /(?:第\s*)?(\d{1,3})\s*(?:页|幻灯片|slide)/i,
    /\b(\d{1,3})\s*\/\s*\d{1,3}\b/,
    /(?:^|\n)\s*(\d{1,3})\s*$/m,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[1];
  }
  return null;
}

function extractTitle(text: string): string {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[0]?.slice(0, 80) || '';
}

/** PPT 导出 PDF 常把每个字拆开（如“衍 射”），检索前先合并。 */
function densifyPdfText(text: string): string {
  return text
    .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '')
    .replace(/(?<=[A-Za-z0-9])\s+(?=[A-Za-z0-9])/g, '')
    .replace(/(?<=[\u4e00-\u9fff])\s+(?=[A-Za-z0-9])/g, '')
    .replace(/(?<=[A-Za-z0-9])\s+(?=[\u4e00-\u9fff])/g, '')
    .replace(/\s*([，。；：、（）·•])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunkText(text: string, size = 700, overlap = 120): string[] {
  const clean = densifyPdfText(text.replace(/\s+\n/g, '\n'));
  if (clean.length <= size) return clean ? [clean] : [];
  const chunks: string[] = [];
  let i = 0;
  while (i < clean.length) {
    chunks.push(clean.slice(i, i + size));
    i += size - overlap;
  }
  return chunks;
}

export function getKbStatus() {
  const db = getDb();
  const pages = (db.prepare('SELECT COUNT(*) AS c FROM kb_pages').get() as { c: number }).c;
  const chunks = (db.prepare('SELECT COUNT(*) AS c FROM kb_chunks').get() as { c: number }).c;
  return {
    built: pages > 0,
    page_count: pages,
    chunk_count: chunks,
    built_at: getMeta('kb_built_at'),
    source_pdf: getMeta('kb_source_pdf'),
    source_mtime: getMeta('kb_source_mtime'),
    pdf_exists: fs.existsSync(config.pptPdfPath),
    pdf_path: config.pptPdfPath,
  };
}

/**
 * pdf-parse 默认合并全文；通过 pagerender 按页收集文本，保留 PDF 页码。
 */
async function extractPages(pdfPath: string): Promise<Array<{ page: number; text: string }>> {
  const dataBuffer = fs.readFileSync(pdfPath);
  const pages: Array<{ page: number; text: string }> = [];

  await pdfParse(dataBuffer, {
    pagerender: async (pageData: any) => {
      const textContent = await pageData.getTextContent();
      const strings = (textContent.items || [])
        .map((item: any) => (typeof item.str === 'string' ? item.str : ''))
        .filter(Boolean);
      const text = strings.join(' ').replace(/\s+/g, ' ').trim();
      pages.push({ page: pageData.pageIndex + 1, text });
      return text;
    },
  });

  // 若 pagerender 未按预期填充，回退：整份解析后无法精确分页，则拆成单页占位
  if (!pages.length) {
    const result = await pdfParse(dataBuffer);
    const approx = result.text || '';
    pages.push({
      page: 1,
      text: approx.slice(0, 5000) || '[PDF 文本提取失败]',
    });
  }

  return pages.sort((a, b) => a.page - b.page);
}

export async function buildKnowledgeBase(force = false): Promise<{ pages: number; chunks: number }> {
  if (!fs.existsSync(config.pptPdfPath)) {
    throw new Error(`PPT PDF 不存在: ${config.pptPdfPath}`);
  }

  const stat = fs.statSync(config.pptPdfPath);
  const status = getKbStatus();
  if (!force && status.built && getMeta('kb_source_mtime') === String(stat.mtimeMs)) {
    return { pages: status.page_count, chunks: status.chunk_count };
  }

  console.log('[kb] 开始解析 PDF…', config.pptPdfPath);
  const extracted = await extractPages(config.pptPdfPath);
  console.log(`[kb] 提取到 ${extracted.length} 页文本`);

  const db = getDb();
  const insertPage = db.prepare(
    `INSERT INTO kb_pages(pdf_page, slide_number, chapter_id, chapter_title, title, content, char_count)
     VALUES(?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertChunk = db.prepare(
    `INSERT INTO kb_chunks(pdf_page, chunk_index, chapter_id, title, content)
     VALUES(?, ?, ?, ?, ?)`,
  );
  const insertFts = db.prepare(
    `INSERT INTO kb_fts(content, title, chapter_title, pdf_page) VALUES(?, ?, ?, ?)`,
  );

  db.exec('DELETE FROM kb_fts; DELETE FROM kb_chunks; DELETE FROM kb_pages;');

  let pageCount = 0;
  let chunkCount = 0;

  db.exec('BEGIN');
  try {
    for (const item of extracted) {
      let text = densifyPdfText(item.text || '');
      if (!text) {
        text = `[本页文本提取为空，可能是图片型幻灯片。PDF页码=${item.page}]`;
      }
      const ch = chapterForPage(item.page);
      const title = extractTitle(text);
      const slide = extractSlideNumber(text);

      insertPage.run(item.page, slide, ch.id, ch.title, title, text, text.length);
      insertFts.run(text, title, ch.title || '', item.page);
      pageCount++;

      const chunks = chunkText(text);
      chunks.forEach((chunk, idx) => {
        insertChunk.run(item.page, idx, ch.id, title, chunk);
        chunkCount++;
      });
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  setMeta('kb_built_at', new Date().toISOString());
  setMeta('kb_source_pdf', config.pptPdfPath);
  setMeta('kb_source_mtime', String(stat.mtimeMs));
  setMeta('kb_page_count', String(pageCount));

  fs.mkdirSync(config.kbIndexDir, { recursive: true });
  fs.writeFileSync(
    path.join(config.kbIndexDir, 'status.json'),
    JSON.stringify(getKbStatus(), null, 2),
    'utf8',
  );

  return { pages: pageCount, chunks: chunkCount };
}

export function searchKnowledge(params: {
  query: string;
  chapterId?: number | null;
  limit?: number;
}): KbHit[] {
  const q = params.query?.trim();
  if (!q) return [];
  const limit = params.limit ?? 6;
  const db = getDb();

  const pageCount = (db.prepare('SELECT COUNT(*) AS c FROM kb_pages').get() as { c: number }).c;
  if (!pageCount) return [];

  const terms = tokenizeQuery(q);
  const hits = new Map<number, KbHit>();

  try {
    const ftsQuery = terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
    if (ftsQuery) {
      const rows = db
        .prepare(
          `SELECT pdf_page, title, chapter_title, content, bm25(kb_fts) AS rank
           FROM kb_fts
           WHERE kb_fts MATCH ?
           ORDER BY rank
           LIMIT 40`,
        )
        .all(ftsQuery) as Array<{
        pdf_page: number;
        title: string;
        chapter_title: string;
        content: string;
        rank: number;
      }>;
      for (const row of rows) {
        const page = db.prepare('SELECT * FROM kb_pages WHERE pdf_page = ?').get(row.pdf_page) as any;
        if (!page) continue;
        const score = scoreHit(q, terms, page, params.chapterId);
        const prev = hits.get(page.pdf_page);
        if (!prev || score > prev.score) {
          hits.set(page.pdf_page, {
            pdf_page: page.pdf_page,
            slide_number: page.slide_number,
            chapter_id: page.chapter_id,
            chapter_title: page.chapter_title,
            title: page.title,
            content: page.content,
            score,
          });
        }
      }
    }
  } catch {
    // FTS 语法失败时回退关键词
  }

  for (const term of terms.slice(0, 8)) {
    const rows = db
      .prepare(
        `SELECT * FROM kb_pages
         WHERE content LIKE ? OR title LIKE ?
         LIMIT 20`,
      )
      .all(`%${term}%`, `%${term}%`) as any[];
    for (const page of rows) {
      const score = scoreHit(q, terms, page, params.chapterId);
      const prev = hits.get(page.pdf_page);
      if (!prev || score > prev.score) {
        hits.set(page.pdf_page, {
          pdf_page: page.pdf_page,
          slide_number: page.slide_number,
          chapter_id: page.chapter_id,
          chapter_title: page.chapter_title,
          title: page.title,
          content: page.content,
          score,
        });
      }
    }
  }

  return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

const SEARCH_STOP = new Set([
  '什么', '怎么', '如何', '为什么', '哪些', '哪个', '老师', '课程', '课件', '依据', '简要', '说明',
  '给出', '请', '一下', '这个', '那个', '可以', '进行', '以及', '或者', '还有', '告诉', '解释',
  'pdf', 'ppt', 'page', '页码', '幻灯片', '对应', '位置', '内容', '相关', '关于',
]);

function tokenizeQuery(q: string): string[] {
  const terms: string[] = [];
  const push = (t: string) => {
    const v = t.trim();
    if (v.length >= 2 && !SEARCH_STOP.has(v.toLowerCase()) && !terms.includes(v)) terms.push(v);
  };

  for (const m of q.match(/[A-Za-z][A-Za-z0-9\-]{1,}|[σπαβγλθε₀-₉]+|\d+(?:\.\d+)?/g) || []) {
    push(m);
  }

  // 中文按连续字块切分，并生成 2~4 字滑动窗口，避免“布拉格方程是什么”整块匹配失败
  for (const block of q.match(/[\u4e00-\u9fff]+/g) || []) {
    if (block.length <= 6) push(block);
    for (let n = Math.min(4, block.length); n >= 2; n--) {
      for (let i = 0; i + n <= block.length; i++) {
        push(block.slice(i, i + n));
      }
    }
  }

  return terms.slice(0, 18);
}

function scoreHit(query: string, terms: string[], page: any, chapterId?: number | null): number {
  const content = String(page.content || '');
  const title = String(page.title || '');
  let score = 0;
  terms.forEach((t, idx) => {
    const weight = Math.max(1, 4 - Math.floor(idx / 2)); // 靠前的检索词权重更高
    if (content.includes(t)) score += 2 * weight;
    if (title.includes(t)) score += 3 * weight;
  });
  // 完整短语命中
  const compactQuery = query.replace(/\s+/g, '').slice(0, 12);
  if (compactQuery.length >= 4 && content.replace(/\s+/g, '').includes(compactQuery)) score += 8;
  if (chapterId && page.chapter_id === chapterId) score += 8;
  if (chapterId && page.chapter_id && page.chapter_id !== chapterId) score -= 6;
  score += Math.min(2, (page.char_count || 0) / 800);
  return score;
}

export function formatCitations(hits: KbHit[]) {
  return hits.map((h) => ({
    pdf_page: h.pdf_page,
    slide_number: h.slide_number,
    chapter_id: h.chapter_id,
    chapter_title: h.chapter_title,
    title: h.title,
    excerpt: h.content.slice(0, 280),
  }));
}

export function buildContextBlock(hits: KbHit[]): string {
  if (!hits.length) {
    return '（老师提供的课程 PPT 中未检索到明确依据。）';
  }
  return hits
    .map((h, i) => {
      const slide = h.slide_number ? `；课件幻灯片编号约 ${h.slide_number}` : '';
      return `【片段${i + 1}｜PDF第${h.pdf_page}页${slide}${h.chapter_title ? `｜${h.chapter_title}` : ''}】\n${h.content.slice(0, 900)}`;
    })
    .join('\n\n');
}
