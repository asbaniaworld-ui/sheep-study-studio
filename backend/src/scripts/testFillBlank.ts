import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gradeAnswer } from '../services/grading.js';
import { inferBlankOrderMode, parseFillBlankStem } from '../services/fillBlank.js';

const bank = JSON.parse(readFileSync(resolve(process.cwd(), '../data/questions.json'), 'utf8'));
const byId = Object.fromEntries(bank.questions.map((q: any) => [q.id, q]));

function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'OK' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
}

for (const id of ['Q087', 'Q012', 'Q035', 'Q001', 'Q034', 'Q075']) {
  const q = byId[id];
  const { blankCount } = parseFillBlankStem(q.question);
  const mode = inferBlankOrderMode(q.question, q.correct_answer);
  console.log(`${id}: blanks=${blankCount} mode=${mode.mode} groups=${mode.groupSizes?.join(',') || '-'}`);
}

const q087 = byId.Q087;
check('Q087 unordered accept', gradeAnswer({ question: q087, userAnswer: ['中子', 'X射线', '电子'] }).result === 'correct');
check('Q087 wrong', gradeAnswer({ question: q087, userAnswer: ['中子', '光子', '电子'] }).result === 'incorrect');
check('Q087 string compat', gradeAnswer({ question: q087, userAnswer: 'X射线，电子，中子' }).result === 'correct');

const q012 = byId.Q012;
check('Q012 ordered correct', gradeAnswer({ question: q012, userAnswer: ['50000', '2.5'] }).result === 'correct');
check(
  'Q012 ordered swap wrong',
  gradeAnswer({ question: q012, userAnswer: ['2.5', '50000'] }).result === 'incorrect',
  gradeAnswer({ question: q012, userAnswer: ['2.5', '50000'] }).result,
);

const q035 = byId.Q035;
check('Q035 ordered', gradeAnswer({ question: q035, userAnswer: ['反斯托克斯线', '斯托克斯线'] }).result === 'correct');
check(
  'Q035 swap wrong',
  gradeAnswer({ question: q035, userAnswer: ['斯托克斯线', '反斯托克斯线'] }).result === 'incorrect',
  gradeAnswer({ question: q035, userAnswer: ['斯托克斯线', '反斯托克斯线'] }).result,
);

const q001 = byId.Q001;
check(
  'Q001 grouped',
  gradeAnswer({
    question: q001,
    userAnswer: ['微波', '无线电波', '波谱', '紫外线', '红外线', '可见光', '光学光谱', 'γ射线', 'X射线', '射线谱'],
  }).result === 'correct',
);
check(
  'Q001 cross-group wrong',
  gradeAnswer({
    question: q001,
    userAnswer: ['X射线', '微波', '波谱', '紫外线', '红外线', '可见光', '光学光谱', '无线电波', 'γ射线', '射线谱'],
  }).result === 'incorrect',
);

const q034 = byId.Q034;
check('Q034 alts', gradeAnswer({ question: q034, userAnswer: ['弹性散射', '康普顿散射'] }).result === 'correct');

const q075 = byId.Q075;
{
  const r = gradeAnswer({ question: q075, userAnswer: ['弹性', '非弹性', '弹性', '非弹性'] });
  console.log('Q075 detail', r.result, r.message, 'slots?', q075.correct_answer);
  check('Q075 ordered', r.result === 'correct');
}
{
  const r = gradeAnswer({ question: q035, userAnswer: ['斯托克斯线', '反斯托克斯线'] });
  console.log('Q035 swap detail', r.result, r.message);
}
