import { config } from '../config.js';
import { getDb } from '../db/index.js';
import type { QuestionRecord, QuestionType } from '../types.js';
import { callDeepseek } from './deepseek.js';
import { parseFillBlankStem, splitTopLevelAnswers } from './fillBlank.js';
import { normalizeTrueFalse } from './grading.js';
import { buildContextBlock, searchKnowledge, type KbHit } from './knowledgeBase.js';
import { getQuestionById, rowToQuestion } from './questions.js';
import { extractJsonObject } from './structuredAnswer.js';

const OBJECTIVE_TYPES: QuestionType[] = ['single_choice', 'fill_blank', 'true_false'];
const LAST_SCOPE_KEY = '__last__';

export type MemorizeChapter = 'all' | 'supplemental' | number;

export function parseMemorizeChapter(v: unknown): MemorizeChapter {
  const s = String(v ?? 'all');
  if (s === 'all' || !s) return 'all';
  if (s === 'supplemental') return 'supplemental';
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) throw Object.assign(new Error('章节参数无效'), { status: 400 });
  return n;
}

export function parseMemorizeType(v: unknown): QuestionType | 'all' {
  const s = String(v ?? 'all');
  if (s === 'all' || !s) return 'all';
  if (!OBJECTIVE_TYPES.includes(s as QuestionType)) {
    throw Object.assign(new Error('背题模式仅支持选择题、填空题、判断题'), { status: 400 });
  }
  return s as QuestionType;
}

export function scopeKey(chapter: MemorizeChapter, type: QuestionType | 'all') {
  return `${chapter}|${type}`;
}

/** 按题目展示所需的答案结构；只读原题库字段，不改写标准答案 */
function buildAnswerView(q: QuestionRecord) {
  if (q.question_type === 'single_choice') {
    const key = q.correct_option_key || q.correct_answer;
    const opt = q.options.find((o) => o.key === key);
    return { kind: 'single_choice' as const, key, text: opt?.text || '', raw: q.correct_answer };
  }
  if (q.question_type === 'true_false') {
    const v = normalizeTrueFalse(q.correct_answer);
    return { kind: 'true_false' as const, value: v, raw: q.correct_answer };
  }
  const { blankCount } = parseFillBlankStem(q.question);
  const slots = splitTopLevelAnswers(q.correct_answer);
  const perBlank = blankCount > 0 && slots.length === blankCount;
  return {
    kind: 'fill_blank' as const,
    blank_count: blankCount,
    blanks: perBlank ? slots : [],
    raw: q.correct_answer,
  };
}

export function listMemorizeQuestions(userId: string, chapter: MemorizeChapter, type: QuestionType | 'all') {
  const where: string[] = [`q.question_type IN ('single_choice','fill_blank','true_false')`];
  const params: Array<string | number> = [];
  if (chapter === 'supplemental') where.push(`q.section_id = 'supplemental'`);
  else if (chapter !== 'all') {
    where.push(`q.course_chapter_id = ? AND q.section_id != 'supplemental'`);
    params.push(chapter);
  }
  if (type !== 'all') {
    where.push('q.question_type = ?');
    params.push(type);
  }
  // 原题库顺序 = 章节顺序（补充题最后）+ 原题号
  const rows = getDb()
    .prepare(
      `SELECT q.* FROM questions q WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN q.section_id = 'supplemental' THEN 999 ELSE q.course_chapter_id END, q.legacy_id`,
    )
    .all(...params) as any[];

  const mastered = new Set(
    (
      getDb().prepare('SELECT question_id FROM memorize_mastered WHERE user_id = ?').all(userId) as Array<{
        question_id: string;
      }>
    ).map((r) => r.question_id),
  );

  return rows.map((row, index) => {
    const q = rowToQuestion(row);
    return {
      index,
      id: q.id,
      legacy_id: q.legacy_id,
      course_chapter_id: q.course_chapter_id,
      course_chapter_title: q.course_chapter_title,
      section_id: q.section_id,
      question_type: q.question_type,
      question: q.question,
      options: q.options,
      answer: buildAnswerView(q),
      ppt_pdf_pages: q.ppt_pdf_pages,
      mastered: mastered.has(q.id),
    };
  });
}

export function getMemorizeState(userId: string) {
  const rows = getDb()
    .prepare('SELECT scope_key, question_id, position, updated_at FROM memorize_progress WHERE user_id = ?')
    .all(userId) as Array<{ scope_key: string; question_id: string | null; position: number; updated_at: string }>;
  const positions: Record<string, { question_id: string | null; position: number; updated_at: string }> = {};
  let last: { chapter: string; type: string } | null = null;
  for (const r of rows) {
    if (r.scope_key === LAST_SCOPE_KEY) {
      const [chapter, type] = String(r.question_id || 'all|all').split('|');
      last = { chapter, type };
    } else {
      positions[r.scope_key] = { question_id: r.question_id, position: r.position, updated_at: r.updated_at };
    }
  }
  const masteredCount = (
    getDb().prepare('SELECT COUNT(*) AS c FROM memorize_mastered WHERE user_id = ?').get(userId) as { c: number }
  ).c;
  return { last, positions, mastered_count: masteredCount };
}

export function saveMemorizeState(
  userId: string,
  chapter: MemorizeChapter,
  type: QuestionType | 'all',
  questionId: string | null,
  position: number,
) {
  const now = new Date().toISOString();
  const upsert = getDb().prepare(
    `INSERT INTO memorize_progress(user_id, scope_key, question_id, position, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, scope_key) DO UPDATE SET
       question_id = excluded.question_id, position = excluded.position, updated_at = excluded.updated_at`,
  );
  upsert.run(userId, scopeKey(chapter, type), questionId, Math.max(0, Math.floor(position || 0)), now);
  upsert.run(userId, LAST_SCOPE_KEY, scopeKey(chapter, type), 0, now);
  return { ok: true };
}

export function setMemorizeMastered(userId: string, questionId: string, mastered: boolean) {
  if (!getQuestionById(questionId)) throw Object.assign(new Error('题目不存在'), { status: 404 });
  if (mastered) {
    getDb()
      .prepare(
        `INSERT INTO memorize_mastered(user_id, question_id, marked_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id, question_id) DO NOTHING`,
      )
      .run(userId, questionId, new Date().toISOString());
  } else {
    getDb().prepare('DELETE FROM memorize_mastered WHERE user_id = ? AND question_id = ?').run(userId, questionId);
  }
  return { ok: true, mastered };
}

// ---------- 知识点 ----------

export interface KnowledgePoint {
  source: 'ppt_deepseek' | 'general_deepseek' | 'ppt_excerpt' | 'none';
  knowledge_point: string;
  key_terms: string[];
  answer_reason: string;
  formula: string;
  sources: Array<{ pdf_page: number; slide_number: string | null; description: string }>;
  supplementary: boolean;
  note: string;
}

function collectHits(q: QuestionRecord): KbHit[] {
  const hits = searchKnowledge({
    query: [q.question, q.correct_answer, q.options.map((o) => o.text).join(' ')].join(' '),
    chapterId: q.course_chapter_id,
    limit: 4,
  });
  for (const p of q.ppt_pdf_pages || []) {
    if (hits.some((h) => h.pdf_page === p)) continue;
    const row = getDb().prepare('SELECT * FROM kb_pages WHERE pdf_page = ?').get(p) as any;
    if (row) {
      hits.unshift({
        pdf_page: row.pdf_page,
        slide_number: row.slide_number,
        chapter_id: row.chapter_id,
        chapter_title: row.chapter_title,
        title: row.title,
        content: row.content,
        score: 100,
      });
    }
  }
  return hits.slice(0, 4);
}

function excerptFallback(hits: KbHit[]): KnowledgePoint {
  const top = hits[0];
  if (!top) {
    return {
      source: 'none',
      knowledge_point: '',
      key_terms: [],
      answer_reason: '',
      formula: '',
      sources: [],
      supplementary: false,
      note: '老师提供的课程 PPT 中未检索到明确依据，且 AI 暂不可用。',
    };
  }
  return {
    source: 'ppt_excerpt',
    knowledge_point: top.content.replace(/\s+/g, ' ').slice(0, 160),
    key_terms: [],
    answer_reason: '',
    formula: '',
    sources: [{ pdf_page: top.pdf_page, slide_number: top.slide_number, description: top.title || '课件相关片段' }],
    supplementary: false,
    note: 'AI 暂不可用，以下为课件检索片段原文（可能只部分相关）。',
  };
}

const KP_SYSTEM = `你是《材料科学研究方法》期末背题助手。根据题目、标准答案和老师 PPT 检索片段，提炼该题对应的知识点，帮助学生记忆。
只输出一个 JSON 对象，字段：
{"knowledge_point":"≤60字，核心知识点","key_terms":["2～4 个关键词"],"answer_reason":"≤60字，为什么标准答案是它（判断题写判断依据）","formula":"相关公式的 LaTeX（不带$），没有则空字符串","sources":[{"pdf_page":12,"description":"≤20字"}],"from_ppt":true}
规则：标准答案不可更改；sources.pdf_page 只能取自片段中标注的“PDF第X页”且确实与本题相关，不相关就给空数组并令 from_ppt=false；不要编造页码；行内公式用 $...$。`;

export async function getKnowledgePoint(questionId: string, refresh = false) {
  const q = getQuestionById(questionId);
  if (!q) throw Object.assign(new Error('题目不存在'), { status: 404 });
  if (!OBJECTIVE_TYPES.includes(q.question_type)) {
    throw Object.assign(new Error('背题模式仅支持客观题'), { status: 400 });
  }

  const db = getDb();
  if (!refresh) {
    const cached = db.prepare('SELECT content_json FROM knowledge_point_cache WHERE question_id = ?').get(questionId) as
      | { content_json: string }
      | undefined;
    if (cached) return { cached: true, ...(JSON.parse(cached.content_json) as KnowledgePoint) };
  }

  const hits = collectHits(q);
  if (!config.deepseek.apiKey) return { cached: false, ...excerptFallback(hits) };

  const answerText =
    q.question_type === 'single_choice'
      ? `${q.correct_option_key || q.correct_answer}. ${q.options.find((o) => o.key === (q.correct_option_key || q.correct_answer))?.text || ''}`
      : q.correct_answer;
  const user = `题型：${q.question_type}
题干：${q.question}
${q.options.length ? `选项：\n${q.options.map((o) => `${o.key}. ${o.text}`).join('\n')}\n` : ''}标准答案：${answerText}

【老师 PPT 检索片段】
${buildContextBlock(hits)}`;

  let raw: string;
  try {
    raw = await callDeepseek(
      [
        { role: 'system', content: KP_SYSTEM },
        { role: 'user', content: user },
      ],
      0.2,
      { json: true, maxTokens: 600 },
    );
  } catch (e: any) {
    console.warn('[knowledge]', questionId, e?.message);
    return { cached: false, ...excerptFallback(hits) };
  }

  const o = (extractJsonObject(raw) || {}) as Record<string, any>;
  const hitByPage = new Map(hits.map((h) => [h.pdf_page, h]));
  const sources: KnowledgePoint['sources'] = [];
  for (const s of Array.isArray(o.sources) ? o.sources : []) {
    const hit = hitByPage.get(Number(s?.pdf_page));
    if (hit && !sources.some((x) => x.pdf_page === hit.pdf_page)) {
      sources.push({ pdf_page: hit.pdf_page, slide_number: hit.slide_number, description: String(s?.description || hit.title || '') });
    }
  }
  const fromPpt = sources.length > 0;
  const kp: KnowledgePoint = {
    source: fromPpt ? 'ppt_deepseek' : 'general_deepseek',
    knowledge_point: String(o.knowledge_point || '').trim(),
    key_terms: Array.isArray(o.key_terms) ? o.key_terms.map(String).filter(Boolean).slice(0, 5) : [],
    answer_reason: String(o.answer_reason || '').trim(),
    formula: String(o.formula || '').replace(/^\$+|\$+$/g, '').trim(),
    sources,
    supplementary: !fromPpt,
    note: fromPpt ? '' : '老师提供的课程 PPT 中未检索到明确依据，以下为【补充知识】。',
  };
  if (!kp.knowledge_point && !kp.answer_reason) {
    return { cached: false, ...excerptFallback(hits) };
  }

  db.prepare(
    `INSERT INTO knowledge_point_cache(question_id, source, content_json, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(question_id) DO UPDATE SET source = excluded.source, content_json = excluded.content_json, created_at = excluded.created_at`,
  ).run(questionId, kp.source, JSON.stringify(kp), new Date().toISOString());
  return { cached: false, ...kp };
}

export function getKbPage(pdfPage: number) {
  const row = getDb()
    .prepare('SELECT pdf_page, slide_number, chapter_id, chapter_title, title, content FROM kb_pages WHERE pdf_page = ?')
    .get(pdfPage);
  if (!row) throw Object.assign(new Error('该页不存在或知识库未构建'), { status: 404 });
  return row;
}
