import crypto from 'node:crypto';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { getQuestionById } from './questions.js';
import { getLatestExplanation, saveAiExplanation } from './wrongBook.js';
import { buildContextBlock, formatCitations, searchKnowledge, type KbHit } from './knowledgeBase.js';
import { extractJsonObject, normalizeStructured, structuredToPlain } from './structuredAnswer.js';

const inflight = new Map<string, Promise<unknown>>();

export function getDeepseekStatus() {
  return {
    configured: Boolean(config.deepseek.apiKey),
    base_url: config.deepseek.baseUrl,
    model: config.deepseek.model,
    timeout_ms: config.deepseek.timeoutMs,
  };
}

export async function callDeepseek(
  messages: Array<{ role: string; content: string }>,
  temperature = 0.2,
  options: { json?: boolean; maxTokens?: number } = {},
) {
  if (!config.deepseek.apiKey) {
    const err = Object.assign(new Error('未配置 DEEPSEEK_API_KEY'), { status: 503, code: 'NO_API_KEY' });
    throw err;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.deepseek.timeoutMs);

  try {
    const res = await fetch(`${config.deepseek.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.deepseek.apiKey}`,
      },
      body: JSON.stringify({
        model: config.deepseek.model,
        messages,
        temperature,
        stream: false,
        ...(options.json ? { response_format: { type: 'json_object' } } : {}),
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
      }),
      signal: controller.signal,
    });

    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }

    if (!res.ok) {
      const msg =
        data?.error?.message ||
        (res.status === 402 || /balance|insufficient|欠费|余额/i.test(text)
          ? 'DeepSeek API 余额不足或账户不可用'
          : `DeepSeek API 错误 (${res.status})`);
      // 上游 401/403 不能原样透传：前端会把 401 当作站点登录失效
      const status = res.status === 401 || res.status === 403 ? 502 : res.status;
      throw Object.assign(new Error(msg), {
        status,
        upstreamStatus: res.status,
        code: 'DEEPSEEK_API_ERROR',
        detail: data,
      });
    }

    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw Object.assign(new Error('DeepSeek 返回内容为空'), { status: 502, code: 'EMPTY_RESPONSE' });
    }
    return String(content);
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      throw Object.assign(new Error('DeepSeek 请求超时'), { status: 504, code: 'TIMEOUT' });
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function withDedup<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export type AnalysisMode = 'incorrect' | 'correct' | 'review';

/** 兼容旧接口 */
export async function generateWrongExplanation(params: {
  userId: string;
  questionId: string;
  userAnswer?: string;
  force?: boolean;
  gradeResult?: AnalysisMode | 'needs_review' | string;
}) {
  const mode: AnalysisMode =
    params.gradeResult === 'correct'
      ? 'correct'
      : params.gradeResult === 'needs_review' || params.gradeResult === 'review'
        ? 'review'
        : 'incorrect';
  return generateQuestionAnalysis({
    userId: params.userId,
    questionId: params.questionId,
    userAnswer: params.userAnswer,
    force: params.force,
    mode,
    persistToWrongBook: mode === 'incorrect' || mode === 'review',
  });
}

/**
 * 生成题目辨析：答错写入错题本；答对/答错都返回给学生查看。
 */
export async function generateQuestionAnalysis(params: {
  userId: string;
  questionId: string;
  userAnswer?: string;
  force?: boolean;
  mode?: AnalysisMode;
  persistToWrongBook?: boolean;
}) {
  const mode = params.mode || 'incorrect';
  const key = `analyze:${params.userId}:${params.questionId}:${mode}:${params.userAnswer || ''}:${params.force ? '1' : '0'}`;

  return withDedup(key, async () => {
    const question = getQuestionById(params.questionId);
    if (!question) throw Object.assign(new Error('题目不存在'), { status: 404 });

    if (!params.force) {
      const cached = getLatestExplanation(params.userId, params.questionId);
      // 错题优先复用错题本中的解析；答对也可复用已有解析加快展示
      if (cached?.content) {
        if (params.persistToWrongBook) {
          const inWrong = getDb()
            .prepare('SELECT question_id, ai_explanation FROM wrong_book WHERE user_id = ? AND question_id = ?')
            .get(params.userId, params.questionId) as { ai_explanation?: string } | undefined;
          if (inWrong && !inWrong.ai_explanation) {
            getDb()
              .prepare(
                `UPDATE wrong_book SET ai_explanation = ?, ai_explanation_updated_at = ?
                 WHERE user_id = ? AND question_id = ?`,
              )
              .run(cached.content, new Date().toISOString(), params.userId, params.questionId);
          }
        }
        return {
          cached: true,
          question_id: params.questionId,
          content: cached.content,
          citations: cached.citations,
          mode,
        };
      }
    }

    const query = [
      question.question,
      question.correct_answer,
      params.userAnswer || '',
      question.course_chapter_title,
    ]
      .filter(Boolean)
      .join(' ');

    const hits = searchKnowledge({
      query,
      chapterId: question.course_chapter_id,
      limit: 5,
    });

    const preferredPages = question.ppt_pdf_pages || [];
    for (const p of preferredPages) {
      if (!hits.some((h) => h.pdf_page === p)) {
        const row = getDb().prepare('SELECT * FROM kb_pages WHERE pdf_page = ?').get(p) as any;
        if (row) {
          hits.unshift({
            pdf_page: row.pdf_page,
            slide_number: row.slide_number,
            chapter_id: row.chapter_id,
            chapter_title: row.chapter_title,
            title: row.title,
            content: row.content,
            score: 100,
          });
        }
      }
    }

    const context = buildContextBlock(hits.slice(0, 5));
    const optionsText =
      question.options?.length > 0
        ? question.options.map((o) => `${o.key}. ${o.text}`).join('\n')
        : '（无选项）';

    const system = `你是《材料科学研究方法》课程助教。优先依据老师课程 PPT 检索片段。
硬性规则：
1. 不得修改标准答案。
2. 只输出下面两个一级标题，不要开场白/结语，不要长篇大论。
3. 「简短解析」极短：错因用四个字标签说清，不要写成一段解释。
4. 「详细解析」里知识点只列关键要点并 **加粗重点词**；PPT 只给页码+一句依据。
5. PPT 无依据时写“老师提供的课程 PPT 中未检索到明确依据”；通用知识标【补充知识】。
7. 公式一律用 LaTeX：行内 $...$，独立公式 $$...$$（如 $2d\\sin\\theta = n\\lambda$）；不要用纯文本拼公式。
8. PPT 页码只能取自下方检索片段标注的“PDF第X页”，不得编造。
6. 错因标签（做错必选 1 个，答对用【核心巩固】）：
【张冠李戴】【概念混淆】【漏项少答】【多答多余】【公式算错】【审题不清】【顺序颠倒】【选项误判】【其他】`;

    const briefHint =
      mode === 'correct'
        ? '只写两行：\n【核心巩固】\n答对：**答案**。考点：**词**。'
        : mode === 'review'
          ? '只写两行：\n【其他】\n参考：**答案**。需人工核对。'
          : '只写两行，严禁长解释：\n【张冠李戴】（或上列其它标签）\n对：**正确关键点**。你：**错在哪几个词**。';

    const title = mode === 'correct' ? '生成答对后的巩固辨析。' : '生成错题辨析。';

    const user = `${title}

【题目信息】
ID: ${question.id}
章节: ${question.course_chapter_title}
题型: ${question.question_type}
题干: ${question.question}
选项:
${optionsText}
标准答案: ${question.correct_option_key || question.correct_answer}
用户答案: ${params.userAnswer || '（未提供）'}
作答结果: ${mode === 'correct' ? '正确' : mode === 'review' ? '待核对' : '错误'}
答案备注: ${question.answer_note || '无'}

【老师 PPT 检索片段】
${context}

严格按以下结构输出：

## 简短解析
${briefHint}
好例子：
【张冠李戴】
对：**弹性散射**。你：**非弹性**（对调了）。

坏例子（禁止）：写一大段“这是因为你没有理解散射机制所以……”。

## 详细解析
### 知识点讲解
（最多 3 条，每条一行，以“- ”开头；每条里只 **加粗** 1～2 个关键词/公式名。不要展开长解释。）
### PPT对应位置
（第一行：PDF第X页 或 PDF第X页/幻灯片Y。第二行起最多 2 条短要点，关键词加粗。无则一句说明即可。）`;

    let content: string;
    try {
      content = await callDeepseek(
        [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        0.2,
      );
    } catch (e: any) {
      if (e?.code === 'EMPTY_RESPONSE' || e?.status >= 500) {
        content = await callDeepseek(
          [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          0.1,
        );
      } else {
        throw e;
      }
    }

    const citations = formatCitations(hits.slice(0, 5));

    // 错题/待核对：必须写入错题本；答对：只写入解析表供展示
    const inWrongBook = !!getDb()
      .prepare('SELECT question_id FROM wrong_book WHERE user_id = ? AND question_id = ?')
      .get(params.userId, params.questionId);

    const shouldWriteWrongBook =
      inWrongBook && (params.persistToWrongBook || mode === 'incorrect' || mode === 'review');

    if (shouldWriteWrongBook) {
      getDb()
        .prepare(
          `UPDATE wrong_book SET ai_explanation = ?, ai_explanation_updated_at = ?
           WHERE user_id = ? AND question_id = ?`,
        )
        .run(content, new Date().toISOString(), params.userId, params.questionId);
    }

    getDb()
      .prepare(
        `INSERT INTO ai_explanations(user_id, question_id, user_answer, content, citations_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        params.userId,
        params.questionId,
        params.userAnswer || '',
        content,
        JSON.stringify(citations),
        new Date().toISOString(),
      );

    return {
      cached: false,
      question_id: params.questionId,
      content,
      citations,
      kb_hit_count: hits.length,
      mode,
      saved_to_wrong_book: shouldWriteWrongBook,
    };
  });
}

export const STRUCTURED_SYSTEM_PROMPT = `你是《材料科学研究方法》课程 AI 答疑助手，面向期末复习。
必须只输出一个 JSON 对象（不要 Markdown 代码块、不要任何 JSON 以外的文字），字段如下：
{
  "format": "structured_v1",
  "title": "简短标题",
  "direct_answer": "1～3 句直接结论，先回答问题本身",
  "sections": [{"heading": "小标题", "content": "Markdown 正文，可用 **加粗**、- 列表"}],
  "formulas": [{"latex": "不带 $ 的 LaTeX，如 2d\\\\sin\\\\theta = n\\\\lambda", "explanation": "符号含义"}],
  "comparison_table": {"headers": ["对比项", "A", "B"], "rows": [["产生机制", "...", "..."]]},
  "key_points": ["考试要点，每条一句"],
  "confusions": ["易混淆点，每条一句"],
  "sources": [{"pdf_page": 123, "description": "该页讲了什么"}],
  "ppt_note": "PPT 依据情况的一句话",
  "supplementary_notes": ["PPT 之外的通用补充知识，每条一句"]
}
规则：
1. 优先依据【老师 PPT 检索片段】；sources.pdf_page 只能取片段里标注的“PDF第X页”，严禁编造页码或幻灯片编号。
2. 片段没有依据时：sources 为空数组，ppt_note 写“老师提供的课程 PPT 中未检索到明确依据”，相关内容写进 supplementary_notes。
3. 问“区别/对比/异同/优缺点”时必须填写 comparison_table（≥3 行，至少覆盖产生机制/原理、信息来源或深度、分辨率或灵敏度、主要用途）；否则 comparison_table 为 null。
4. 涉及公式时必须填写 formulas；正文中的行内公式用 $...$ 包裹。
5. 不要寒暄，不要重复问题；内容精炼、层次清楚、术语准确。
6. 不需要的字段给空数组或空字符串，不要省略字段。`;

function buildMarkdownFallbackPrompt() {
  return `你是《材料科学研究方法》课程 AI 答疑助手。用规范 Markdown 回答：先给直接结论，再用 ### 小标题分点；对比类问题用 GFM 表格；公式用 $...$ 或 $$...$$；PPT 页码只能取自检索片段，无依据时说明“老师提供的课程 PPT 中未检索到明确依据”，通用知识标【补充知识】。`;
}

/** 先请求结构化 JSON，校验失败重试一次，再降级为 Markdown；返回可直接存库的 content */
export async function generateStructuredAnswer(
  baseMessages: Array<{ role: string; content: string }>,
  hits: KbHit[],
): Promise<{ content: string; format: 'structured_v1' | 'markdown' }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await callDeepseek(
        [{ role: 'system', content: STRUCTURED_SYSTEM_PROMPT }, ...baseMessages],
        attempt === 0 ? 0.3 : 0.1,
        { json: true, maxTokens: 2500 },
      );
      const normalized = normalizeStructured(extractJsonObject(raw), hits);
      if (normalized) return { content: JSON.stringify(normalized), format: 'structured_v1' };
    } catch (e: any) {
      if (e?.code === 'NO_API_KEY' || [401, 402, 403].includes(e?.upstreamStatus)) throw e;
      if (attempt === 1) break;
    }
  }
  const md = await callDeepseek([{ role: 'system', content: buildMarkdownFallbackPrompt() }, ...baseMessages], 0.3);
  return { content: md, format: 'markdown' };
}

export async function chatWithPpt(params: {
  userId: string;
  sessionId?: string;
  message: string;
  chapterId?: number | null;
  regenerate?: boolean;
}) {
  const db = getDb();
  let sessionId = params.sessionId;
  const ts = new Date().toISOString();
  let message = params.message.trim();

  if (params.regenerate) {
    if (!sessionId) throw Object.assign(new Error('缺少会话 ID'), { status: 400 });
    const exists = db.prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?').get(sessionId, params.userId);
    if (!exists) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
    const last = db
      .prepare('SELECT id, role, content FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT 1')
      .get(sessionId) as { id: number; role: string; content: string } | undefined;
    if (last?.role === 'assistant') {
      db.prepare('DELETE FROM chat_messages WHERE id = ? AND session_id = ?').run(last.id, sessionId);
    }
    const lastUser = db
      .prepare(`SELECT content FROM chat_messages WHERE session_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1`)
      .get(sessionId) as { content: string } | undefined;
    if (!lastUser) throw Object.assign(new Error('没有可重新生成的问题'), { status: 400 });
    message = lastUser.content;
  } else {
    if (!message) throw Object.assign(new Error('消息不能为空'), { status: 400 });
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      db.prepare(
        'INSERT INTO chat_sessions(id, user_id, title, created_at, updated_at) VALUES(?, ?, ?, ?, ?)',
      ).run(sessionId, params.userId, message.slice(0, 40), ts, ts);
    } else {
      const exists = db
        .prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?')
        .get(sessionId, params.userId);
      if (!exists) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
    }
    db.prepare('INSERT INTO chat_messages(session_id, role, content, citations_json, created_at) VALUES(?, ?, ?, ?, ?)').run(
      sessionId,
      'user',
      message,
      '[]',
      ts,
    );
  }

  const history = db
    .prepare(`SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT 8`)
    .all(sessionId)
    .reverse() as Array<{ role: string; content: string }>;

  const hits = searchKnowledge({ query: message, chapterId: params.chapterId, limit: 6 });
  const context = buildContextBlock(hits);
  const citations = formatCitations(hits);

  const baseMessages = [
    {
      role: 'system',
      content: `【老师 PPT 检索片段】\n${context}\n\n请结合上述片段回答用户最后一个问题。若片段不足，请明确说明。`,
    },
    ...history.map((h) => ({ role: h.role, content: structuredToPlain(h.content) })),
  ];

  const { content, format } = await generateStructuredAnswer(baseMessages, hits);
  const now = new Date().toISOString();
  db.prepare('INSERT INTO chat_messages(session_id, role, content, citations_json, created_at) VALUES(?, ?, ?, ?, ?)').run(
    sessionId,
    'assistant',
    content,
    JSON.stringify(citations),
    now,
  );
  db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(now, sessionId);

  return { session_id: sessionId, content, format, citations, kb_hit_count: hits.length };
}

export function listChatSessions(userId: string) {
  return getDb()
    .prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50')
    .all(userId);
}

export function getChatSession(userId: string, sessionId: string) {
  const session = getDb()
    .prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId);
  if (!session) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
  const messages = getDb()
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY id ASC')
    .all(sessionId);
  return { session, messages };
}

export function deleteChatSession(userId: string, sessionId: string) {
  const db = getDb();
  const exists = db
    .prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId);
  if (!exists) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
  db.prepare('DELETE FROM chat_messages WHERE session_id = ?').run(sessionId);
  db.prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?').run(sessionId, userId);
  return { ok: true };
}
