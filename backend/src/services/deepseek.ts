import crypto from 'node:crypto';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { getQuestionById } from './questions.js';
import { getLatestExplanation, saveAiExplanation } from './wrongBook.js';
import { buildContextBlock, formatCitations, searchKnowledge } from './knowledgeBase.js';

const inflight = new Map<string, Promise<unknown>>();

export function getDeepseekStatus() {
  return {
    configured: Boolean(config.deepseek.apiKey),
    base_url: config.deepseek.baseUrl,
    model: config.deepseek.model,
    timeout_ms: config.deepseek.timeoutMs,
  };
}

async function callDeepseek(messages: Array<{ role: string; content: string }>, temperature = 0.2) {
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
      throw Object.assign(new Error(msg), { status: res.status, code: 'DEEPSEEK_API_ERROR', detail: data });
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
  questionId: string;
  userAnswer?: string;
  force?: boolean;
  mode?: AnalysisMode;
  persistToWrongBook?: boolean;
}) {
  const mode = params.mode || 'incorrect';
  const key = `analyze:${params.questionId}:${mode}:${params.userAnswer || ''}:${params.force ? '1' : '0'}`;

  return withDedup(key, async () => {
    const question = getQuestionById(params.questionId);
    if (!question) throw Object.assign(new Error('题目不存在'), { status: 404 });

    if (!params.force) {
      const cached = getLatestExplanation(params.questionId);
      // 错题优先复用错题本中的解析；答对也可复用已有解析加快展示
      if (cached?.content) {
        if (params.persistToWrongBook) {
          const inWrong = getDb()
            .prepare('SELECT question_id, ai_explanation FROM wrong_book WHERE question_id = ?')
            .get(params.questionId) as { ai_explanation?: string } | undefined;
          if (inWrong && !inWrong.ai_explanation) {
            getDb()
              .prepare(
                `UPDATE wrong_book SET ai_explanation = ?, ai_explanation_updated_at = ? WHERE question_id = ?`,
              )
              .run(cached.content, new Date().toISOString(), params.questionId);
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
      .prepare('SELECT question_id FROM wrong_book WHERE question_id = ?')
      .get(params.questionId);

    const shouldWriteWrongBook =
      inWrongBook && (params.persistToWrongBook || mode === 'incorrect' || mode === 'review');

    if (shouldWriteWrongBook) {
      getDb()
        .prepare(
          `UPDATE wrong_book SET ai_explanation = ?, ai_explanation_updated_at = ? WHERE question_id = ?`,
        )
        .run(content, new Date().toISOString(), params.questionId);
    }

    getDb()
      .prepare(
        `INSERT INTO ai_explanations(question_id, user_answer, content, citations_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(params.questionId, params.userAnswer || '', content, JSON.stringify(citations), new Date().toISOString());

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

export async function chatWithPpt(params: {
  sessionId?: string;
  message: string;
  chapterId?: number | null;
}) {
  const message = params.message.trim();
  if (!message) throw Object.assign(new Error('消息不能为空'), { status: 400 });

  const db = getDb();
  let sessionId = params.sessionId;
  const ts = new Date().toISOString();
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    db.prepare('INSERT INTO chat_sessions(id, title, created_at, updated_at) VALUES(?, ?, ?, ?)').run(
      sessionId,
      message.slice(0, 40),
      ts,
      ts,
    );
  } else {
    const exists = db.prepare('SELECT id FROM chat_sessions WHERE id = ?').get(sessionId);
    if (!exists) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
  }

  db.prepare('INSERT INTO chat_messages(session_id, role, content, citations_json, created_at) VALUES(?, ?, ?, ?, ?)').run(
    sessionId,
    'user',
    message,
    '[]',
    ts,
  );

  const history = db
    .prepare(`SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT 8`)
    .all(sessionId)
    .reverse() as Array<{ role: string; content: string }>;

  const hits = searchKnowledge({ query: message, chapterId: params.chapterId, limit: 6 });
  const context = buildContextBlock(hits);
  const citations = formatCitations(hits);

  const system = `你是《材料科学研究方法》课程 AI 答疑助手。
优先依据老师课程 PPT 检索片段回答。
- 引用写明 PDF 页码；不确定幻灯片编号则不要编造。
- PPT 无依据时明确说明，并可将通用知识标为【补充知识】。
- 回答简洁、专业、适合期末复习。`;

  const messages = [
    { role: 'system', content: system },
    {
      role: 'user',
      content: `【老师 PPT 检索片段】\n${context}\n\n请结合上述片段回答用户问题。若片段不足，请明确说明。`,
    },
    ...history.map((h) => ({ role: h.role, content: h.content })),
  ];

  const content = await callDeepseek(messages, 0.3);
  const now = new Date().toISOString();
  db.prepare('INSERT INTO chat_messages(session_id, role, content, citations_json, created_at) VALUES(?, ?, ?, ?, ?)').run(
    sessionId,
    'assistant',
    content,
    JSON.stringify(citations),
    now,
  );
  db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(now, sessionId);

  return { session_id: sessionId, content, citations, kb_hit_count: hits.length };
}

export function listChatSessions() {
  return getDb().prepare('SELECT * FROM chat_sessions ORDER BY updated_at DESC LIMIT 50').all();
}

export function getChatSession(sessionId: string) {
  const session = getDb().prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
  if (!session) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
  const messages = getDb()
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY id ASC')
    .all(sessionId);
  return { session, messages };
}

export function deleteChatSession(sessionId: string) {
  const db = getDb();
  const exists = db.prepare('SELECT id FROM chat_sessions WHERE id = ?').get(sessionId);
  if (!exists) throw Object.assign(new Error('答疑会话不存在'), { status: 404 });
  db.prepare('DELETE FROM chat_messages WHERE session_id = ?').run(sessionId);
  db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(sessionId);
  return { ok: true };
}
