import { getDb } from '../db/index.js';
import { searchKnowledge } from '../services/knowledgeBase.js';

const db = getDb();
console.log('pages', db.prepare('SELECT COUNT(*) AS c FROM kb_pages').get());

const nonempty = db
  .prepare(
    `SELECT COUNT(*) AS c FROM kb_pages WHERE char_count > 50 AND content NOT LIKE '%文本提取为空%'`,
  )
  .get();
console.log('nonempty pages', nonempty);

const samples = db
  .prepare(
    `SELECT pdf_page, char_count, substr(content,1,100) AS t FROM kb_pages
     WHERE content LIKE '%衍射%' OR content LIKE '%Bragg%' OR content LIKE '%X射线%'
     LIMIT 8`,
  )
  .all();
console.log('samples', samples);

const hits = searchKnowledge({ query: '布拉格方程 X射线衍射', chapterId: 3, limit: 5 });
console.log(
  'hits',
  hits.map((h) => ({ page: h.pdf_page, score: h.score, title: h.title, excerpt: h.content.slice(0, 60) })),
);

const hits2 = searchKnowledge({ query: '二次电子 背散射', chapterId: 7, limit: 5 });
console.log(
  'SEM hits',
  hits2.map((h) => ({ page: h.pdf_page, score: h.score, excerpt: h.content.slice(0, 60) })),
);
