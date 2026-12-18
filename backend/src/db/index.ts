import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, ensureDataDirs } from '../config.js';
import { backupOnStartup, scheduleDailyBackup } from './backup.js';
import {
  assertNoAccidentalWipe,
  CURRENT_SCHEMA_VERSION,
  getSchemaVersion,
  runSchemaMigrations,
} from './migrations.js';
import { SCHEMA_SQL } from './schema.js';

export type Db = DatabaseSync;

let db: DatabaseSync | null = null;

function ensureAuthTable(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);
}

function ensureUserIndexes(database: DatabaseSync): void {
  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_practice_user ON practice_sessions(user_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wrong_user ON wrong_book(user_id, last_wrong_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_expl_user ON ai_explanations(user_id, question_id);
    CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_sessions(user_id, updated_at DESC);
  `);
}

export function getDb(): DatabaseSync {
  if (db) return db;
  ensureDataDirs();
  fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
  db = new DatabaseSync(config.databasePath);
  // 任何结构变更之前先留一份完整快照
  backupOnStartup(db, { pendingMigration: getSchemaVersion(db) < CURRENT_SCHEMA_VERSION });
  scheduleDailyBackup(db);
  // CREATE IF NOT EXISTS：不会改已有表结构，也不会清数据
  db.exec(SCHEMA_SQL);
  runSchemaMigrations(db);
  ensureAuthTable(db);
  ensureUserIndexes(db);
  assertNoAccidentalWipe(db);
  console.log(`[db] 数据库文件: ${config.databasePath}`);
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

export function runTransaction<T>(fn: () => T): T {
  const database = getDb();
  database.exec('BEGIN');
  try {
    const result = fn();
    database.exec('COMMIT');
    return result;
  } catch (e) {
    database.exec('ROLLBACK');
    throw e;
  }
}

export function setMeta(key: string, value: string): void {
  getDb()
    .prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}

export function getMeta(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}
