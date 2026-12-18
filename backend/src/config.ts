import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// backend/src -> project root
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });

function resolvePath(value: string | undefined, fallback: string): string {
  const raw = value && value.trim() ? value.trim() : fallback;
  return path.isAbsolute(raw) ? raw : path.resolve(PROJECT_ROOT, raw);
}

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  port: Number(process.env.PORT || 8787),
  // 生产默认对外监听，方便云端 / 手机访问；本地开发仍默认本机
  host: process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1'),
  questionsJsonPath: resolvePath(process.env.QUESTIONS_JSON_PATH, './data/questions.json'),
  pptPdfPath: resolvePath(process.env.PPT_PDF_PATH, './data/材料科学研究方法合集.pdf'),
  databasePath: resolvePath(process.env.DATABASE_PATH, './backend/data/sheep_study.db'),
  kbIndexDir: resolvePath(process.env.KB_INDEX_DIR, './backend/data/kb'),
  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY || '',
    baseUrl: (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''),
    model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
    timeoutMs: Number(process.env.DEEPSEEK_TIMEOUT_MS || 60000),
  },
};

export function ensureDataDirs(): void {
  fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
  fs.mkdirSync(config.kbIndexDir, { recursive: true });
}
