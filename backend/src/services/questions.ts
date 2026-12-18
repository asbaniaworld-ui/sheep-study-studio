import { getDb } from '../db/index.js';
import type { QuestionRecord, QuestionType } from '../types.js';

interface QuestionRow {
  id: string;
  legacy_id: number;
  course_chapter_id: number | null;
  course_chapter_title: string;
  section_id: string;
  question_type: QuestionType;
  question: string;
  source_question: string;
  options_json: string;
  correct_answer: string;
  correct_option_key: string | null;
  source_answer_raw: string;
  answer_status: string;
  answer_note: string;
  grading_mode: string;
  auto_grade: number;
  source_file: string;
  source_chapter: string;
  source_question_number: string;
  ppt_pdf_pages_json: string;
}

export function rowToQuestion(row: QuestionRow): QuestionRecord {
  return {
    id: row.id,
    legacy_id: row.legacy_id,
    course_chapter_id: row.course_chapter_id,
    course_chapter_title: row.course_chapter_title,
    section_id: row.section_id,
    question_type: row.question_type,
    question: row.question,
    source_question: row.source_question,
    options: JSON.parse(row.options_json || '[]'),
    correct_answer: row.correct_answer,
    correct_option_key: row.correct_option_key,
    source_answer_raw: row.source_answer_raw,
    answer_status: row.answer_status,
    answer_note: row.answer_note,
    grading_mode: row.grading_mode,
    auto_grade: !!row.auto_grade,
    source_file: row.source_file,
    source_chapter: row.source_chapter,
    source_question_number: row.source_question_number,
    ppt_pdf_pages: JSON.parse(row.ppt_pdf_pages_json || '[]'),
  };
}

export function getQuestionById(id: string): QuestionRecord | null {
  const row = getDb().prepare('SELECT * FROM questions WHERE id = ?').get(id) as QuestionRow | undefined;
  return row ? rowToQuestion(row) : null;
}

export function getQuestionsByIds(ids: string[]): QuestionRecord[] {
  if (!ids.length) return [];
  const placeholders = ids.map(() => '?').join(',');
  const rows = getDb()
    .prepare(`SELECT * FROM questions WHERE id IN (${placeholders})`)
    .all(...ids) as unknown as QuestionRow[];
  const map = new Map(rows.map((r) => [r.id, rowToQuestion(r)]));
  return ids.map((id) => map.get(id)).filter(Boolean) as QuestionRecord[];
}

export interface QuestionFilter {
  userId?: string;
  chapterIds?: number[];
  includeSupplemental?: boolean;
  onlySupplemental?: boolean;
  types?: QuestionType[];
  onlyWrong?: boolean;
  onlyUnmastered?: boolean;
  questionIds?: string[];
}

export function queryQuestionIds(filter: QuestionFilter = {}): string[] {
  const where: string[] = [];
  const params: Array<string | number | null> = [];

  if (filter.questionIds?.length) {
    where.push(`q.id IN (${filter.questionIds.map(() => '?').join(',')})`);
    params.push(...filter.questionIds);
  }

  if (filter.onlySupplemental) {
    where.push(`q.section_id = 'supplemental'`);
  } else if (filter.chapterIds?.length) {
    where.push(`q.course_chapter_id IN (${filter.chapterIds.map(() => '?').join(',')})`);
    params.push(...filter.chapterIds);
    if (filter.includeSupplemental) {
      // already restricted to chapters; ignore supplemental
    }
  } else if (!filter.includeSupplemental) {
    where.push(`q.section_id != 'supplemental'`);
  }

  if (filter.types?.length) {
    where.push(`q.question_type IN (${filter.types.map(() => '?').join(',')})`);
    params.push(...filter.types);
  }

  if (filter.onlyWrong) {
    if (!filter.userId) throw Object.assign(new Error('缺少用户上下文'), { status: 401 });
    where.push(`EXISTS (SELECT 1 FROM wrong_book w WHERE w.user_id = ? AND w.question_id = q.id)`);
    params.push(filter.userId);
  }

  if (filter.onlyUnmastered) {
    if (!filter.userId) throw Object.assign(new Error('缺少用户上下文'), { status: 401 });
    where.push(`(
      NOT EXISTS (
        SELECT 1 FROM answer_records ar
        JOIN practice_sessions ps ON ps.id = ar.session_id
        WHERE ar.question_id = q.id AND ar.grade_result = 'correct' AND ps.user_id = ?
      )
      OR EXISTS (
        SELECT 1 FROM wrong_book w
        WHERE w.user_id = ? AND w.question_id = q.id AND w.mastery_status != 'mastered'
      )
    )`);
    params.push(filter.userId, filter.userId);
  }

  const sql = `
    SELECT q.id FROM questions q
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY q.legacy_id ASC
  `;
  return (getDb().prepare(sql).all(...params) as Array<{ id: string }>).map((r) => r.id);
}

export function listChapters() {
  return getDb()
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM questions q WHERE q.course_chapter_id = c.id) AS question_count
       FROM chapters c ORDER BY c.id`,
    )
    .all();
}

export function toPublicQuestion(
  q: QuestionRecord,
  opts?: { revealAnswer?: boolean; shuffledOptions?: Array<{ key: string; text: string; original_key?: string }> },
) {
  const base = {
    id: q.id,
    course_chapter_id: q.course_chapter_id,
    course_chapter_title: q.course_chapter_title,
    section_id: q.section_id,
    question_type: q.question_type,
    question: q.question,
    options: opts?.shuffledOptions
      ? opts.shuffledOptions.map(({ key, text }) => ({ key, text }))
      : q.options,
    answer_status: q.answer_status,
    answer_note: q.answer_note,
    grading_mode: q.grading_mode,
    auto_grade: q.auto_grade,
    ppt_pdf_pages: q.ppt_pdf_pages,
  };
  if (opts?.revealAnswer) {
    return {
      ...base,
      correct_answer: q.correct_answer,
      correct_option_key: q.correct_option_key,
      source_answer_raw: q.source_answer_raw,
    };
  }
  return base;
}
