import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getDb, runTransaction, setMeta } from '../db/index.js';
import { loadQuestionBank, validateQuestionBank, type ValidationReport } from './validateQuestions.js';

export function importQuestionBank(options?: { clearProgress?: boolean }): {
  report: ValidationReport;
  questionCount: number;
  chapterCount: number;
} {
  const bank = loadQuestionBank(config.questionsJsonPath);
  const report = validateQuestionBank(bank);
  if (!report.ok) {
    throw Object.assign(new Error('题库校验失败，中止导入'), { status: 400, report });
  }

  const db = getDb();
  // 默认保留做题记录；仅显式 clearProgress: true 时清空
  const clearProgress = options?.clearProgress === true;

  runTransaction(() => {
    if (clearProgress) {
      db.prepare('DELETE FROM answer_records').run();
      db.prepare('DELETE FROM wrong_book').run();
      db.prepare('DELETE FROM ai_explanations').run();
      db.prepare('DELETE FROM practice_sessions').run();
    }
    db.prepare('DELETE FROM questions').run();
    db.prepare('DELETE FROM chapters').run();

    const insertChapter = db.prepare(`
      INSERT INTO chapters(id, title, pdf_pages, ppt_internal_title, coverage_note)
      VALUES(?, ?, ?, ?, ?)
    `);
    for (const ch of bank.chapters) {
      insertChapter.run(ch.id, ch.title, ch.pdf_pages, ch.ppt_internal_title, ch.coverage_note);
    }

    const insertQ = db.prepare(`
      INSERT INTO questions(
        id, legacy_id, course_chapter_id, course_chapter_title, section_id,
        question_type, question, source_question, options_json, correct_answer,
        correct_option_key, source_answer_raw, answer_status, answer_note,
        grading_mode, auto_grade, source_file, source_chapter, source_question_number,
        ppt_pdf_pages_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const q of bank.questions) {
      insertQ.run(
        q.id,
        q.legacy_id,
        q.course_chapter_id,
        q.course_chapter_title,
        q.section_id,
        q.question_type,
        q.question,
        q.source_question,
        JSON.stringify(q.options || []),
        q.correct_answer,
        q.correct_option_key,
        q.source_answer_raw,
        q.answer_status,
        q.answer_note,
        q.grading_mode,
        q.auto_grade ? 1 : 0,
        q.source_file,
        q.source_chapter,
        q.source_question_number,
        JSON.stringify(q.ppt_pdf_pages || []),
      );
    }

    setMeta('course_name', bank.course_name);
    setMeta('schema_version', bank.schema_version);
    setMeta('question_count', String(bank.question_count));
    setMeta('imported_at', new Date().toISOString());
    setMeta('questions_source', config.questionsJsonPath);
    setMeta('supplemental_title', bank.supplemental_section?.title || '补充题');
    setMeta('validation_report', JSON.stringify(report.summary));
  });

  const questionCount = (db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c;
  const chapterCount = (db.prepare('SELECT COUNT(*) AS c FROM chapters').get() as { c: number }).c;

  const outDir = path.resolve(PROJECT_REPORTS_DIR());
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'question_import_report.json'),
    JSON.stringify(
      {
        imported_at: new Date().toISOString(),
        database: config.databasePath,
        source: config.questionsJsonPath,
        validation: report,
        counts: { questions: questionCount, chapters: chapterCount },
      },
      null,
      2,
    ),
    'utf8',
  );

  return { report, questionCount, chapterCount };
}

function PROJECT_REPORTS_DIR() {
  return path.resolve(config.questionsJsonPath, '../../reports');
}
