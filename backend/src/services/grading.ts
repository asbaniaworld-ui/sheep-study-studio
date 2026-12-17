import type { QuestionRecord, GradeResult } from '../types.js';
import {
  expandAnswerAlternatives,
  inferBlankOrderMode,
  parseFillBlankStem,
  splitTopLevelAnswers,
} from './fillBlank.js';

export interface GradeInput {
  question: Pick<
    QuestionRecord,
    | 'question_type'
    | 'question'
    | 'correct_answer'
    | 'correct_option_key'
    | 'auto_grade'
    | 'grading_mode'
    | 'options'
  >;
  userAnswer: string | string[] | boolean | null | undefined;
  /** 选项打乱后，显示顺序上的 key -> 原始 key */
  optionKeyMap?: Record<string, string>;
}

export interface GradeOutput {
  result: GradeResult;
  is_correct: boolean | null;
  normalized_user_answer: string;
  standard_answer: string;
  message: string;
}

export function gradeAnswer(input: GradeInput): GradeOutput {
  const { question } = input;
  const standard = question.correct_option_key || question.correct_answer || '';

  if (!question.auto_grade || question.grading_mode === 'manual_review') {
    const normalized = normalizeUserAnswer(input.userAnswer, question.question_type);
    return {
      result: 'needs_review',
      is_correct: null,
      normalized_user_answer: normalized,
      standard_answer: standard,
      message: '该题标记为待人工核对，不自动判分',
    };
  }

  if (question.question_type === 'single_choice') {
    return gradeChoice(question, input.userAnswer, input.optionKeyMap);
  }
  if (question.question_type === 'true_false') {
    return gradeTrueFalse(question.correct_answer, input.userAnswer);
  }
  return gradeFillBlank(question.question || '', question.correct_answer, input.userAnswer);
}

function gradeChoice(
  question: GradeInput['question'],
  userAnswer: GradeInput['userAnswer'],
  optionKeyMap?: Record<string, string>,
): GradeOutput {
  const raw = String(normalizeUserAnswer(userAnswer, 'single_choice')).toUpperCase();
  const mapped = optionKeyMap?.[raw] || optionKeyMap?.[raw.toLowerCase()] || raw;
  const correct = String(question.correct_option_key || question.correct_answer || '').toUpperCase();
  const ok = mapped.toUpperCase() === correct;
  return {
    result: ok ? 'correct' : 'incorrect',
    is_correct: ok,
    normalized_user_answer: mapped.toUpperCase(),
    standard_answer: correct,
    message: ok ? '回答正确' : '回答错误',
  };
}

function gradeTrueFalse(correctAnswer: string, userAnswer: GradeInput['userAnswer']): GradeOutput {
  const user = normalizeTrueFalse(userAnswer);
  const correct = normalizeTrueFalse(correctAnswer);
  if (user === null || correct === null) {
    return {
      result: 'needs_review',
      is_correct: null,
      normalized_user_answer: String(userAnswer ?? ''),
      standard_answer: correctAnswer,
      message: '判断题答案无法识别，请人工核对',
    };
  }
  const ok = user === correct;
  return {
    result: ok ? 'correct' : 'incorrect',
    is_correct: ok,
    normalized_user_answer: user ? '正确' : '错误',
    standard_answer: correct ? '正确' : '错误',
    message: ok ? '回答正确' : '回答错误',
  };
}

function gradeFillBlank(
  questionText: string,
  correctAnswer: string,
  userAnswer: GradeInput['userAnswer'],
): GradeOutput {
  const userParts = Array.isArray(userAnswer)
    ? userAnswer.map((x) => String(x ?? '').trim())
    : splitUserFillInput(String(userAnswer ?? ''));
  const filledParts = userParts.filter(Boolean);
  const userText = filledParts.join('，');

  if (!filledParts.length) {
    return {
      result: 'incorrect',
      is_correct: false,
      normalized_user_answer: '',
      standard_answer: correctAnswer,
      message: '未作答',
    };
  }

  const correctSlots = splitTopLevelAnswers(correctAnswer).map(expandAnswerAlternatives);
  if (correctSlots.length === 0) {
    return {
      result: 'needs_review',
      is_correct: null,
      normalized_user_answer: userText,
      standard_answer: correctAnswer,
      message: '标准答案为空，待核对',
    };
  }

  const { blankCount } = parseFillBlankStem(questionText);
  const expectedBlanks = blankCount > 0 ? blankCount : correctSlots.length;
  // 未填满所有挖空时，仍用已填内容判分；空串不参与无序匹配
  const activeUser = (blankCount > 0 ? userParts.slice(0, expectedBlanks) : userParts).map((s) =>
    String(s ?? '').trim(),
  );
  if (activeUser.some((s) => !s)) {
    return {
      result: 'incorrect',
      is_correct: false,
      normalized_user_answer: activeUser.filter(Boolean).join('，'),
      standard_answer: correctAnswer,
      message: '请把每个空都填完',
    };
  }

  const inferred = inferBlankOrderMode(questionText, correctAnswer);
  let matched: 'exact' | 'wrong' | 'uncertain' = 'wrong';

  if (correctSlots.length === 1 && activeUser.length === 1) {
    matched = matchAgainstAlts(activeUser[0], correctSlots[0]);
  } else if (inferred.mode === 'ordered') {
    matched = matchOrderedBlanks(activeUser, correctSlots);
  } else if (inferred.mode === 'grouped' && inferred.groupSizes?.length) {
    matched = matchGroupedBlanks(activeUser, correctAnswer, inferred.groupSizes);
  } else {
    matched = matchUnorderedBlanks(activeUser, correctSlots);
  }

  if (matched === 'exact') {
    return {
      result: 'correct',
      is_correct: true,
      normalized_user_answer: activeUser.join('，'),
      standard_answer: correctAnswer,
      message: inferred.mode === 'ordered' ? '回答正确' : '回答正确（本题允许乱序）',
    };
  }
  if (matched === 'uncertain') {
    return {
      result: 'needs_review',
      is_correct: null,
      normalized_user_answer: activeUser.join('，'),
      standard_answer: correctAnswer,
      message: '填空答案无法完全确定，请人工核对',
    };
  }
  return {
    result: 'incorrect',
    is_correct: false,
    normalized_user_answer: activeUser.join('，'),
    standard_answer: correctAnswer,
    message: '回答错误',
  };
}

function splitUserFillInput(text: string): string[] {
  const t = text.trim();
  if (!t) return [];
  // 兼容旧的整框作答
  return splitTopLevelAnswers(t);
}

function matchAgainstAlts(user: string, alts: string[]): 'exact' | 'wrong' | 'uncertain' {
  let uncertain = false;
  for (const alt of alts) {
    const m = softMatch(normalizeText(user), normalizeText(alt));
    if (m === 'exact') return 'exact';
    if (m === 'uncertain') uncertain = true;
  }
  return uncertain ? 'uncertain' : 'wrong';
}

/** 有序：按空位一一对应 */
function matchOrderedBlanks(userParts: string[], correctSlots: string[][]): 'exact' | 'wrong' | 'uncertain' {
  if (userParts.length === 0) return 'wrong';
  let uncertain = false;
  const n = Math.min(userParts.length, correctSlots.length);
  if (userParts.length > correctSlots.length) return 'wrong';
  for (let i = 0; i < n; i++) {
    const m = matchAgainstAlts(userParts[i], correctSlots[i]);
    if (m === 'wrong') return 'wrong';
    if (m === 'uncertain') uncertain = true;
  }
  // 标准答案槽位更多时（含“等”），有序题仍要求填满已有空且都对
  return uncertain ? 'uncertain' : 'exact';
}

/** 无序：每个用户空匹配一个尚未使用的标准答案（允许标准答案更多，如带“等”） */
function matchUnorderedBlanks(userParts: string[], correctSlots: string[][]): 'exact' | 'wrong' | 'uncertain' {
  if (userParts.length === 0) return 'wrong';
  const used = new Set<number>();
  let uncertain = false;

  for (const user of userParts) {
    let foundIdx = -1;
    let foundUncertain = false;
    for (let i = 0; i < correctSlots.length; i++) {
      if (used.has(i)) continue;
      const m = matchAgainstAlts(user, correctSlots[i]);
      if (m === 'exact') {
        foundIdx = i;
        foundUncertain = false;
        break;
      }
      if (m === 'uncertain' && foundIdx < 0) {
        foundIdx = i;
        foundUncertain = true;
      }
    }
    if (foundIdx < 0) return 'wrong';
    used.add(foundIdx);
    if (foundUncertain) uncertain = true;
  }
  return uncertain ? 'uncertain' : 'exact';
}

/** 分组：组内无序，组间分割；标准答案优先按分号切组，否则按各组空数切分 */
function matchGroupedBlanks(
  userParts: string[],
  correctAnswer: string,
  groupSizes: number[],
): 'exact' | 'wrong' | 'uncertain' {
  const totalBlanks = groupSizes.reduce((a, b) => a + b, 0);
  if (userParts.length < totalBlanks) return 'wrong';

  const semicolonGroups = String(correctAnswer || '')
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((g) => splitTopLevelAnswers(g).map(expandAnswerAlternatives));

  let groups: string[][][] = [];
  if (semicolonGroups.length === groupSizes.length) {
    groups = semicolonGroups;
  } else {
    const flat = splitTopLevelAnswers(correctAnswer).map(expandAnswerAlternatives);
    let cursor = 0;
    for (let g = 0; g < groupSizes.length; g++) {
      const size = groupSizes[g];
      const isLast = g === groupSizes.length - 1;
      const take = isLast ? flat.length - cursor : size;
      groups.push(flat.slice(cursor, cursor + Math.max(take, 0)));
      cursor += Math.max(take, 0);
    }
  }

  let userCursor = 0;
  let uncertain = false;
  for (let g = 0; g < groupSizes.length; g++) {
    const size = groupSizes[g];
    const userGroup = userParts.slice(userCursor, userCursor + size);
    userCursor += size;
    const pool = groups[g]?.length
      ? groups[g]
      : splitTopLevelAnswers(correctAnswer).map(expandAnswerAlternatives);
    const m = matchUnorderedBlanks(userGroup, pool);
    if (m === 'wrong') return 'wrong';
    if (m === 'uncertain') uncertain = true;
  }
  return uncertain ? 'uncertain' : 'exact';
}

function softMatch(user: string, correct: string): 'exact' | 'wrong' | 'uncertain' {
  if (!user || !correct) return 'wrong';
  if (user === correct) return 'exact';

  // 去括号内补充说明后再比
  const stripParen = (s: string) => s.replace(/[（(][^）)]*[）)]/g, '');
  if (stripParen(user) === stripParen(correct)) return 'exact';

  // 反/非 等前缀造成的包含（反斯托克斯 vs 斯托克斯）应直接判错
  {
    const [shorter, longer] =
      user.length <= correct.length ? [user, correct] : [correct, user];
    if (longer.endsWith(shorter)) {
      const prefix = longer.slice(0, longer.length - shorter.length);
      if (/^(反|非|无|正|负|不)$/.test(prefix)) return 'wrong';
    }
  }

  // 包含关系且长度接近：可能是同义缩写，标记待核对
  if (user.includes(correct) || correct.includes(user)) {
    const ratio = Math.min(user.length, correct.length) / Math.max(user.length, correct.length);
    if (ratio >= 0.6) return 'uncertain';
  }

  // 仅标点/空白差异已在 normalize 处理；仍不同则错误
  // 若包含大量公式符号且不完全相同，不直接判错
  if (/[₀₁₂₃₄₅₆₇₈₉εσπλθΔαβγ=+\-*/^√∫∑]/.test(correct) && similarity(user, correct) >= 0.75) {
    return 'uncertain';
  }

  return 'wrong';
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const setA = new Set(a.split(''));
  const setB = new Set(b.split(''));
  let inter = 0;
  for (const ch of setA) if (setB.has(ch)) inter++;
  return (2 * inter) / (setA.size + setB.size);
}

export function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[，,、；;｜|]/g, '，')
    .replace(/[。．.！!？?：:]/g, '')
    .replace(/[“”"'‘’]/g, '')
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')')
    .replace(/\s+/g, '')
    .replace(/正确|对|√|✔️|✅/g, '正确')
    .replace(/错误|错|×|✕|❌|✗/g, '错误')
    .toLowerCase();
}

export function normalizeTrueFalse(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  const s = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  if (!s) return null;
  if (['正确', '对', 'true', 't', 'yes', 'y', '√', '✔️', '✅', 'right', '1'].includes(s)) return true;
  if (['错误', '错', 'false', 'f', 'no', 'n', '×', '✕', '❌', '✗', 'wrong', '0'].includes(s)) return false;
  return null;
}

export function normalizeUserAnswer(userAnswer: GradeInput['userAnswer'], type: string): string {
  if (Array.isArray(userAnswer)) return userAnswer.map((x) => String(x ?? '').trim()).filter(Boolean).join('，');
  if (typeof userAnswer === 'boolean') return userAnswer ? '正确' : '错误';
  if (userAnswer == null) return '';
  if (type === 'single_choice') return String(userAnswer).trim().toUpperCase();
  return String(userAnswer).trim();
}

/** 打乱选择题选项，返回新顺序与显示key->原始key 映射 */
export function shuffleOptions(
  options: Array<{ key: string; text: string }>,
  rng: () => number = Math.random,
): {
  options: Array<{ key: string; text: string; original_key: string }>;
  key_map: Record<string, string>;
} {
  const shuffled = [...options].sort(() => rng() - 0.5);
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const keyMap: Record<string, string> = {};
  const remapped = shuffled.map((opt, idx) => {
    const displayKey = letters[idx] || String(idx + 1);
    keyMap[displayKey] = opt.key;
    return { key: displayKey, text: opt.text, original_key: opt.key };
  });
  return { options: remapped, key_map: keyMap };
}
