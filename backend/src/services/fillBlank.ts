/** 题干中的空括号：仅空白或全角空格，避免把（TEM）（CaF2）等当成空 */
export const BLANK_RE = /[（(][\s　]*[）)]/g;

export type BlankOrderMode = 'ordered' | 'unordered' | 'grouped';

export interface StemPart {
  type: 'text' | 'blank';
  text?: string;
  blankIndex?: number;
}

export function parseFillBlankStem(question: string): { parts: StemPart[]; blankCount: number } {
  const parts: StemPart[] = [];
  let blankCount = 0;
  let last = 0;
  const re = new RegExp(BLANK_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(question))) {
    if (m.index > last) {
      parts.push({ type: 'text', text: question.slice(last, m.index) });
    }
    parts.push({ type: 'blank', blankIndex: blankCount });
    blankCount += 1;
    last = m.index + m[0].length;
  }
  if (last < question.length) {
    parts.push({ type: 'text', text: question.slice(last) });
  }
  if (blankCount === 0) {
    return { parts: [{ type: 'text', text: question }], blankCount: 0 };
  }
  return { parts, blankCount };
}

/** 顶层分隔答案，不切开括号内的顿号/逗号 */
export function splitTopLevelAnswers(text: string): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const out: string[] = [];
  let buf = '';
  let depth = 0;
  for (const ch of raw) {
    if (ch === '(' || ch === '（') depth += 1;
    else if (ch === ')' || ch === '）') depth = Math.max(0, depth - 1);
    // 顶层逗号/分号/中文句号/顿号分隔（不用英文.，避免拆坏 2.5）
    if (depth === 0 && /[，,；;｜|／/\n、。．]/.test(ch)) {
      const t = buf.trim().replace(/[。．.]+$/g, '');
      if (t) out.push(t);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const last = buf.trim().replace(/[。．.]+$/g, '');
  if (last) out.push(last);
  return out;
}

/** 展开括号内同义写法：相干散射（经典散射、弹性散射） */
export function expandAnswerAlternatives(slot: string): string[] {
  const s = String(slot || '').trim();
  if (!s) return [];
  const alts = new Set<string>([s]);
  const m = s.match(/^([^（(]+?)\s*[（(]([^）)]+)[）)]\s*$/);
  if (m) {
    alts.add(m[1].trim());
    for (const piece of m[2].split(/[，,、；;／/|]+/)) {
      const t = piece.trim();
      if (t) alts.add(t);
    }
  }
  // 也支持 A或B
  if (/或/.test(s) && !m) {
    for (const piece of s.split(/或/)) {
      const t = piece.trim();
      if (t) alts.add(t);
    }
  }
  return [...alts].filter(Boolean);
}

export function inferBlankOrderMode(
  question: string,
  correctAnswer: string,
): { mode: BlankOrderMode; groupSizes?: number[] } {
  const q = question || '';
  const answers = splitTopLevelAnswers(correctAnswer);
  const blankCount = (q.match(new RegExp(BLANK_RE.source, 'g')) || []).length;

  const numericHeavy =
    answers.length > 0 &&
    answers.filter((a) => /[0-9０-９]/.test(a) || /[=+\-*/^√]/.test(a)).length >= Math.ceil(answers.length * 0.6);

  const strongOrdered =
    numericHeavy ||
    /反之|前者|后者|顺序表示|短于|长于|等于|垂直于|波数为|波长为|自由度为|夹角|长度|叫（）或|叫\([^)]*\)或/.test(q) ||
    /（）cm|（）μm|（）nm|（）Å/.test(q) ||
    /叫[（(]|称之为[（(]|称为[（(].{0,12}(反之|；|;)/.test(q) ||
    /只改变|同时能量|前者|后者/.test(q);

  if (strongOrdered) {
    return { mode: 'ordered' };
  }

  // ①②③ 分段：组内无序、组间有序
  const circled = q.match(/[①②③④⑤⑥⑦⑧⑨⑩]/g);
  if (circled && circled.length >= 2 && blankCount >= 4) {
    const segments = q.split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/);
    const groupSizes = segments
      .map((seg) => (seg.match(new RegExp(BLANK_RE.source, 'g')) || []).length)
      .filter((n) => n > 0);
    if (groupSizes.length >= 2 && groupSizes.reduce((a, b) => a + b, 0) === blankCount) {
      return { mode: 'grouped', groupSizes };
    }
  }

  // 「……等，据此……」两类列举
  if (/等[，,].{0,12}(据此|对应|建立)/.test(q) && blankCount >= 4) {
    const [left, right] = q.split(/等[，,].{0,12}(据此|对应|建立)/);
    if (left && right) {
      const a = (left.match(new RegExp(BLANK_RE.source, 'g')) || []).length;
      const b = (right.match(new RegExp(BLANK_RE.source, 'g')) || []).length;
      if (a > 0 && b > 0 && a + b === blankCount) {
        return { mode: 'grouped', groupSizes: [a, b] };
      }
    }
  }

  const listLike =
    /(主要)?(包括|有)|可分为|分为|分类|因素有|来源|类型|方式|方法主要有|信息主要有|由[^。]{0,30}组成|分为\d|三类|三种|两类|两种/.test(
      q,
    ) || /等[。．.）)]?$/.test(q.replace(/\s+/g, '')) ||
    /（）、（）/.test(q) ||
    /\( {2,}\)[、，,]/.test(q);

  if (listLike && blankCount > 1) {
    return { mode: 'unordered' };
  }

  // 多空默认：无明确语序时按无序（分类列举更常见）
  if (blankCount > 1) return { mode: 'unordered' };
  return { mode: 'ordered' };
}
