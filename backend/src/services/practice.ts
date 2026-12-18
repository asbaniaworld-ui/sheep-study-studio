import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import { gradeAnswer, shuffleOptions } from './grading.js';
import { getQuestionById, getQuestionsByIds, queryQuestionIds, toPublicQuestion, type QuestionFilter } from './questions.js';
import { recordWrongBookCorrect, upsertWrongBook } from './wrongBook.js';
import type { PracticeMode, QuestionType } from '../types.js';

function nowIso() {
  return new Date().toISOString();
}

function shuffleIds(ids: string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createChapterSession(input: {
  userId: string;
  chapterId: number | 'supplemental';
  types?: QuestionType[];
  shuffleOptions?: boolean;
}) {
  const filter: QuestionFilter =
    input.chapterId === 'supplemental'
      ? { userId: input.userId, onlySupplemental: true, types: input.types }
      : { userId: input.userId, chapterIds: [input.chapterId], types: input.types };

  const ids = queryQuestionIds(filter);
  if (!ids.length) {
    throw Object.assign(new Error('该筛选条件下没有题目'), { status: 400 });
  }

  return createSession({
    userId: input.userId,
    mode: 'chapter',
    chapterId: input.chapterId === 'supplemental' ? null : input.chapterId,
    questionIds: ids,
    config: {
      chapter_id: input.chapterId,
      types: input.types || [],
      shuffle_options: input.shuffleOptions !== false,
    },
    types: input.types || [],
  });
}

/** 按第1～13章顺序 + 附录，一气呵成刷完全部客观题 */
export function createFullCourseSession(input: {
  userId: string;
  types?: QuestionType[];
  shuffleOptions?: boolean;
  resume?: boolean;
}) {
  if (input.resume !== false) {
    const existing = getDb()
      .prepare(
        `SELECT id FROM practice_sessions
         WHERE user_id = ? AND mode = 'chapter' AND status = 'in_progress'
           AND json_extract(config_json, '$.full_course') = 1
         ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(input.userId) as { id: string } | undefined;
    if (existing) return getSessionDetail(existing.id, input.userId);
  }

  const ids: string[] = [];
  for (let chapterId = 1; chapterId <= 13; chapterId++) {
    ids.push(...queryQuestionIds({ userId: input.userId, chapterIds: [chapterId], types: input.types }));
  }
  ids.push(...queryQuestionIds({ userId: input.userId, onlySupplemental: true, types: input.types }));

  if (!ids.length) {
    throw Object.assign(new Error('题库中没有可练习题目'), { status: 400 });
  }

  return createSession({
    userId: input.userId,
    mode: 'chapter',
    chapterId: null,
    questionIds: ids,
    config: {
      full_course: true,
      chapter_id: 'full_course',
      types: input.types || [],
      shuffle_options: input.shuffleOptions !== false,
      include_supplemental: true,
    },
    types: input.types || [],
  });
}

export function createRandomSession(input: {
  userId: string;
  count?: number | 'all';
  chapterIds?: number[];
  includeSupplemental?: boolean;
  onlySupplemental?: boolean;
  onlyWrong?: boolean;
  onlyUnmastered?: boolean;
  questionIds?: string[];
  types?: QuestionType[];
  shuffleOptions?: boolean;
}) {
  const pool = queryQuestionIds({
    userId: input.userId,
    chapterIds: input.chapterIds,
    includeSupplemental: input.includeSupplemental,
    onlySupplemental: input.onlySupplemental,
    onlyWrong: input.onlyWrong,
    onlyUnmastered: input.onlyUnmastered,
    questionIds: input.questionIds,
    types: input.types,
  });

  if (!pool.length) {
    throw Object.assign(new Error('符合条件的题目数量为 0'), { status: 400, available: 0 });
  }

  const shuffled = shuffleIds(pool);
  let selected = shuffled;
  if (input.count !== 'all' && input.count != null) {
    if (input.count > shuffled.length) {
      throw Object.assign(
        new Error(`可抽取题目不足：请求 ${input.count}，实际仅有 ${shuffled.length}`),
        { status: 400, available: shuffled.length },
      );
    }
    selected = shuffled.slice(0, input.count);
  }

  return createSession({
    userId: input.userId,
    mode: input.onlyWrong ? 'wrongbook' : 'random',
    chapterId: null,
    questionIds: selected,
    config: {
      requested_count: input.count ?? 'all',
      available: pool.length,
      chapter_ids: input.chapterIds || [],
      include_supplemental: !!input.includeSupplemental,
      only_supplemental: !!input.onlySupplemental,
      only_wrong: !!input.onlyWrong,
      only_unmastered: !!input.onlyUnmastered,
      types: input.types || [],
      shuffle_options: input.shuffleOptions !== false,
    },
    types: input.types || [],
  });
}

function createSession(params: {
  userId: string;
  mode: PracticeMode;
  chapterId: number | null;
  questionIds: string[];
  config: Record<string, unknown>;
  types: QuestionType[];
}) {
  const id = crypto.randomUUID();
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO practice_sessions(
        id, user_id, mode, chapter_id, question_types_json, config_json, question_ids_json,
        current_index, status, started_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'in_progress', ?, ?)`,
    )
    .run(
      id,
      params.userId,
      params.mode,
      params.chapterId,
      JSON.stringify(params.types),
      JSON.stringify(params.config),
      JSON.stringify(params.questionIds),
      ts,
      ts,
    );

  return getSessionDetail(id, params.userId);
}

export function getSessionRow(sessionId: string, userId?: string) {
  const row = userId
    ? (getDb()
        .prepare('SELECT * FROM practice_sessions WHERE id = ? AND user_id = ?')
        .get(sessionId, userId) as Record<string, unknown> | undefined)
    : (getDb().prepare('SELECT * FROM practice_sessions WHERE id = ?').get(sessionId) as
        | Record<string, unknown>
        | undefined);
  if (!row) throw Object.assign(new Error('练习会话不存在'), { status: 404 });
  return row;
}

export function getSessionDetail(sessionId: string, userId?: string) {
  const row = getSessionRow(sessionId, userId);
  const questionIds = JSON.parse(String(row.question_ids_json || '[]')) as string[];
  const answers = getDb()
    .prepare('SELECT * FROM answer_records WHERE session_id = ? ORDER BY id ASC')
    .all(sessionId) as Array<Record<string, unknown>>;
  const answerMap = new Map(answers.map((a) => [String(a.question_id), a]));

  const currentIndex = Number(row.current_index || 0);
  const currentId = questionIds[currentIndex];
  const currentQuestion = currentId ? prepareQuestionForSession(sessionId, currentId, row) : null;

  // 轻量题纲：用于圆点按「当前章节」切片显示
  const outlineRows =
    questionIds.length === 0
      ? []
      : (getDb()
          .prepare(
            `SELECT id, course_chapter_id, course_chapter_title, section_id
             FROM questions WHERE id IN (${questionIds.map(() => '?').join(',')})`,
          )
          .all(...questionIds) as Array<{
          id: string;
          course_chapter_id: number | null;
          course_chapter_title: string;
          section_id: string;
        }>);
  const outlineMap = new Map(outlineRows.map((r) => [r.id, r]));
  const question_outline = questionIds.map((id, index) => {
    const meta = outlineMap.get(id);
    const chapterKey =
      !meta || meta.section_id === 'supplemental' || meta.course_chapter_id == null
        ? 'supplemental'
        : String(meta.course_chapter_id);
    return {
      id,
      index,
      chapter_key: chapterKey,
      course_chapter_id: meta?.course_chapter_id ?? null,
      course_chapter_title: meta?.course_chapter_title || (chapterKey === 'supplemental' ? '附录：补充题' : ''),
    };
  });

  return {
    id: row.id,
    mode: row.mode,
    chapter_id: row.chapter_id,
    status: row.status,
    started_at: row.started_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
    duration_ms: row.duration_ms,
    current_index: currentIndex,
    total: questionIds.length,
    remaining: Math.max(0, questionIds.length - Number(row.answered_count || 0)),
    answered_count: row.answered_count,
    correct_count: row.correct_count,
    incorrect_count: row.incorrect_count,
    review_count: row.review_count,
    config: JSON.parse(String(row.config_json || '{}')),
    question_ids: questionIds,
    question_outline,
    answers: answers.map((a) => ({
      question_id: a.question_id,
      user_answer: a.user_answer,
      grade_result: a.grade_result,
      is_correct: a.is_correct,
      answered_at: a.answered_at,
    })),
    current_question: currentQuestion,
    answered_map: Object.fromEntries(
      [...answerMap.entries()].map(([qid, a]) => [
        qid,
        {
          grade_result: a.grade_result,
          is_correct: a.is_correct,
          user_answer: a.user_answer,
        },
      ]),
    ),
  };
}

function prepareQuestionForSession(sessionId: string, questionId: string, sessionRow: Record<string, unknown>) {
  const q = getQuestionById(questionId);
  if (!q) return null;

  const existing = getDb()
    .prepare('SELECT * FROM answer_records WHERE session_id = ? AND question_id = ?')
    .get(sessionId, questionId) as Record<string, unknown> | undefined;

  const config = JSON.parse(String(sessionRow.config_json || '{}')) as {
    shuffle_options?: boolean;
    option_orders?: Record<string, { options: Array<{ key: string; text: string; original_key: string }>; key_map: Record<string, string> }>;
  };
  let shuffled:
    | { options: Array<{ key: string; text: string; original_key: string }>; key_map: Record<string, string> }
    | undefined;

  if (q.question_type === 'single_choice' && config.shuffle_options !== false) {
    if (existing?.option_order_json) {
      const saved = JSON.parse(String(existing.option_order_json));
      shuffled = { options: saved.options, key_map: saved.key_map };
    } else if (config.option_orders?.[questionId]) {
      shuffled = config.option_orders[questionId];
    } else {
      shuffled = shuffleOptions(q.options);
      config.option_orders = config.option_orders || {};
      config.option_orders[questionId] = shuffled;
      getDb()
        .prepare('UPDATE practice_sessions SET config_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(config), nowIso(), sessionId);
    }
  }

  return {
    ...toPublicQuestion(q, {
      shuffledOptions: shuffled?.options,
      revealAnswer: false,
    }),
    option_key_map: undefined, // never expose to client for cheating; stored server-side
    _option_state: shuffled
      ? { options: shuffled.options, key_map: shuffled.key_map }
      : null,
    already_answered: !!existing,
    previous_answer: existing
      ? {
          user_answer: existing.user_answer,
          grade_result: existing.grade_result,
          is_correct: existing.is_correct,
          standard_answer: existing.mapped_answer,
        }
      : null,
  };
}

export function navigateSession(sessionId: string, index: number, userId: string) {
  const row = getSessionRow(sessionId, userId);
  const questionIds = JSON.parse(String(row.question_ids_json || '[]')) as string[];
  if (index < 0 || index >= questionIds.length) {
    throw Object.assign(new Error('题目索引越界'), { status: 400 });
  }
  getDb()
    .prepare('UPDATE practice_sessions SET current_index = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(index, nowIso(), sessionId, userId);
  return getSessionDetail(sessionId, userId);
}

export function submitAnswer(input: {
  userId: string;
  sessionId: string;
  questionId: string;
  userAnswer: string | string[] | boolean;
  timeSpentMs?: number;
}) {
  const row = getSessionRow(input.sessionId, input.userId);
  if (row.status === 'finished') {
    throw Object.assign(new Error('练习已结束'), { status: 400 });
  }

  const questionIds = JSON.parse(String(row.question_ids_json || '[]')) as string[];
  if (!questionIds.includes(input.questionId)) {
    throw Object.assign(new Error('题目不属于当前练习'), { status: 400 });
  }

  const question = getQuestionById(input.questionId);
  if (!question) throw Object.assign(new Error('题目不存在'), { status: 404 });

  const existing = getDb()
    .prepare('SELECT id FROM answer_records WHERE session_id = ? AND question_id = ?')
    .get(input.sessionId, input.questionId);
  if (existing) {
    throw Object.assign(new Error('本题已作答，不可重复提交'), { status: 400 });
  }

  const config = JSON.parse(String(row.config_json || '{}')) as { shuffle_options?: boolean };
  let optionState: { options: unknown; key_map: Record<string, string> } | null = null;
  if (question.question_type === 'single_choice' && config.shuffle_options !== false) {
    const prepared = prepareQuestionForSession(input.sessionId, input.questionId, row);
    optionState = prepared?._option_state || null;
  }

  const graded = gradeAnswer({
    question,
    userAnswer: input.userAnswer,
    optionKeyMap: optionState?.key_map,
  });

  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO answer_records(
        session_id, question_id, user_answer, mapped_answer, is_correct,
        grade_result, option_order_json, time_spent_ms, answered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.sessionId,
      input.questionId,
      graded.normalized_user_answer,
      graded.standard_answer,
      graded.is_correct === null ? null : graded.is_correct ? 1 : 0,
      graded.result,
      optionState ? JSON.stringify(optionState) : null,
      input.timeSpentMs || 0,
      ts,
    );

  if (graded.result === 'incorrect') {
    upsertWrongBook({
      userId: input.userId,
      questionId: input.questionId,
      userAnswer: graded.normalized_user_answer,
      sessionId: input.sessionId,
    });
  } else if (graded.result === 'correct') {
    recordWrongBookCorrect(
      input.userId,
      input.questionId,
      graded.normalized_user_answer,
      input.sessionId,
    );
  }

  // update session counters
  const answered = getDb()
    .prepare(
      `SELECT
        COUNT(*) AS answered_count,
        SUM(CASE WHEN grade_result='correct' THEN 1 ELSE 0 END) AS correct_count,
        SUM(CASE WHEN grade_result='incorrect' THEN 1 ELSE 0 END) AS incorrect_count,
        SUM(CASE WHEN grade_result='needs_review' THEN 1 ELSE 0 END) AS review_count
       FROM answer_records WHERE session_id = ?`,
    )
    .get(input.sessionId) as {
    answered_count: number;
    correct_count: number;
    incorrect_count: number;
    review_count: number;
  };

  const currentIndex = questionIds.indexOf(input.questionId);
  getDb()
    .prepare(
      `UPDATE practice_sessions SET
        answered_count = ?, correct_count = ?, incorrect_count = ?, review_count = ?,
        current_index = ?, updated_at = ?,
        duration_ms = duration_ms + ?
       WHERE id = ?`,
    )
    .run(
      answered.answered_count,
      answered.correct_count,
      answered.incorrect_count,
      answered.review_count,
      currentIndex,
      ts,
      input.timeSpentMs || 0,
      input.sessionId,
    );

  return {
    grade: graded,
    question: toPublicQuestion(question, {
      revealAnswer: true,
      shuffledOptions: optionState?.options as Array<{ key: string; text: string }> | undefined,
    }),
    should_trigger_ai: graded.result === 'incorrect',
    session: getSessionDetail(input.sessionId, input.userId),
  };
}

export function finishSession(sessionId: string, userId: string) {
  getSessionRow(sessionId, userId);
  const ts = nowIso();
  getDb()
    .prepare(
      `UPDATE practice_sessions SET status = 'finished', finished_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    )
    .run(ts, ts, sessionId, userId);
  return getSessionReport(sessionId, userId);
}

export function getSessionReport(sessionId: string, userId: string) {
  const detail = getSessionDetail(sessionId, userId);
  const answers = getDb()
    .prepare(
      `SELECT ar.*, q.question_type, q.course_chapter_id, q.course_chapter_title, q.question
       FROM answer_records ar
       JOIN questions q ON q.id = ar.question_id
       WHERE ar.session_id = ?`,
    )
    .all(sessionId) as Array<Record<string, unknown>>;

  const byType: Record<string, { total: number; correct: number; incorrect: number; review: number }> = {};
  const byChapter: Record<string, { chapter_id: number | null; title: string; total: number; correct: number; incorrect: number; review: number }> = {};

  for (const a of answers) {
    const type = String(a.question_type);
    byType[type] ||= { total: 0, correct: 0, incorrect: 0, review: 0 };
    byType[type].total++;
    if (a.grade_result === 'correct') byType[type].correct++;
    if (a.grade_result === 'incorrect') byType[type].incorrect++;
    if (a.grade_result === 'needs_review') byType[type].review++;

    const cid = a.course_chapter_id == null ? 'supplemental' : String(a.course_chapter_id);
    byChapter[cid] ||= {
      chapter_id: a.course_chapter_id as number | null,
      title: String(a.course_chapter_title),
      total: 0,
      correct: 0,
      incorrect: 0,
      review: 0,
    };
    byChapter[cid].total++;
    if (a.grade_result === 'correct') byChapter[cid].correct++;
    if (a.grade_result === 'incorrect') byChapter[cid].incorrect++;
    if (a.grade_result === 'needs_review') byChapter[cid].review++;
  }

  const wrong = answers.filter((a) => a.grade_result === 'incorrect');
  const effective = answers.filter((a) => a.grade_result === 'correct' || a.grade_result === 'incorrect');
  const accuracy = effective.length ? effective.filter((a) => a.grade_result === 'correct').length / effective.length : null;

  const weakChapters = Object.values(byChapter)
    .filter((c) => c.total >= 2)
    .map((c) => ({
      ...c,
      accuracy: c.correct + c.incorrect > 0 ? c.correct / (c.correct + c.incorrect) : null,
    }))
    .sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1))
    .slice(0, 5);

  return {
    session: detail,
    summary: {
      total: detail.total,
      answered: detail.answered_count,
      correct: detail.correct_count,
      incorrect: detail.incorrect_count,
      needs_review: detail.review_count,
      accuracy,
      duration_ms: detail.duration_ms,
    },
    by_type: Object.fromEntries(
      Object.entries(byType).map(([k, v]) => [
        k,
        {
          ...v,
          accuracy: v.correct + v.incorrect > 0 ? v.correct / (v.correct + v.incorrect) : null,
        },
      ]),
    ),
    by_chapter: Object.values(byChapter).map((c) => ({
      ...c,
      accuracy: c.correct + c.incorrect > 0 ? c.correct / (c.correct + c.incorrect) : null,
    })),
    wrong_questions: wrong.map((w) => ({
      question_id: w.question_id,
      question: w.question,
      question_type: w.question_type,
      course_chapter_id: w.course_chapter_id,
      course_chapter_title: w.course_chapter_title,
      user_answer: w.user_answer,
      standard_answer: w.mapped_answer,
    })),
    weak_chapters: weakChapters,
  };
}

export function listRecentSessions(userId: string, limit = 10) {
  return getDb()
    .prepare(
      `SELECT id, mode, chapter_id, status, started_at, finished_at, answered_count,
              correct_count, incorrect_count, duration_ms, question_ids_json
       FROM practice_sessions
       WHERE user_id = ?
       ORDER BY started_at DESC
       LIMIT ?`,
    )
    .all(userId, limit)
    .map((row: any) => ({
      ...row,
      total: JSON.parse(row.question_ids_json || '[]').length,
      question_ids_json: undefined,
      accuracy:
        row.correct_count + row.incorrect_count > 0
          ? row.correct_count / (row.correct_count + row.incorrect_count)
          : null,
    }));
}

export function resumeLatestChapterSession(userId: string, chapterId: number | 'supplemental') {
  const row = getDb()
    .prepare(
      `SELECT id FROM practice_sessions
       WHERE user_id = ? AND mode = 'chapter' AND status = 'in_progress'
         AND (
           (? = 'supplemental' AND json_extract(config_json, '$.chapter_id') = 'supplemental')
           OR (chapter_id = ?)
         )
       ORDER BY updated_at DESC LIMIT 1`,
    )
    .get(userId, String(chapterId), chapterId === 'supplemental' ? null : chapterId) as
    | { id: string }
    | undefined;
  return row ? getSessionDetail(row.id, userId) : null;
}
