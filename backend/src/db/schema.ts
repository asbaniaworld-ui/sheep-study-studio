export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapters (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  pdf_pages TEXT,
  ppt_internal_title TEXT,
  coverage_note TEXT
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  legacy_id INTEGER,
  course_chapter_id INTEGER,
  course_chapter_title TEXT NOT NULL,
  section_id TEXT NOT NULL,
  question_type TEXT NOT NULL,
  question TEXT NOT NULL,
  source_question TEXT,
  options_json TEXT NOT NULL DEFAULT '[]',
  correct_answer TEXT NOT NULL,
  correct_option_key TEXT,
  source_answer_raw TEXT,
  answer_status TEXT NOT NULL,
  answer_note TEXT,
  grading_mode TEXT NOT NULL,
  auto_grade INTEGER NOT NULL DEFAULT 1,
  source_file TEXT,
  source_chapter TEXT,
  source_question_number TEXT,
  ppt_pdf_pages_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions(course_chapter_id);
CREATE INDEX IF NOT EXISTS idx_questions_type ON questions(question_type);
CREATE INDEX IF NOT EXISTS idx_questions_section ON questions(section_id);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  chapter_id INTEGER,
  question_types_json TEXT NOT NULL DEFAULT '[]',
  config_json TEXT NOT NULL DEFAULT '{}',
  question_ids_json TEXT NOT NULL DEFAULT '[]',
  current_index INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in_progress',
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  answered_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS answer_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  user_answer TEXT,
  mapped_answer TEXT,
  is_correct INTEGER,
  grade_result TEXT NOT NULL,
  option_order_json TEXT,
  time_spent_ms INTEGER NOT NULL DEFAULT 0,
  answered_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES practice_sessions(id),
  FOREIGN KEY(question_id) REFERENCES questions(id)
);

CREATE INDEX IF NOT EXISTS idx_answers_session ON answer_records(session_id);
CREATE INDEX IF NOT EXISTS idx_answers_question ON answer_records(question_id);

CREATE TABLE IF NOT EXISTS wrong_book (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  wrong_count INTEGER NOT NULL DEFAULT 1,
  correct_streak INTEGER NOT NULL DEFAULT 0,
  mastery_status TEXT NOT NULL DEFAULT 'pending_review',
  first_wrong_at TEXT NOT NULL,
  last_wrong_at TEXT NOT NULL,
  last_practiced_at TEXT,
  last_user_answer TEXT,
  history_json TEXT NOT NULL DEFAULT '[]',
  ai_explanation TEXT,
  ai_explanation_updated_at TEXT,
  PRIMARY KEY (user_id, question_id),
  FOREIGN KEY(question_id) REFERENCES questions(id)
);

CREATE TABLE IF NOT EXISTS ai_explanations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  question_id TEXT NOT NULL,
  user_answer TEXT,
  content TEXT NOT NULL,
  citations_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY(question_id) REFERENCES questions(id)
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  citations_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- 背题模式：与做题/错题统计完全独立
CREATE TABLE IF NOT EXISTS memorize_progress (
  user_id TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  question_id TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id, scope_key)
);

CREATE TABLE IF NOT EXISTS memorize_mastered (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  PRIMARY KEY(user_id, question_id)
);

-- 题目知识点缓存（内容资产，不属于个人进度）
CREATE TABLE IF NOT EXISTS knowledge_point_cache (
  question_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kb_pages (
  pdf_page INTEGER PRIMARY KEY,
  slide_number TEXT,
  chapter_id INTEGER,
  chapter_title TEXT,
  title TEXT,
  content TEXT NOT NULL,
  char_count INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(
  content,
  title,
  chapter_title,
  pdf_page UNINDEXED,
  tokenize = 'unicode61'
);

CREATE TABLE IF NOT EXISTS kb_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pdf_page INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  chapter_id INTEGER,
  title TEXT,
  content TEXT NOT NULL,
  UNIQUE(pdf_page, chunk_index)
);
`;

// 破坏性迁移 SQL 已移除。用户隔离升级见 migrations.ts（保留既有记录到 sheep）。
