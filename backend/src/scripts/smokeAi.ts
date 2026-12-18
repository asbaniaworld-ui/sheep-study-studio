import { chatWithPpt, generateWrongExplanation } from '../services/deepseek.js';
import { searchKnowledge } from '../services/knowledgeBase.js';

const hits = searchKnowledge({ query: '布拉格方程', chapterId: 3, limit: 3 });
console.log(
  'search',
  hits.map((h) => ({ page: h.pdf_page, score: h.score, excerpt: h.content.slice(0, 50) })),
);

const explain = await generateWrongExplanation({
  userId: 'sheep',
  questionId: 'Q025',
  userAnswer: 'A',
  force: true,
});
console.log('explain citations', explain.citations?.length, 'content bytes', explain.content.length);

const chat = await chatWithPpt({
  userId: 'sheep',
  message: '布拉格方程是什么？请依据老师PPT简要说明，并给出PDF页码。',
  chapterId: 3,
});
console.log('chat citations', chat.citations.map((c: any) => c.pdf_page));
console.log(chat.content.slice(0, 500));
