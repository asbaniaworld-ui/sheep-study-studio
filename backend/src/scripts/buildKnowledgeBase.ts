import { buildKnowledgeBase, getKbStatus } from '../services/knowledgeBase.js';

const force = process.argv.includes('--force');
console.log('开始构建 PPT 知识库...', { force });
const result = await buildKnowledgeBase(force);
console.log('完成:', result);
console.log('状态:', getKbStatus());
