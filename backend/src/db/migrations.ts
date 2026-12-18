import type { DatabaseSync } from 'node:sqlite';

/** 当前 schema 版本：只增不减；升级不得清空 sheep/lion 学习记录 */
// v3：新增 memorize_progress / memorize_mastered / knowledge_point_cache（纯新增表，不动既有进度）
export const CURRENT_SCHEMA_VERSION = 3;

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name) as { ok: number } | undefined;
  return !!row;
}

function columnNames(db: DatabaseSync, table: string): string[] {
  if (!tableExists(db, table)) return [];
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
}

export function getSchemaVersion(db: DatabaseSync): number {
  if (!tableExists(db, 'meta')) return 0;
  const row = db.prepare(`SELECT value FROM meta WHERE key = 'schema_version'`).get() as
    | { value: string }
    | undefined;
  const n = row ? Number(row.value) : 0;
  return Number.isFinite(n) ? n : 0;
}

function setSchemaVersion(db: DatabaseSync, version: number): void {
  db.prepare(
    `INSERT INTO meta(key, value) VALUES('schema_version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(String(version));
  db.prepare(
    `INSERT INTO meta(key, value) VALUES('preserve_user_progress', '1')
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run();
}

export function needsUserIsolationMigration(db: DatabaseSync): boolean {
  const cols = columnNames(db, 'practice_sessions');
  if (!cols.length) return false;
  return !cols.includes('user_id');
}

/**
 * 将「无 user_id 的旧共享库」升级为双用户隔离，并把既有记录归属到 sheep。
 * 禁止清空：有数据也必须保留。
 */
export function migrateUserIsolationPreserve(db: DatabaseSync): void {
  console.log('[db] 迁移到双用户隔离（保留既有记录 → 归属 sheep）...');
  db.exec('PRAGMA foreign_keys = OFF');

  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);

  // practice_sessions
  if (tableExists(db, 'practice_sessions') && !columnNames(db, 'practice_sessions').includes('user_id')) {
    db.exec(`
      CREATE TABLE practice_sessions_v2 (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        chapter_id INTEGER,
        question_types_json TEXT NOT NULL DEFAULT '[]',
        config_json TEXT NOT NULL DEFAULT '{}',
        question_ids_json TEXT NOT NULL DEFAULT '[]',
        current_index INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'in_progress',
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0,
        incorrect_count INTEGER NOT NULL DEFAULT 0,
        review_count INTEGER NOT NULL DEFAULT 0,
        answered_count INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO practice_sessions_v2 (
        id, user_id, mode, chapter_id, question_types_json, config_json, question_ids_json,
        current_index, status, started_at, updated_at, finished_at, duration_ms,
        correct_count, incorrect_count, review_count, answered_count
      )
      SELECT
        id, 'sheep', mode, chapter_id, question_types_json, config_json, question_ids_json,
        current_index, status, started_at, updated_at, finished_at, duration_ms,
        correct_count, incorrect_count, review_count, answered_count
      FROM practice_sessions;
      DROP TABLE practice_sessions;
      ALTER TABLE practice_sessions_v2 RENAME TO practice_sessions;
    `);
  }

  // wrong_book: 旧主键仅 question_id → (user_id, question_id)
  if (tableExists(db, 'wrong_book') && !columnNames(db, 'wrong_book').includes('user_id')) {
    db.exec(`
      CREATE TABLE wrong_book_v2 (
        user_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        wrong_count INTEGER NOT NULL DEFAULT 1,
        correct_streak INTEGER NOT NULL DEFAULT 0,
        mastery_status TEXT NOT NULL DEFAULT 'pending_review',
        first_wrong_at TEXT NOT NULL,
        last_wrong_at TEXT NOT NULL,
        last_practiced_at TEXT,
        last_user_answer TEXT,
        history_json TEXT NOT NULL DEFAULT '[]',
        ai_explanation TEXT,
        ai_explanation_updated_at TEXT,
        PRIMARY KEY (user_id, question_id)
      );
      INSERT INTO wrong_book_v2 (
        user_id, question_id, wrong_count, correct_streak, mastery_status,
        first_wrong_at, last_wrong_at, last_practiced_at, last_user_answer,
        history_json, ai_explanation, ai_explanation_updated_at
      )
      SELECT
        'sheep', question_id, wrong_count, correct_streak, mastery_status,
        first_wrong_at, last_wrong_at, last_practiced_at, last_user_answer,
        history_json, ai_explanation, ai_explanation_updated_at
      FROM wrong_book;
      DROP TABLE wrong_book;
      ALTER TABLE wrong_book_v2 RENAME TO wrong_book;
    `);
  }

  // chat_sessions
  if (tableExists(db, 'chat_sessions') && !columnNames(db, 'chat_sessions').includes('user_id')) {
    db.exec(`
      CREATE TABLE chat_sessions_v2 (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO chat_sessions_v2 (id, user_id, title, created_at, updated_at)
      SELECT id, 'sheep', title, created_at, updated_at FROM chat_sessions;
      DROP TABLE chat_sessions;
      ALTER TABLE chat_sessions_v2 RENAME TO chat_sessions;
    `);
  }

  // ai_explanations
  if (tableExists(db, 'ai_explanations') && !columnNames(db, 'ai_explanations').includes('user_id')) {
    db.exec(`ALTER TABLE ai_explanations ADD COLUMN user_id TEXT`);
    db.exec(`UPDATE ai_explanations SET user_id = 'sheep' WHERE user_id IS NULL`);
  }

  db.exec('PRAGMA foreign_keys = ON');
  console.log('[db] 用户隔离迁移完成：历史记录已保留在 sheep 账号下');
}

export function assertNoAccidentalWipe(db: DatabaseSync): void {
  // 启动时若已有 sheep 数据，打日志便于确认卷持久化正常
  if (!tableExists(db, 'practice_sessions') || !columnNames(db, 'practice_sessions').includes('user_id')) {
    return;
  }
  const sheep = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM practice_sessions WHERE user_id = 'sheep') AS sessions,
        (SELECT COUNT(*) FROM wrong_book WHERE user_id = 'sheep') AS wrong,
        (SELECT COUNT(*) FROM answer_records ar
          JOIN practice_sessions ps ON ps.id = ar.session_id WHERE ps.user_id = 'sheep') AS answers`,
    )
    .get() as { sessions: number; wrong: number; answers: number };
  console.log(
    `[db] sheep 进度保留检查: sessions=${sheep.sessions}, wrong=${sheep.wrong}, answers=${sheep.answers}`,
  );
}

export function runSchemaMigrations(db: DatabaseSync): void {
  let version = getSchemaVersion(db);

  // 已完成隔离的库：只抬版本号，绝不 DROP 进度表
  if (!needsUserIsolationMigration(db)) {
    if (version < CURRENT_SCHEMA_VERSION) {
      setSchemaVersion(db, CURRENT_SCHEMA_VERSION);
      console.log(`[db] schema_version → ${CURRENT_SCHEMA_VERSION}（保留全部用户学习记录）`);
    }
    return;
  }

  // 仅当仍是「无 user_id 旧库」时迁移，且保留数据到 sheep
  migrateUserIsolationPreserve(db);
  setSchemaVersion(db, CURRENT_SCHEMA_VERSION);
}

export function clearAllUserProgress(db: DatabaseSync): void {
  if (process.env.ALLOW_CLEAR_PROGRESS !== '1') {
    throw Object.assign(
      new Error('已拒绝清空学习记录。若确需清空，请显式设置环境变量 ALLOW_CLEAR_PROGRESS=1'),
      { status: 403, code: 'PROGRESS_CLEAR_DENIED' },
    );
  }
  db.prepare('DELETE FROM chat_messages').run();
  db.prepare('DELETE FROM chat_sessions').run();
  db.prepare('DELETE FROM answer_records').run();
  db.prepare('DELETE FROM wrong_book').run();
  db.prepare('DELETE FROM ai_explanations').run();
  db.prepare('DELETE FROM practice_sessions').run();
  db.prepare('DELETE FROM memorize_progress').run();
  db.prepare('DELETE FROM memorize_mastered').run();
  console.warn('[db] ALLOW_CLEAR_PROGRESS=1：已清空全部用户学习记录');
}
