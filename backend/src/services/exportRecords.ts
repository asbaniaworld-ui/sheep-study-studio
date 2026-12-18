import { getDb } from '../db/index.js';

/** 导出某个账号的全部学习记录（只读），用于个人备份 */
export function exportUserRecords(userId: string) {
  const db = getDb();
  const all = (sql: string) => db.prepare(sql).all(userId);
  return {
    format: 'sheep-study-studio-export',
    version: 1,
    user_id: userId,
    exported_at: new Date().toISOString(),
    practice_sessions: all('SELECT * FROM practice_sessions WHERE user_id = ? ORDER BY started_at'),
    answer_records: all(
      `SELECT ar.* FROM answer_records ar
       JOIN practice_sessions ps ON ps.id = ar.session_id
       WHERE ps.user_id = ? ORDER BY ar.id`,
    ),
    wrong_book: all('SELECT * FROM wrong_book WHERE user_id = ? ORDER BY last_wrong_at'),
    ai_explanations: all('SELECT * FROM ai_explanations WHERE user_id = ? ORDER BY id'),
    chat_sessions: all('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY created_at'),
    chat_messages: all(
      `SELECT m.* FROM chat_messages m
       JOIN chat_sessions s ON s.id = m.session_id
       WHERE s.user_id = ? ORDER BY m.id`,
    ),
    memorize_progress: all('SELECT * FROM memorize_progress WHERE user_id = ?'),
    memorize_mastered: all('SELECT * FROM memorize_mastered WHERE user_id = ?'),
  };
}
