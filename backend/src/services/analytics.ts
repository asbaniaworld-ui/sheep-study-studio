import { getDb, getMeta } from '../db/index.js';
import { getWrongBookStats } from './wrongBook.js';

export function getDashboard(userId: string) {
  const db = getDb();
  const totalQuestions = (db.prepare(`SELECT COUNT(*) AS c FROM questions WHERE section_id != 'supplemental'`).get() as { c: number }).c;
  const supplemental = (db.prepare(`SELECT COUNT(*) AS c FROM questions WHERE section_id = 'supplemental'`).get() as { c: number }).c;

  const practiced = db
    .prepare(
      `SELECT COUNT(DISTINCT ar.question_id) AS c FROM answer_records ar
       JOIN practice_sessions ps ON ps.id = ar.session_id
       JOIN questions q ON q.id = ar.question_id
       WHERE ps.user_id = ? AND q.section_id != 'supplemental'`,
    )
    .get(userId) as { c: number };

  const correctDistinct = db
    .prepare(
      `SELECT COUNT(DISTINCT ar.question_id) AS c
       FROM answer_records ar
       JOIN practice_sessions ps ON ps.id = ar.session_id
       JOIN questions q ON q.id = ar.question_id
       WHERE ps.user_id = ? AND q.section_id != 'supplemental' AND ar.grade_result = 'correct'
         AND NOT EXISTS (
           SELECT 1 FROM wrong_book w
           WHERE w.user_id = ? AND w.question_id = ar.question_id AND w.mastery_status != 'mastered'
         )`,
    )
    .get(userId, userId) as { c: number };

  const stats = db
    .prepare(
      `SELECT
        SUM(CASE WHEN ar.grade_result='correct' THEN 1 ELSE 0 END) AS correct,
        SUM(CASE WHEN ar.grade_result='incorrect' THEN 1 ELSE 0 END) AS incorrect
       FROM answer_records ar
       JOIN practice_sessions ps ON ps.id = ar.session_id
       WHERE ps.user_id = ?`,
    )
    .get(userId) as { correct: number; incorrect: number };

  const duration = db
    .prepare(`SELECT SUM(duration_ms) AS ms FROM practice_sessions WHERE user_id = ?`)
    .get(userId) as { ms: number };
  const wrongStats = getWrongBookStats(userId);

  const mastered =
    (db.prepare(`SELECT COUNT(*) AS c FROM wrong_book WHERE user_id = ? AND mastery_status = 'mastered'`).get(userId) as { c: number }).c +
    (db
      .prepare(
        `SELECT COUNT(DISTINCT ar.question_id) AS c FROM answer_records ar
         JOIN practice_sessions ps ON ps.id = ar.session_id
         WHERE ps.user_id = ? AND ar.grade_result = 'correct'
           AND NOT EXISTS (SELECT 1 FROM wrong_book w WHERE w.user_id = ? AND w.question_id = ar.question_id)`,
      )
      .get(userId, userId) as { c: number }).c;

  const effective = (stats.correct || 0) + (stats.incorrect || 0);

  return {
    course_name: getMeta('course_name') || '材料科学研究方法',
    total_questions: totalQuestions,
    supplemental_questions: supplemental,
    practiced_questions: practiced.c,
    unpracticed_questions: Math.max(0, totalQuestions - practiced.c),
    accuracy: effective ? (stats.correct || 0) / effective : null,
    wrong_count: wrongStats.total,
    mastered_questions: mastered,
    total_practice_ms: duration.ms || 0,
    wrong_by_status: wrongStats.by_status,
  };
}

export function getChapterAnalytics(userId: string) {
  const db = getDb();
  const chapters = db.prepare('SELECT * FROM chapters ORDER BY id').all() as Array<{
    id: number;
    title: string;
    pdf_pages: string;
  }>;

  return chapters.map((ch) => {
    const total = (
      db.prepare('SELECT COUNT(*) AS c FROM questions WHERE course_chapter_id = ?').get(ch.id) as { c: number }
    ).c;

    const practiced = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT ar.question_id) AS c
           FROM answer_records ar
           JOIN practice_sessions ps ON ps.id = ar.session_id
           JOIN questions q ON q.id = ar.question_id
           WHERE ps.user_id = ? AND q.course_chapter_id = ?`,
        )
        .get(userId, ch.id) as { c: number }
    ).c;

    const stats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN ar.grade_result='correct' THEN 1 ELSE 0 END) AS correct,
          SUM(CASE WHEN ar.grade_result='incorrect' THEN 1 ELSE 0 END) AS incorrect,
          COUNT(*) AS attempts
         FROM answer_records ar
         JOIN practice_sessions ps ON ps.id = ar.session_id
         JOIN questions q ON q.id = ar.question_id
         WHERE ps.user_id = ? AND q.course_chapter_id = ?`,
      )
      .get(userId, ch.id) as { correct: number; incorrect: number; attempts: number };

    const wrong = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM wrong_book w
           JOIN questions q ON q.id = w.question_id
           WHERE w.user_id = ? AND q.course_chapter_id = ? AND w.mastery_status != 'mastered'`,
        )
        .get(userId, ch.id) as { c: number }
    ).c;

    const effective = (stats.correct || 0) + (stats.incorrect || 0);
    let status: '未测试' | '样本不足' | '学习中' | '较好' | '掌握良好' = '未测试';
    let accuracy: number | null = null;

    if (practiced === 0) {
      status = '未测试';
    } else if (effective < 3) {
      status = '样本不足';
      accuracy = effective ? (stats.correct || 0) / effective : null;
    } else {
      accuracy = (stats.correct || 0) / effective;
      if (accuracy >= 0.85 && wrong <= 1) status = '掌握良好';
      else if (accuracy >= 0.7) status = '较好';
      else status = '学习中';
    }

    return {
      id: ch.id,
      title: ch.title,
      pdf_pages: ch.pdf_pages,
      question_count: total,
      practiced_count: practiced,
      wrong_count: wrong,
      attempts: stats.attempts || 0,
      correct_count: stats.correct || 0,
      incorrect_count: stats.incorrect || 0,
      accuracy,
      status,
      progress: total ? practiced / total : 0,
    };
  });
}

export function getTypeAnalytics(userId: string) {
  const types = ['single_choice', 'fill_blank', 'true_false'] as const;
  const db = getDb();
  return types.map((type) => {
    const total = (
      db.prepare(`SELECT COUNT(*) AS c FROM questions WHERE question_type = ? AND section_id != 'supplemental'`).get(type) as {
        c: number;
      }
    ).c;
    const stats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN ar.grade_result='correct' THEN 1 ELSE 0 END) AS correct,
          SUM(CASE WHEN ar.grade_result='incorrect' THEN 1 ELSE 0 END) AS incorrect
         FROM answer_records ar
         JOIN practice_sessions ps ON ps.id = ar.session_id
         JOIN questions q ON q.id = ar.question_id
         WHERE ps.user_id = ? AND q.question_type = ?`,
      )
      .get(userId, type) as { correct: number; incorrect: number };
    const effective = (stats.correct || 0) + (stats.incorrect || 0);
    return {
      question_type: type,
      total,
      correct: stats.correct || 0,
      incorrect: stats.incorrect || 0,
      accuracy: effective ? (stats.correct || 0) / effective : null,
      status: effective === 0 ? '未测试' : effective < 3 ? '样本不足' : '已统计',
    };
  });
}

export function getWeakPoints(userId: string) {
  const db = getDb();
  const frequent = db
    .prepare(
      `SELECT w.question_id, w.wrong_count, w.mastery_status, w.last_wrong_at,
              q.question, q.question_type, q.course_chapter_id, q.course_chapter_title,
              q.correct_answer, substr(COALESCE(w.ai_explanation, ''), 1, 240) AS ai_snippet
       FROM wrong_book w
       JOIN questions q ON q.id = w.question_id
       WHERE w.user_id = ? AND w.mastery_status != 'mastered'
       ORDER BY w.wrong_count DESC, w.last_wrong_at DESC
       LIMIT 20`,
    )
    .all(userId);

  const weakChapters = getChapterAnalytics(userId)
    .filter((c) => c.status !== '未测试' && c.accuracy !== null && (c.accuracy as number) < 0.7)
    .sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1));

  const keywords = extractKeywords(
    frequent.map((f: any) => String(f.question || '')),
  );

  return {
    frequent_wrong: frequent,
    weak_chapters: weakChapters,
    keyword_hints: keywords,
  };
}

export function getHistoryTrend(userId: string, limit = 30) {
  return getDb()
    .prepare(
      `SELECT id, mode, chapter_id, started_at, finished_at, answered_count,
              correct_count, incorrect_count, duration_ms, status,
              question_ids_json
       FROM practice_sessions
       WHERE user_id = ? AND answered_count > 0
       ORDER BY started_at DESC
       LIMIT ?`,
    )
    .all(userId, limit)
    .map((row: any) => {
      const total = JSON.parse(row.question_ids_json || '[]').length;
      const effective = row.correct_count + row.incorrect_count;
      return {
        id: row.id,
        mode: row.mode,
        chapter_id: row.chapter_id,
        started_at: row.started_at,
        finished_at: row.finished_at,
        status: row.status,
        answered_count: row.answered_count,
        total,
        correct_count: row.correct_count,
        incorrect_count: row.incorrect_count,
        duration_ms: row.duration_ms,
        accuracy: effective ? row.correct_count / effective : null,
      };
    })
    .reverse();
}

function extractKeywords(stems: string[]): string[] {
  const stop = new Set([
    '的', '了', '和', '与', '及', '在', '是', '为', '对', '中', '有', '可', '等', '其', '或', '一个', '一种',
    '下列', '关于', '正确', '错误', '说法', '以下', '什么', '哪些', '主要', '包括', '通过', '进行',
  ]);
  const freq = new Map<string, number>();
  for (const stem of stems) {
    const parts = stem
      .replace(/[（）()\[\]【】，,。．.：:；;？?！!、\s]/g, ' ')
      .split(' ')
      .flatMap((p) => p.match(/[\u4e00-\u9fff]{2,6}|[A-Za-z]{2,}|\d+(?:\.\d+)?(?:nm|μm|Å|keV|eV)?/g) || []);
    for (const p of parts) {
      if (stop.has(p)) continue;
      freq.set(p, (freq.get(p) || 0) + 1);
    }
  }
  return [...freq.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([k, c]) => `${k}（出现${c}次）`);
}
