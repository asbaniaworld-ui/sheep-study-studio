import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config, ensureDataDirs, PROJECT_ROOT } from './config.js';
import { getDb, getMeta } from './db/index.js';
import { attachUser, requireAuth } from './middleware/auth.js';
import { warnMissingAccountPasswords } from './auth/accounts.js';
import { apiRouter } from './routes/index.js';
import { loadQuestionBank, validateQuestionBank } from './services/validateQuestions.js';
import { buildKnowledgeBase, getKbStatus } from './services/knowledgeBase.js';

ensureDataDirs();
const db = getDb();

async function bootstrap() {
  const questionCount = (db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c;
  if (questionCount === 0) {
    console.log('[bootstrap] 数据库无题目，开始自动导入...');
    const { importQuestionBank } = await import('./services/importBank.js');
    // 仅在题库为空时导入；绝不因启动/升级清空 sheep/lion 学习记录
    const result = importQuestionBank({ clearProgress: false });
    console.log(`[bootstrap] 已导入 ${result.questionCount} 道题`);
  } else {
    console.log(`[bootstrap] 已有题目 ${questionCount} 道`);
  }

  // 校验源文件可读
  if (!fs.existsSync(config.questionsJsonPath)) {
    console.warn('[bootstrap] 题库 JSON 不存在:', config.questionsJsonPath);
  } else {
    const bank = loadQuestionBank(config.questionsJsonPath);
    const report = validateQuestionBank(bank);
    console.log(`[bootstrap] 题库校验: ${report.ok ? '通过' : '失败'} (total=${report.summary.total})`);
  }

  if (!fs.existsSync(config.pptPdfPath)) {
    console.warn('[bootstrap] PPT PDF 不存在，AI 检索将不可用:', config.pptPdfPath);
  }

  const kb = getKbStatus();
  if (kb.built) {
    console.log(`[bootstrap] 知识库已就绪: ${kb.page_count} 页`);
  } else if (kb.pdf_exists) {
    console.log('[bootstrap] 知识库未建立，将在后台构建（不影响刷题）...');
    buildKnowledgeBase(false)
      .then((result) => console.log(`[bootstrap] 知识库完成: ${result.pages} 页, ${result.chunks} chunks`))
      .catch((e: any) => console.warn('[bootstrap] 知识库构建失败（不影响刷题）:', e?.message || e));
  } else {
    console.warn('[bootstrap] PPT PDF 不存在，跳过知识库构建');
  }

  const app = express();
  app.use(
    cors({
      origin: true,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', attachUser, requireAuth, apiRouter);

  // 生产环境可托管前端构建产物
  const frontendDist = path.join(PROJECT_ROOT, 'frontend', 'dist');
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = err.status || 500;
    console.error('[api error]', err?.message || err);
    res.status(status).json({
      error: err.message || '服务器错误',
      code: err.code,
      available: err.available,
    });
  });

  app.listen(config.port, config.host, () => {
    console.log(`Sheep Study Studio API 运行于 http://${config.host}:${config.port}`);
    console.log(`课程: ${getMeta('course_name') || '未导入'}`);
    console.log(`DeepSeek: ${config.deepseek.apiKey ? '已配置' : '未配置'}`);
    warnMissingAccountPasswords();
  });
}

bootstrap().catch((err) => {
  console.error('启动失败', err);
  process.exit(1);
});
