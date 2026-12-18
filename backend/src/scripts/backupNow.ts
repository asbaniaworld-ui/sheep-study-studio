/**
 * 立即生成一份数据库快照并打印路径与 sheep/lion 计数。
 * 云端：fly ssh console -C "node --experimental-sqlite dist/scripts/backupNow.js"
 */
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { backupDatabase } from '../db/backup.js';

if (!fs.existsSync(config.databasePath)) {
  console.error(`数据库不存在: ${config.databasePath}`);
  process.exit(1);
}

const db = new DatabaseSync(config.databasePath);
const target = backupDatabase(db, 'manual');
db.close();

const copy = new DatabaseSync(target, { readOnly: true });
const counts = copy
  .prepare(
    `SELECT u.user_id,
       (SELECT COUNT(*) FROM practice_sessions p WHERE p.user_id = u.user_id) AS sessions,
       (SELECT COUNT(*) FROM answer_records a JOIN practice_sessions p ON p.id = a.session_id WHERE p.user_id = u.user_id) AS answers,
       (SELECT COUNT(*) FROM wrong_book w WHERE w.user_id = u.user_id) AS wrong,
       (SELECT COUNT(*) FROM chat_sessions c WHERE c.user_id = u.user_id) AS chats
     FROM (SELECT 'sheep' AS user_id UNION ALL SELECT 'lion') u`,
  )
  .all();
copy.close();

console.log(`BACKUP_PATH=${target}`);
console.log(`BACKUP_COUNTS=${JSON.stringify(counts)}`);
