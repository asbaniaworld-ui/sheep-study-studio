import { importQuestionBank } from '../services/importBank.js';

// 重新导入题库时默认保留练习/错题记录，避免“一打开就被清空”
const clearProgress = process.argv.includes('--clear-progress');
const result = importQuestionBank({ clearProgress });
if (clearProgress) {
  console.log('已按 --clear-progress + ALLOW_CLEAR_PROGRESS=1 清空练习与错题记录');
} else {
  console.log('已保留既有练习与错题记录（清空需：ALLOW_CLEAR_PROGRESS=1 且 --clear-progress）');
}
console.log('导入完成');
console.log(`题目: ${result.questionCount}`);
console.log(`章节: ${result.chapterCount}`);
console.log(result.report.ok ? '校验通过' : '校验失败');
process.exit(result.report.ok ? 0 : 1);
