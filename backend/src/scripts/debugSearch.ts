import { searchKnowledge } from '../services/knowledgeBase.js';

const q = '布拉格方程是什么？请依据老师PPT简要说明，并给出PDF页码。';
const hits = searchKnowledge({ query: q, chapterId: 3, limit: 6 });
console.log(
  hits.map((h) => ({
    page: h.pdf_page,
    chapter: h.chapter_id,
    score: h.score,
    excerpt: h.content.slice(0, 80),
  })),
);
