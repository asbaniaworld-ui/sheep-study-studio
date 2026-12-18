import { getDb } from '../db/index.js';
import type { MasteryStatus } from '../types.js';

const MASTERY_STREAK = 2;

export function upsertWrongBook(params: {
  userId: string;
  questionId: string;
  userAnswer: string;
  sessionId: string;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM wrong_book WHERE user_id = ? AND question_id = ?')
    .get(params.userId, params.questionId) as
    | {
        history_json: string;
        wrong_count: number;
      }
    | undefined;

  const entry = {
    at: now,
    user_answer: params.userAnswer,
    session_id: params.sessionId,
    result: 'incorrect',
  };

  if (!existing) {
    db.prepare(
      `INSERT INTO wrong_book(
        user_id, question_id, wrong_count, correct_streak, mastery_status,
        first_wrong_at, last_wrong_at, last_practiced_at, last_user_answer, history_json
      ) VALUES (?, ?, 1, 0, 'pending_review', ?, ?, ?, ?, ?)`,
    ).run(params.userId, params.questionId, now, now, now, params.userAnswer, JSON.stringify([entry]));
    return;
  }

  const history = JSON.parse(existing.history_json || '[]') as unknown[];
  history.push(entry);
  db.prepare(
    `UPDATE wrong_book SET
      wrong_count = wrong_count + 1,
      correct_streak = 0,
      mastery_status = 'pending_review',
      last_wrong_at = ?,
      last_practiced_at = ?,
      last_user_answer = ?,
      history_json = ?
     WHERE user_id = ? AND question_id = ?`,
  ).run(now, now, params.userAnswer, JSON.stringify(history), params.userId, params.questionId);
}

export function recordWrongBookCorrect(
  userId: string,
  questionId: string,
  userAnswer: string,
  sessionId: string,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM wrong_book WHERE user_id = ? AND question_id = ?')
    .get(userId, questionId) as
    | {
        history_json: string;
        correct_streak: number;
        mastery_status: MasteryStatus;
      }
    | undefined;
  if (!existing) return;

  const history = JSON.parse(existing.history_json || '[]') as unknown[];
  history.push({ at: now, user_answer: userAnswer, session_id: sessionId, result: 'correct' });
  const streak = (existing.correct_streak || 0) + 1;
  let mastery: MasteryStatus = 'reviewing';
  if (streak >= MASTERY_STREAK) mastery = 'mastered';

  db.prepare(
    `UPDATE wrong_book SET
      correct_streak = ?,
      mastery_status = ?,
      last_practiced_at = ?,
      last_user_answer = ?,
      history_json = ?
     WHERE user_id = ? AND question_id = ?`,
  ).run(streak, mastery, now, userAnswer, JSON.stringify(history), userId, questionId);
}

export function saveAiExplanation(
  userId: string,
  questionId: string,
  content: string,
  options?: { userAnswer?: string; citations?: unknown[]; onlyIfInWrongBook?: boolean },
): void {
  const now = new Date().toISOString();
  const db = getDb();
  const inWrongBook = db
    .prepare('SELECT question_id FROM wrong_book WHERE user_id = ? AND question_id = ?')
    .get(userId, questionId);

  if (inWrongBook || !options?.onlyIfInWrongBook) {
    if (inWrongBook) {
      db.prepare(
        `UPDATE wrong_book SET ai_explanation = ?, ai_explanation_updated_at = ?
         WHERE user_id = ? AND question_id = ?`,
      ).run(content, now, userId, questionId);
    }
  }

  db.prepare(
    `INSERT INTO ai_explanations(user_id, question_id, user_answer, content, citations_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    userId,
    questionId,
    options?.userAnswer || '',
    content,
    JSON.stringify(options?.citations || []),
    now,
  );
}

export function getLatestExplanation(
  userId: string,
  questionId: string,
): {
  content: string;
  citations: unknown[];
  source: 'wrong_book' | 'ai_explanations';
} | null {
  const db = getDb();
  const wrong = db
    .prepare('SELECT ai_explanation FROM wrong_book WHERE user_id = ? AND question_id = ?')
    .get(userId, questionId) as { ai_explanation?: string } | undefined;
  if (wrong?.ai_explanation) {
    return { content: wrong.ai_explanation, citations: [], source: 'wrong_book' };
  }
  const latest = db
    .prepare(
      `SELECT content, citations_json FROM ai_explanations
       WHERE user_id = ? AND question_id = ? ORDER BY id DESC LIMIT 1`,
    )
    .get(userId, questionId) as { content: string; citations_json: string } | undefined;
  if (latest?.content) {
    return {
      content: latest.content,
      citations: JSON.parse(latest.citations_json || '[]'),
      source: 'ai_explanations',
    };
  }
  return null;
}

export function listWrongBook(
  userId: string,
  filters: {
    chapterId?: number;
    questionType?: string;
    masteryStatus?: string;
    minWrongCount?: number;
    sort?: 'recent' | 'count';
  },
) {
  const where: string[] = ['w.user_id = ?'];
  const params: Array<string | number | null> = [userId];

  if (filters.chapterId != null) {
    where.push('q.course_chapter_id = ?');
    params.push(filters.chapterId);
  }
  if (filters.questionType) {
    where.push('q.question_type = ?');
    params.push(filters.questionType);
  }
  if (filters.masteryStatus) {
    where.push('w.mastery_status = ?');
    params.push(filters.masteryStatus);
  }
  if (filters.minWrongCount) {
    where.push('w.wrong_count >= ?');
    params.push(filters.minWrongCount);
  }

  const order =
    filters.sort === 'count' ? 'w.wrong_count DESC, w.last_wrong_at DESC' : 'w.last_wrong_at DESC';

  return getDb()
    .prepare(
      `SELECT w.*, q.question, q.question_type, q.course_chapter_id, q.course_chapter_title,
              q.correct_answer, q.correct_option_key, q.answer_status, q.auto_grade, q.options_json
       FROM wrong_book w
       JOIN questions q ON q.id = w.question_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${order}`,
    )
    .all(...params);
}

export function getWrongBookStats(userId: string) {
  const rows = getDb()
    .prepare(
      `SELECT mastery_status, COUNT(*) AS c FROM wrong_book WHERE user_id = ? GROUP BY mastery_status`,
    )
    .all(userId) as Array<{ mastery_status: string; c: number }>;
  const total = getDb()
    .prepare('SELECT COUNT(*) AS c FROM wrong_book WHERE user_id = ?')
    .get(userId) as { c: number };
  return {
    total: total.c,
    by_status: Object.fromEntries(rows.map((r) => [r.mastery_status, r.c])),
  };
}
