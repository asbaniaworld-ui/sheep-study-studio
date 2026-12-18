import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { importQuestionBank } from '../services/importBank.js';
import { gradeAnswer, shuffleOptions } from '../services/grading.js';
import { getQuestionById, queryQuestionIds } from '../services/questions.js';
import {
  createChapterSession,
  createRandomSession,
  finishSession,
  submitAnswer,
} from '../services/practice.js';
import { validateQuestionBank, loadQuestionBank } from '../services/validateQuestions.js';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];

function check(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}${detail ? `: ${detail}` : ''}`);
}

async function main() {
  const bank = loadQuestionBank(config.questionsJsonPath);
  const validation = validateQuestionBank(bank);
  check('题库总数 234', validation.summary.total === 234, String(validation.summary.total));
  check('选择题 76', validation.summary.type_counts.single_choice === 76);
  check('填空题 64', validation.summary.type_counts.fill_blank === 64);
  check('判断题 94', validation.summary.type_counts.true_false === 94);
  check('唯一 ID', validation.summary.unique_ids === 234);
  check('第13章可为 0', (validation.summary.chapter_counts['13'] || 0) === 0);
  check('Q162/Q163 不自动判分', validation.summary.auto_grade_false.includes('Q162') && validation.summary.auto_grade_false.includes('Q163'));

  process.env.ALLOW_CLEAR_PROGRESS = '1';
  importQuestionBank({ clearProgress: true });
  const dbCount = (getDb().prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c;
  check('数据库导入 234', dbCount === 234);

  // grading tests
  const q025 = getQuestionById('Q025')!;
  const shuffled = shuffleOptions(q025.options, () => 0.1);
  const displayKey = Object.entries(shuffled.key_map).find(([, orig]) => orig === 'B')?.[0] || 'B';
  const g1 = gradeAnswer({ question: q025, userAnswer: displayKey, optionKeyMap: shuffled.key_map });
  check('选项打乱后答案映射', g1.result === 'correct', `${displayKey} -> B`);

  const tf = getQuestionById('Q013')!;
  check('判断题 ×', gradeAnswer({ question: tf, userAnswer: '错误' }).result === 'correct');
  check('判断题兼容 false', gradeAnswer({ question: tf, userAnswer: false }).result === 'correct');

  const fill = getQuestionById('Q087')!;
  check(
    '填空题标准化',
    gradeAnswer({ question: fill, userAnswer: 'X射线，电子，中子' }).result === 'correct',
  );

  const q162 = getQuestionById('Q162')!;
  check('Q162 待核对', gradeAnswer({ question: q162, userAnswer: '任意' }).result === 'needs_review');

  // chapter practice
  const chapterSession = createChapterSession({ userId: 'sheep', chapterId: 2, types: ['true_false'] });
  check('章节练习创建', chapterSession.total > 0, String(chapterSession.total));
  const qid = chapterSession.question_ids[0];
  const q = getQuestionById(qid)!;
  const ans = q.correct_option_key || q.correct_answer;
  const sub = submitAnswer({
    userId: 'sheep',
    sessionId: String(chapterSession.id),
    questionId: qid,
    userAnswer: q.question_type === 'true_false' ? (ans.includes('√') || ans === '正确' ? '正确' : '错误') : ans,
  });
  check('提交答案', !!sub.grade.result);

  // random uniqueness
  const random = createRandomSession({ userId: 'sheep', count: 20, types: ['single_choice'] });
  check('随机抽题数量', random.total === 20);
  check('随机无重复', new Set(random.question_ids).size === 20);

  // insufficient pool
  let insufficientOk = false;
  try {
    createRandomSession({ userId: 'sheep', count: 9999, chapterIds: [9] });
  } catch (e: any) {
    insufficientOk = e.status === 400 && e.available != null;
  }
  check('题量不足提示', insufficientOk);

  // wrong book
  const wrongSession = createRandomSession({
    userId: 'sheep',
    count: 1,
    chapterIds: [1],
    types: ['single_choice'],
  });
  const wq = getQuestionById(wrongSession.question_ids[0])!;
  submitAnswer({
    userId: 'sheep',
    sessionId: String(wrongSession.id),
    questionId: wq.id,
    userAnswer: 'Z',
  });
  const wrongCount = (
    getDb().prepare(`SELECT COUNT(*) AS c FROM wrong_book WHERE user_id = 'sheep'`).get() as { c: number }
  ).c;
  check('错题自动收录', wrongCount >= 1);

  finishSession(String(chapterSession.id), 'sheep');
  check('结束练习', true);

  const ids = queryQuestionIds({ chapterIds: [13] });
  check('第13章题目列表为空', ids.length === 0);

  console.log('\n=== 测试汇总 ===');
  const failed = results.filter((r) => !r.ok);
  console.log(`通过 ${results.length - failed.length}/${results.length}`);
  if (failed.length) {
    console.log('失败项:', failed);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
