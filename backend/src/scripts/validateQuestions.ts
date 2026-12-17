import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { loadQuestionBank, validateQuestionBank } from '../services/validateQuestions.js';

const bank = loadQuestionBank(config.questionsJsonPath);
const report = validateQuestionBank(bank);

const outDir = path.join(path.dirname(config.questionsJsonPath), '..', 'reports');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'question_import_validation.json');
fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');

console.log('=== 题库校验报告 ===');
console.log(`文件: ${config.questionsJsonPath}`);
console.log(`总题数: ${report.summary.total} (期望 ${report.summary.expected_total})`);
console.log('题型:', report.summary.type_counts);
console.log('章节题数:', report.summary.chapter_counts);
console.log('补充题:', report.summary.supplemental_count);
console.log('不自动判分:', report.summary.auto_grade_false);
console.log(`问题数: ${report.issues.length} (errors=${report.issues.filter((i) => i.level === 'error').length})`);
for (const issue of report.issues.filter((i) => i.level !== 'info').slice(0, 30)) {
  console.log(`[${issue.level}] ${issue.code}: ${issue.message}${issue.question_id ? ` (${issue.question_id})` : ''}`);
}
console.log(`报告已写入: ${outPath}`);
console.log(report.ok ? '校验通过' : '校验失败');
process.exit(report.ok ? 0 : 1);
