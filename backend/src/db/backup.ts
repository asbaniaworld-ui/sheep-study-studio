import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

// 新快照写完后才删旧的，所以任何时刻至少有一份完整备份
const KEEP_BACKUPS = 1;
const DAILY_INTERVAL_MS = 20 * 60 * 60 * 1000;

export function backupDir(): string {
  return path.join(path.dirname(config.databasePath), 'backups');
}

function stamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
}

export function listBackups(): Array<{ file: string; path: string; size: number; mtimeMs: number }> {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      return { file: f, path: p, size: st.size, mtimeMs: st.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/** 一致性快照（VACUUM INTO，WAL 模式下可在服务运行中执行）；只保留最新 KEEP_BACKUPS 份 */
export function backupDatabase(db: DatabaseSync, reason: string): string {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `sheep_study-${stamp()}-${reason.replace(/[^a-z0-9-]/gi, '')}.db`);
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  for (const old of listBackups().slice(KEEP_BACKUPS)) {
    fs.rmSync(old.path, { force: true });
  }
  console.log(`[backup] 已备份数据库 → ${target}`);
  return target;
}

function hasProgressData(db: DatabaseSync): boolean {
  try {
    const row = db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM practice_sessions) + (SELECT COUNT(*) FROM wrong_book)
              + (SELECT COUNT(*) FROM chat_sessions) AS c`,
      )
      .get() as { c: number };
    return row.c > 0;
  } catch {
    return false;
  }
}

/** 启动时调用：结构升级前必备份；否则距上次备份超过 20 小时才备份（避免频繁重启刷出大量备份） */
export function backupOnStartup(db: DatabaseSync, opts: { pendingMigration: boolean }): void {
  try {
    if (!hasProgressData(db)) return;
    if (opts.pendingMigration) {
      backupDatabase(db, 'pre-migrate');
      return;
    }
    const latest = listBackups()[0];
    if (!latest || Date.now() - latest.mtimeMs > DAILY_INTERVAL_MS) backupDatabase(db, 'daily');
  } catch (e: any) {
    console.error('[backup] 启动备份失败（不影响服务）:', e?.message);
  }
}

export function scheduleDailyBackup(db: DatabaseSync): void {
  const timer = setInterval(() => {
    try {
      const latest = listBackups()[0];
      if (hasProgressData(db) && (!latest || Date.now() - latest.mtimeMs > DAILY_INTERVAL_MS)) {
        backupDatabase(db, 'daily');
      }
    } catch (e: any) {
      console.error('[backup] 定时备份失败:', e?.message);
    }
  }, 60 * 60 * 1000);
  timer.unref();
}
