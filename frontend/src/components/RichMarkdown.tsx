import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

const ERROR_TAG_RE = /张冠李戴|概念混淆|漏项|多答|公式|计算|审题|条件|顺序|选项|其他|易错|注意/;
const PPT_REF_RE = /^PDF\s*第?\s*\d+\s*页/;

/**
 * 模型常见写法规范化（不删除任何内容）：
 * - \( \) / \[ \] 转为 remark-math 识别的 $ / $$
 * - 【标签】、PDF第X页 转成可被自定义组件识别的标记
 */
export function normalizeMarkdown(src: string): string {
  let s = (src || '').replace(/\r\n/g, '\n');
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_m, f) => `\n$$\n${f.trim()}\n$$\n`);
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_m, f) => `$${f.trim()}$`);

  // 公式和代码区段内不做替换
  const parts = s.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/(\*\*)?【([^】\n]{1,16})】(\*\*)?/g, (m, a, t, b) => (a || b ? m : `**【${t}】**`))
        .replace(/PDF\s*第\s*(\d+)\s*页(?:\s*[\/／]\s*幻灯片\s*(\d+))?/g, (_m, p, sl) =>
          sl ? `\`PDF第${p}页/幻灯片${sl}\`` : `\`PDF第${p}页\``,
        );
    })
    .join('');
}

function textOf(children: unknown): string {
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) return children.map(textOf).join('');
  if (children && typeof children === 'object' && 'props' in (children as any)) {
    return textOf((children as any).props?.children);
  }
  return '';
}

const components: Components = {
  table: ({ children }) => (
    <div className="md-table-wrap">
      <table className="md-table">{children}</table>
    </div>
  ),
  strong: ({ children }) => {
    const t = textOf(children);
    if (/^【[^】]+】$/.test(t)) {
      return (
        <mark className={`analysis-mark is-tag ${ERROR_TAG_RE.test(t) ? 'is-warn-tag' : 'is-ok-tag'}`}>{children}</mark>
      );
    }
    const warn = /错因|易错|注意|误|错误/.test(t);
    return <mark className={`analysis-mark ${warn ? 'is-warn' : 'is-key'}`}>{children}</mark>;
  },
  code: ({ className, children }) => {
    const t = textOf(children);
    if (!className && PPT_REF_RE.test(t)) return <span className="analysis-ppt-chip">{t}</span>;
    return <code className={className ? `md-code-block ${className}` : 'analysis-code'}>{children}</code>;
  },
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
};

export default function RichMarkdown(props: { content: string; className?: string }) {
  return (
    <div className={`rich-md ${props.className || ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: 'ignore' }]]}
        components={components}
      >
        {normalizeMarkdown(props.content)}
      </ReactMarkdown>
    </div>
  );
}

/** 单个 LaTeX 公式块（结构化 formulas 字段用） */
export function MathBlock(props: { latex: string }) {
  return <RichMarkdown content={`$$\n${props.latex}\n$$`} className="rich-md-math" />;
}
