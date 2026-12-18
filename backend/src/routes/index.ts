import { Router } from 'express';
import { config } from '../config.js';
import { getDb, getMeta } from '../db/index.js';
import { getUserId } from '../middleware/auth.js';
import { authRouter } from './auth.js';
import {
  getChapterAnalytics,
  getDashboard,
  getHistoryTrend,
  getTypeAnalytics,
  getWeakPoints,
} from '../services/analytics.js';
import {
  chatWithPpt,
  deleteChatSession,
  generateWrongExplanation,
  getChatSession,
  getDeepseekStatus,
  listChatSessions,
} from '../services/deepseek.js';
import { buildKnowledgeBase, getKbStatus, searchKnowledge } from '../services/knowledgeBase.js';
import {
  createChapterSession,
  createFullCourseSession,
  createRandomSession,
  finishSession,
  getSessionDetail,
  getSessionReport,
  listRecentSessions,
  navigateSession,
  resumeLatestChapterSession,
  submitAnswer,
} from '../services/practice.js';
import { getQuestionById, listChapters, queryQuestionIds, toPublicQuestion } from '../services/questions.js';
import { getWrongBookStats, listWrongBook } from '../services/wrongBook.js';
import { exportUserRecords } from '../services/exportRecords.js';
import {
  getKbPage,
  getKnowledgePoint,
  getMemorizeState,
  listMemorizeQuestions,
  parseMemorizeChapter,
  parseMemorizeType,
  saveMemorizeState,
  scopeKey,
  setMemorizeMastered,
} from '../services/memorize.js';
import type { QuestionType } from '../types.js';

export const apiRouter = Router();

apiRouter.use('/auth', authRouter);

function asyncHandler(fn: (req: any, res: any, next: any) => Promise<any>) {
  return (req: any, res: any, next: any) => {
    fn(req, res, next).catch(next);
  };
}

apiRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const qCount = (getDb().prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c;
    res.json({
      ok: true,
      course: getMeta('course_name'),
      question_count: qCount,
      deepseek: getDeepseekStatus(),
      kb: getKbStatus(),
    });
  }),
);

apiRouter.get(
  '/meta',
  asyncHandler(async (_req, res) => {
    res.json({
      course_name: getMeta('course_name'),
      question_count: getMeta('question_count'),
      imported_at: getMeta('imported_at'),
      supplemental_title: getMeta('supplemental_title'),
      chapters: listChapters(),
      type_labels: {
        single_choice: '选择题',
        fill_blank: '填空题',
        true_false: '判断题',
      },
    });
  }),
);

apiRouter.get(
  '/chapters',
  asyncHandler(async (req, res) => {
    const analytics = getChapterAnalytics(getUserId(req));
    const supplementalCount = (
      getDb().prepare(`SELECT COUNT(*) AS c FROM questions WHERE section_id = 'supplemental'`).get() as { c: number }
    ).c;
    res.json({
      chapters: analytics,
      supplemental: {
        id: 'supplemental',
        title: getMeta('supplemental_title') || '补充题',
        question_count: supplementalCount,
      },
    });
  }),
);

apiRouter.get(
  '/questions',
  asyncHandler(async (req, res) => {
    const chapterId = req.query.chapter_id ? Number(req.query.chapter_id) : undefined;
    const types = parseTypes(req.query.types);
    const ids = queryQuestionIds({
      chapterIds: chapterId ? [chapterId] : undefined,
      onlySupplemental: req.query.supplemental === '1',
      includeSupplemental: req.query.include_supplemental === '1',
      types,
    });
    res.json({ count: ids.length, ids });
  }),
);

apiRouter.get(
  '/questions/:id',
  asyncHandler(async (req, res) => {
    const q = getQuestionById(req.params.id);
    if (!q) return res.status(404).json({ error: '题目不存在' });
    const reveal = req.query.reveal === '1';
    res.json(toPublicQuestion(q, { revealAnswer: reveal }));
  }),
);

apiRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    res.json({
      ...getDashboard(userId),
      chapters: getChapterAnalytics(userId),
      recent_sessions: listRecentSessions(userId, 8),
    });
  }),
);

apiRouter.post(
  '/practice/chapter',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    const { chapter_id, types, resume, shuffle_options, full_course } = req.body || {};
    if (full_course) {
      const session = createFullCourseSession({
        userId,
        types: parseTypes(types),
        shuffleOptions: shuffle_options,
        resume: resume !== false,
      });
      sanitizeSession(session);
      return res.json(session);
    }
    if (resume && chapter_id != null) {
      const existing = resumeLatestChapterSession(userId, chapter_id);
      if (existing) {
        sanitizeSession(existing);
        return res.json(existing);
      }
    }
    const session = createChapterSession({
      userId,
      chapterId: chapter_id,
      types: parseTypes(types),
      shuffleOptions: shuffle_options,
    });
    sanitizeSession(session);
    res.json(session);
  }),
);

apiRouter.post(
  '/practice/random',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const session = createRandomSession({
      userId: getUserId(req),
      count: body.count === 'all' ? 'all' : Number(body.count || 20),
      chapterIds: Array.isArray(body.chapter_ids) ? body.chapter_ids.map(Number) : undefined,
      includeSupplemental: !!body.include_supplemental,
      onlySupplemental: !!body.only_supplemental,
      onlyWrong: !!body.only_wrong,
      onlyUnmastered: !!body.only_unmastered,
      questionIds: Array.isArray(body.question_ids) ? body.question_ids.map(String) : undefined,
      types: parseTypes(body.types),
      shuffleOptions: body.shuffle_options,
    });
    sanitizeSession(session);
    res.json(session);
  }),
);

apiRouter.get(
  '/practice/sessions/recent',
  asyncHandler(async (req, res) => {
    res.json({ sessions: listRecentSessions(getUserId(req), Number(req.query.limit || 10)) });
  }),
);

apiRouter.get(
  '/practice/sessions/:id',
  asyncHandler(async (req, res) => {
    const session = getSessionDetail(req.params.id, getUserId(req));
    sanitizeSession(session);
    res.json(session);
  }),
);

apiRouter.post(
  '/practice/sessions/:id/navigate',
  asyncHandler(async (req, res) => {
    const session = navigateSession(req.params.id, Number(req.body?.index), getUserId(req));
    sanitizeSession(session);
    res.json(session);
  }),
);

apiRouter.post(
  '/practice/sessions/:id/answer',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    const result = submitAnswer({
      userId,
      sessionId: req.params.id,
      questionId: req.body?.question_id,
      userAnswer: req.body?.user_answer,
      timeSpentMs: req.body?.time_spent_ms,
    });
    sanitizeSession(result.session);
    if (result.session.current_question) {
      delete (result.session.current_question as any)._option_state;
    }

    // 无论对错都生成辨析；答错会写入错题本
    let ai: any = null;
    let ai_error: string | null = null;
    if (config.deepseek.apiKey) {
      try {
        const mode =
          result.grade.result === 'correct'
            ? 'correct'
            : result.grade.result === 'needs_review'
              ? 'review'
              : 'incorrect';
        ai = await generateWrongExplanation({
          userId,
          questionId: req.body.question_id,
          userAnswer: result.grade.normalized_user_answer,
          force: result.grade.result === 'incorrect', // 新错题强制生成并入库
          gradeResult: mode,
        });
      } catch (err: any) {
        ai_error = err?.message || 'AI 解析暂时不可用';
        console.warn('[AI explain]', ai_error);
      }
    } else {
      ai_error = '未配置 DeepSeek API Key';
    }

    res.json({
      ...result,
      ai_triggered: true,
      ai_explanation: ai?.content || null,
      ai_citations: ai?.citations || [],
      ai_cached: !!ai?.cached,
      ai_error,
    });
  }),
);

apiRouter.post(
  '/practice/sessions/:id/finish',
  asyncHandler(async (req, res) => {
    res.json(finishSession(req.params.id, getUserId(req)));
  }),
);

apiRouter.get(
  '/practice/sessions/:id/report',
  asyncHandler(async (req, res) => {
    res.json(getSessionReport(req.params.id, getUserId(req)));
  }),
);

apiRouter.get(
  '/wrong-book',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    const items = listWrongBook(userId, {
      chapterId: req.query.chapter_id ? Number(req.query.chapter_id) : undefined,
      questionType: req.query.question_type ? String(req.query.question_type) : undefined,
      masteryStatus: req.query.mastery_status ? String(req.query.mastery_status) : undefined,
      minWrongCount: req.query.min_wrong_count ? Number(req.query.min_wrong_count) : undefined,
      sort: req.query.sort === 'count' ? 'count' : 'recent',
    }).map((row: any) => ({
      ...row,
      options: JSON.parse(row.options_json || '[]'),
      history: JSON.parse(row.history_json || '[]'),
      options_json: undefined,
      history_json: undefined,
      has_ai: !!row.ai_explanation,
    }));
    res.json({ stats: getWrongBookStats(userId), items });
  }),
);

/** 为错题本中尚无辨析的题目自动生成（进入错题集后应可直接查看） */
apiRouter.post(
  '/wrong-book/ensure-ai',
  asyncHandler(async (req, res) => {
    if (!config.deepseek.apiKey) {
      return res.status(503).json({ error: '未配置 DeepSeek API Key', filled: 0, failed: 0 });
    }
    const userId = getUserId(req);
    const limit = Math.min(Number(req.body?.limit || 5), 10);
    const missing = getDb()
      .prepare(
        `SELECT w.question_id, w.last_user_answer
         FROM wrong_book w
         WHERE w.user_id = ? AND (w.ai_explanation IS NULL OR trim(w.ai_explanation) = '')
         ORDER BY w.last_wrong_at DESC
         LIMIT ?`,
      )
      .all(userId, limit) as Array<{ question_id: string; last_user_answer: string }>;

    const results: Array<{ question_id: string; ok: boolean; error?: string }> = [];
    for (const row of missing) {
      try {
        await generateWrongExplanation({
          userId,
          questionId: row.question_id,
          userAnswer: row.last_user_answer || '',
          force: true,
          gradeResult: 'incorrect',
        });
        results.push({ question_id: row.question_id, ok: true });
      } catch (e: any) {
        results.push({ question_id: row.question_id, ok: false, error: e?.message || '失败' });
      }
    }

    const remaining = (
      getDb()
        .prepare(
          `SELECT COUNT(*) AS c FROM wrong_book
           WHERE user_id = ? AND (ai_explanation IS NULL OR trim(ai_explanation) = '')`,
        )
        .get(userId) as { c: number }
    ).c;

    res.json({
      processed: results.length,
      filled: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      remaining,
      results,
    });
  }),
);

apiRouter.post(
  '/ai/explain',
  asyncHandler(async (req, res) => {
    try {
      const result = await generateWrongExplanation({
        userId: getUserId(req),
        questionId: req.body?.question_id,
        userAnswer: req.body?.user_answer,
        force: !!req.body?.force,
        gradeResult: req.body?.grade_result || 'incorrect',
      });
      res.json(result);
    } catch (e: any) {
      if (e?.code === 'NO_API_KEY' || e?.code === 'DEEPSEEK_API_ERROR' || e?.code === 'TIMEOUT') {
        return res.status(e.status || 503).json({
          error: 'AI 解析暂时不可用',
          message: e.message,
          code: e.code,
        });
      }
      throw e;
    }
  }),
);

apiRouter.get(
  '/ai/explanation/:questionId',
  asyncHandler(async (req, res) => {
    const { getLatestExplanation } = await import('../services/wrongBook.js');
    const cached = getLatestExplanation(getUserId(req), req.params.questionId);
    if (!cached) return res.status(404).json({ error: '暂无解析' });
    res.json(cached);
  }),
);

apiRouter.get(
  '/ai/status',
  asyncHandler(async (_req, res) => {
    res.json({ deepseek: getDeepseekStatus(), kb: getKbStatus() });
  }),
);

apiRouter.post(
  '/ai/chat',
  asyncHandler(async (req, res) => {
    try {
      const result = await chatWithPpt({
        userId: getUserId(req),
        sessionId: req.body?.session_id,
        message: req.body?.message,
        chapterId: req.body?.chapter_id ?? null,
      });
      res.json(result);
    } catch (e: any) {
      if (e?.code === 'NO_API_KEY' || e?.code === 'DEEPSEEK_API_ERROR' || e?.code === 'TIMEOUT') {
        return res.status(e.status || 503).json({
          error: 'AI 答疑暂时不可用',
          message: e.message,
          code: e.code,
        });
      }
      throw e;
    }
  }),
);

apiRouter.get(
  '/ai/chat/sessions',
  asyncHandler(async (req, res) => {
    res.json({ sessions: listChatSessions(getUserId(req)) });
  }),
);

apiRouter.get(
  '/ai/chat/sessions/:id',
  asyncHandler(async (req, res) => {
    res.json(getChatSession(getUserId(req), req.params.id));
  }),
);

apiRouter.delete(
  '/ai/chat/sessions/:id',
  asyncHandler(async (req, res) => {
    res.json(deleteChatSession(getUserId(req), req.params.id));
  }),
);

apiRouter.post(
  '/ai/chat/sessions/:id/regenerate',
  asyncHandler(async (req, res) => {
    try {
      res.json(
        await chatWithPpt({
          userId: getUserId(req),
          sessionId: req.params.id,
          message: '',
          chapterId: req.body?.chapter_id ?? null,
          regenerate: true,
        }),
      );
    } catch (e: any) {
      if (e?.code === 'NO_API_KEY' || e?.code === 'DEEPSEEK_API_ERROR' || e?.code === 'TIMEOUT') {
        return res.status(e.status || 503).json({ error: 'AI 答疑暂时不可用', message: e.message, code: e.code });
      }
      throw e;
    }
  }),
);

apiRouter.get(
  '/export/my-records',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    const data = exportUserRecords(userId);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${userId}-study-records-${day}.json"`);
    res.send(JSON.stringify(data, null, 2));
  }),
);

// ---------- 背题模式（不判分、不写做题/错题记录） ----------

apiRouter.get(
  '/memorize/questions',
  asyncHandler(async (req, res) => {
    const chapter = parseMemorizeChapter(req.query.chapter);
    const type = parseMemorizeType(req.query.type);
    const items = listMemorizeQuestions(getUserId(req), chapter, type);
    res.json({ chapter, type, scope_key: scopeKey(chapter, type), total: items.length, items });
  }),
);

apiRouter.get(
  '/memorize/state',
  asyncHandler(async (req, res) => {
    res.json(getMemorizeState(getUserId(req)));
  }),
);

apiRouter.put(
  '/memorize/state',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    res.json(
      saveMemorizeState(
        getUserId(req),
        parseMemorizeChapter(body.chapter),
        parseMemorizeType(body.type),
        body.question_id ? String(body.question_id) : null,
        Number(body.position || 0),
      ),
    );
  }),
);

apiRouter.post(
  '/memorize/mastered',
  asyncHandler(async (req, res) => {
    res.json(setMemorizeMastered(getUserId(req), String(req.body?.question_id || ''), !!req.body?.mastered));
  }),
);

apiRouter.get(
  '/memorize/knowledge/:id',
  asyncHandler(async (req, res) => {
    res.json(await getKnowledgePoint(req.params.id, req.query.refresh === '1'));
  }),
);

apiRouter.get(
  '/kb/page/:page',
  asyncHandler(async (req, res) => {
    res.json(getKbPage(Number(req.params.page)));
  }),
);

apiRouter.get(
  '/kb/status',
  asyncHandler(async (_req, res) => {
    res.json(getKbStatus());
  }),
);

apiRouter.post(
  '/kb/build',
  asyncHandler(async (req, res) => {
    const result = await buildKnowledgeBase(!!req.body?.force);
    res.json({ ok: true, ...result, status: getKbStatus() });
  }),
);

apiRouter.get(
  '/kb/search',
  asyncHandler(async (req, res) => {
    const hits = searchKnowledge({
      query: String(req.query.q || ''),
      chapterId: req.query.chapter_id ? Number(req.query.chapter_id) : null,
      limit: req.query.limit ? Number(req.query.limit) : 6,
    });
    res.json({ hits });
  }),
);

apiRouter.get(
  '/analytics',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    res.json({
      dashboard: getDashboard(userId),
      chapters: getChapterAnalytics(userId),
      types: getTypeAnalytics(userId),
      weak_points: getWeakPoints(userId),
      history: getHistoryTrend(userId, 40),
    });
  }),
);

function parseTypes(input: unknown): QuestionType[] | undefined {
  if (!input) return undefined;
  const arr = Array.isArray(input) ? input : String(input).split(',');
  const types = arr.map((t) => String(t).trim()).filter(Boolean) as QuestionType[];
  return types.length ? types : undefined;
}

function sanitizeSession(session: any) {
  if (session?.current_question) {
    delete session.current_question._option_state;
    delete session.current_question.option_key_map;
  }
  return session;
}
