export type QuestionType = 'single_choice' | 'fill_blank' | 'true_false';

export interface QuestionOption {
  key: string;
  text: string;
}

export interface QuestionRecord {
  id: string;
  legacy_id: number;
  course_chapter_id: number | null;
  course_chapter_title: string;
  section_id: string;
  question_type: QuestionType;
  question: string;
  source_question: string;
  options: QuestionOption[];
  correct_answer: string;
  correct_option_key: string | null;
  source_answer_raw: string;
  answer_status: string;
  answer_note: string;
  grading_mode: string;
  auto_grade: boolean;
  source_file: string;
  source_chapter: string;
  source_question_number: string;
  ppt_pdf_pages: number[];
}

export interface ChapterMeta {
  id: number;
  title: string;
  pdf_pages: string;
  ppt_internal_title: string;
  coverage_note: string;
}

export interface QuestionBankFile {
  schema_version: string;
  course_name: string;
  course_chapter_count: number;
  question_count: number;
  type_counts: Record<string, number>;
  chapter_counts: Record<string, { total: number; fill_blank: number; true_false: number; single_choice: number }>;
  supplemental_counts: { total: number; fill_blank: number; true_false: number; single_choice: number };
  supplemental_section: { id: string; title: string; description: string };
  chapters: ChapterMeta[];
  questions: QuestionRecord[];
  answer_review_notes?: Array<{ question_id: string; status: string; detail: string }>;
}

export type MasteryStatus = 'pending_review' | 'reviewing' | 'mastered';
export type PracticeMode = 'chapter' | 'random' | 'wrongbook';
export type GradeResult = 'correct' | 'incorrect' | 'needs_review' | 'skipped';
