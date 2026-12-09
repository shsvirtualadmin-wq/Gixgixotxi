import { Children, isValidElement, memo, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';

const MAX_RENDER_LENGTH = 9000;
const TOKEN = /BLYMATHSLOT(\d+)END/g;
const MARKDOWN_NODES = [
  'a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'li', 'ol', 'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
];

function preserveMath(raw: string): { markdown: string; math: string[] } {
  const math: string[] = [];
  const markdown = raw.slice(0, MAX_RENDER_LENGTH)
    .replace(/BLYMATHSLOT\d+END/g, '')
    .replace(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`|\\\$)|(\$\$[\s\S]{1,1600}?\$\$|\\\[[\s\S]{1,1600}?\\\]|\\\([^\n]{1,800}?\\\)|\$(?:\\\$|[^$\n]){1,800}?\$)/g, (full: string, passthrough?: string, equation?: string) => {
      if (passthrough || !equation || math.length >= 24) return full;
      return `BLYMATHSLOT${math.push(equation) - 1}END`;
    });
  return { markdown, math };
}

function mathChildren(value: ReactNode, math: string[]): ReactNode {
  return Children.map(value, (child, index) => {
    if (typeof child !== 'string' || !child.includes('BLYMATHSLOT')) return child;
    const parts = child.split(TOKEN);
    return parts.map((part, i) => i % 2 === 0 ? part : (
      <MathText key={`${index}-${i}`} text={math[Number(part)] ?? ''} />
    ));
  });
}

function safeUrl(raw: string): string {
  if (/^\/dashboard\/(?:practice|history|formulas|notifications|commons|plans|streaks)$/.test(raw)) return raw;
  try {
    const value = new URL(raw);
    if (value.protocol === 'https:' && !value.username && !value.password) return value.href;
  } catch {
    // Generated links without a safe absolute URL are plain text.
  }
  return '';
}

function collectText(value: ReactNode): string {
  return Children.toArray(value).map(node => (
    typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : isValidElement<{ children?: ReactNode }>(node) ? collectText(node.props.children) : ''
  )).join('');
}

const CODE_TOKEN = /(\/\/[^\n]*|#[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b(?:async|await|break|case|class|const|def|else|export|false|for|from|function|if|import|let|new|null|print|return|true|try|type|var|while|with)\b|\b\d+(?:\.\d+)?\b)/g;

function CodeBlock({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  const lang = isValidElement<{ className?: string }>(child)
    ? /^language-([A-Za-z0-9+#_-]{1,24})$/.exec(child.props.className ?? '')?.[1]
    : undefined;
  const source = collectText(children).replace(/\n$/, '');
  const [copy, setCopy] = useState<'ready' | 'copied' | 'failed'>('ready');
  return (
    <div className="bli-code">
      <div className="bli-code-head">
        <span>{lang ?? 'Code'}</span>
        <button type="button" className="bli-mini" onClick={() => {
          void (async () => {
            try { await navigator.clipboard.writeText(source); setCopy('copied'); }
            catch { setCopy('failed'); }
          })();
        }}><Copy size={13} aria-hidden="true" />{copy === 'failed' ? 'Copy unavailable' : copy === 'copied' ? 'Copied' : 'Copy code'}</button>
      </div>
      <pre tabIndex={0}><code>{lang
        ? source.split(CODE_TOKEN).map((part, i) => i % 2 === 0 ? part : <span className="bli-code-token" key={i}>{part}</span>)
        : source}</code></pre>
    </div>
  );
}

export const LabMarkdown = memo(function LabMarkdown({ content }: { content: string }) {
  const parsed = useMemo(() => preserveMath(content), [content]);
  const parts = useMemo<Components>(() => ({
    pre: CodeBlock,
    h1: ({ children }) => <h2>{mathChildren(children, parsed.math)}</h2>,
    h2: ({ children }) => <h2>{mathChildren(children, parsed.math)}</h2>,
    h3: ({ children }) => <h3>{mathChildren(children, parsed.math)}</h3>,
    h4: ({ children }) => <h3>{mathChildren(children, parsed.math)}</h3>,
    h5: ({ children }) => <h4>{mathChildren(children, parsed.math)}</h4>,
    h6: ({ children }) => <h4>{mathChildren(children, parsed.math)}</h4>,
    p: ({ children }) => <p>{mathChildren(children, parsed.math)}</p>,
    strong: ({ children }) => <strong>{mathChildren(children, parsed.math)}</strong>,
    em: ({ children }) => <em>{mathChildren(children, parsed.math)}</em>,
    li: ({ children }) => <li>{mathChildren(children, parsed.math)}</li>,
    td: ({ children }) => <td>{mathChildren(children, parsed.math)}</td>,
    th: ({ children }) => <th>{mathChildren(children, parsed.math)}</th>,
    table: ({ children }) => <div className="bli-table-wrap" tabIndex={0}><table>{children}</table></div>,
    a: ({ children, href }) => href
      ? <a href={href} target={href.startsWith('/') ? undefined : '_blank'} rel="noopener noreferrer nofollow">{mathChildren(children, parsed.math)}</a>
      : <span>{mathChildren(children, parsed.math)}</span>,
  }), [parsed.math]);
  return (
    <div className="bli-markdown">
      <ReactMarkdown skipHtml unwrapDisallowed allowedElements={MARKDOWN_NODES}
        urlTransform={safeUrl} components={parts} remarkPlugins={[remarkGfm]}>{parsed.markdown}</ReactMarkdown>
    </div>
  );
});
