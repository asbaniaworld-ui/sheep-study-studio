import fs from 'node:fs';
import type { QuestionBankFile, QuestionRecord } from '../types.js';

export interface ValidationIssue {
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  question_id?: string;
}

export interface ValidationReport {
  ok: boolean;
  summary: {
    total: number;
    expected_total: number;
    type_counts: Record<string, number>;
    expected_type_counts: Record<string, number>;
    unique_ids: number;
    chapter_counts: Record<string, number>;
    supplemental_count: number;
    auto_grade_false: string[];
    special_notes: Array<{ question_id: string; status: string; detail: string }>;
  };
  issues: ValidationIssue[];
}

const EXPECTED_TYPES = {
  single_choice: 76,
  fill_blank: 64,
  true_false: 94,
};

export function loadQuestionBank(filePath: string): QuestionBankFile {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as QuestionBankFile;
}

export function validateQuestionBank(bank: QuestionBankFile): ValidationReport {
  const issues: ValidationIssue[] = [];
  const questions = bank.questions || [];
  const typeCounts: Record<string, number> = {};
  const chapterCounts: Record<string, number> = {};
  const idSet = new Set<string>();
  const stemMap = new Map<string, string[]>();
  const autoGradeFalse: string[] = [];

  if (questions.length !== 234) {
    issues.push({
      level: 'error',
      code: 'TOTAL_COUNT',
      message: `总题数应为 234，实际为 ${questions.length}`,
    });
  }

  for (const q of questions) {
    validateOne(q, issues, typeCounts, chapterCounts, idSet, stemMap, autoGradeFalse);
  }

  for (const [type, expected] of Object.entries(EXPECTED_TYPES)) {
    const actual = typeCounts[type] || 0;
    if (actual !== expected) {
      issues.push({
        level: 'error',
        code: 'TYPE_COUNT',
        message: `${type} 应为 ${expected}，实际为 ${actual}`,
      });
    }
  }

  if (idSet.size !== questions.length) {
    issues.push({
      level: 'error',
      code: 'DUPLICATE_ID',
      message: `存在重复 ID：唯一 ${idSet.size} / 总数 ${questions.length}`,
    });
  }

  for (const [stem, ids] of stemMap.entries()) {
    if (ids.length > 1) {
      issues.push({
        level: 'warning',
        code: 'DUPLICATE_STEM',
        message: `疑似重复题干：${ids.join(', ')}`,
        question_id: ids[0],
      });
    }
  }

  for (let i = 1; i <= 13; i++) {
    const declared = bank.chapter_counts?.[String(i)]?.total ?? null;
    const actual = chapterCounts[String(i)] || 0;
    if (declared !== null && declared !== actual) {
      issues.push({
        level: 'warning',
        code: 'CHAPTER_META_MISMATCH',
        message: `第${i}章 meta.total=${declared}，实际题目 ${actual}`,
      });
    }
  }

  const special = (bank.answer_review_notes || []).map((n) => ({
    question_id: n.question_id,
    status: n.status,
    detail: n.detail,
  }));

  const errorCount = issues.filter((i) => i.level === 'error').length;

  return {
    ok: errorCount === 0,
    summary: {
      total: questions.length,
      expected_total: 234,
      type_counts: typeCounts,
      expected_type_counts: EXPECTED_TYPES,
      unique_ids: idSet.size,
      chapter_counts: chapterCounts,
      supplemental_count: chapterCounts.supplemental || 0,
      auto_grade_false: autoGradeFalse,
      special_notes: special,
    },
    issues,
  };
}

function validateOne(
  q: QuestionRecord,
  issues: ValidationIssue[],
  typeCounts: Record<string, number>,
  chapterCounts: Record<string, number>,
  idSet: Set<string>,
  stemMap: Map<string, string[]>,
  autoGradeFalse: string[],
): void {
  if (!q.id) {
    issues.push({ level: 'error', code: 'MISSING_ID', message: '题目缺少 id' });
    return;
  }
  if (idSet.has(q.id)) {
    issues.push({ level: 'error', code: 'DUPLICATE_ID', message: `重复 ID ${q.id}`, question_id: q.id });
  }
  idSet.add(q.id);

  typeCounts[q.question_type] = (typeCounts[q.question_type] || 0) + 1;

  const chapterKey =
    q.section_id === 'supplemental' || q.course_chapter_id === null
      ? 'supplemental'
      : String(q.course_chapter_id);
  chapterCounts[chapterKey] = (chapterCounts[chapterKey] || 0) + 1;

  if (q.section_id !== 'supplemental') {
    if (q.course_chapter_id === null || q.course_chapter_id < 1 || q.course_chapter_id > 13) {
      issues.push({
        level: 'error',
        code: 'INVALID_CHAPTER',
        message: `章节 ID 非法: ${q.course_chapter_id}`,
        question_id: q.id,
      });
    }
  }

  if (!q.question?.trim()) {
    issues.push({ level: 'error', code: 'EMPTY_STEM', message: '题干为空', question_id: q.id });
  }

  if (!q.correct_answer && q.correct_answer !== '0') {
    issues.push({ level: 'error', code: 'MISSING_ANSWER', message: '缺少标准答案', question_id: q.id });
  }

  if (!q.answer_status) {
    issues.push({ level: 'error', code: 'MISSING_ANSWER_STATUS', message: '缺少答案状态', question_id: q.id });
  }

  if (q.question_type === 'single_choice') {
    if (!Array.isArray(q.options) || q.options.length < 2) {
      issues.push({ level: 'error', code: 'INCOMPLETE_OPTIONS', message: '选择题选项不完整', question_id: q.id });
    } else {
      const keys = q.options.map((o) => o.key);
      if (new Set(keys).size !== keys.length) {
        issues.push({ level: 'error', code: 'DUP_OPTION_KEY', message: '选项 key 重复', question_id: q.id });
      }
      if (!q.correct_option_key || !keys.includes(q.correct_option_key)) {
        issues.push({
          level: 'error',
          code: 'INVALID_OPTION_ANSWER',
          message: `正确答案 key 无效: ${q.correct_option_key}`,
          question_id: q.id,
        });
      }
    }
  }

  if (!q.auto_grade) {
    autoGradeFalse.push(q.id);
    if (q.grading_mode !== 'manual_review') {
      issues.push({
        level: 'warning',
        code: 'AUTO_GRADE_MODE',
        message: `auto_grade=false 但 grading_mode=${q.grading_mode}`,
        question_id: q.id,
      });
    }
  }

  const normalizedStem = q.question.replace(/\s+/g, '');
  const list = stemMap.get(normalizedStem) || [];
  list.push(q.id);
  stemMap.set(normalizedStem, list);

  if (['source_answer_incomplete', 'supplemented_missing_source_answer'].includes(q.answer_status)) {
    issues.push({
      level: 'info',
      code: 'SPECIAL_ANSWER',
      message: `${q.answer_status}: ${q.answer_note}`,
      question_id: q.id,
    });
  }
}
