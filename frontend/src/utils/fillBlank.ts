/** 与后端 fillBlank 保持一致的挖空解析 */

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

function splitTopLevelAnswers(text: string): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const out: string[] = [];
  let buf = '';
  let depth = 0;
  for (const ch of raw) {
    if (ch === '(' || ch === '（') depth += 1;
    else if (ch === ')' || ch === '）') depth = Math.max(0, depth - 1);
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

export function inferBlankOrderMode(
  question: string,
  correctAnswer: string,
): { mode: BlankOrderMode; hint: string } {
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
    return { mode: 'ordered', hint: '请按空格顺序填写' };
  }

  const circled = q.match(/[①②③④⑤⑥⑦⑧⑨⑩]/g);
  if (circled && circled.length >= 2 && blankCount >= 4) {
    return { mode: 'grouped', hint: '分段列举：段内可乱序，请对应到各段空格' };
  }

  if (/等[，,].{0,12}(据此|对应|建立)/.test(q) && blankCount >= 4) {
    return { mode: 'grouped', hint: '两组列举：组内可乱序' };
  }

  const listLike =
    /(主要)?(包括|有)|可分为|分为|分类|因素有|来源|类型|方式|方法主要有|信息主要有|由[^。]{0,30}组成|分为\d|三类|三种|两类|两种/.test(
      q,
    ) ||
    /（）、（）/.test(q) ||
    /\( {2,}\)[、，,]/.test(q);

  if ((listLike && blankCount > 1) || blankCount > 1) {
    return { mode: 'unordered', hint: '本题空格无顺序要求，填对即可' };
  }
  return { mode: 'ordered', hint: '请按空格顺序填写' };
}

export function blanksFromPreviousAnswer(prev: unknown, blankCount: number): string[] {
  if (blankCount <= 0) return [''];
  if (Array.isArray(prev)) {
    const arr = prev.map((x) => String(x ?? ''));
    while (arr.length < blankCount) arr.push('');
    return arr.slice(0, blankCount);
  }
  const text = String(prev ?? '').trim();
  if (!text) return Array.from({ length: blankCount }, () => '');
  const parts = splitTopLevelAnswers(text);
  while (parts.length < blankCount) parts.push('');
  return parts.slice(0, blankCount);
}
