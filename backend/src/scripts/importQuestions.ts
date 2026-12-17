import { importQuestionBank } from '../services/importBank.js';

const result = importQuestionBank({ clearProgress: true });
console.log('导入完成');
console.log(`题目: ${result.questionCount}`);
console.log(`章节: ${result.chapterCount}`);
console.log(result.report.ok ? '校验通过' : '校验失败');
process.exit(result.report.ok ? 0 : 1);
