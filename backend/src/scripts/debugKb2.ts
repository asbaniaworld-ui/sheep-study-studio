import { getDb } from '../db/index.js';

const db = getDb();
const pages = [1, 74, 227, 350, 471, 483, 577, 715, 791, 811];
for (const p of pages) {
  const row = db.prepare('SELECT pdf_page, char_count, content FROM kb_pages WHERE pdf_page = ?').get(p) as any;
  console.log('==== page', p, 'chars', row?.char_count);
  console.log(row?.content?.slice(0, 200));
  console.log('has CJK', /[\u4e00-\u9fff]/.test(row?.content || ''));
}

const anyCjk = db
  .prepare(`SELECT COUNT(*) AS c FROM kb_pages WHERE content GLOB '*[一-龥]*'`)
  .get();
console.log('pages with CJK glob', anyCjk);

const random = db
  .prepare(`SELECT pdf_page, char_count, substr(content,1,120) AS t FROM kb_pages WHERE char_count > 80 LIMIT 10`)
  .all();
console.log(random);
