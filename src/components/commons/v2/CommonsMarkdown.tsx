import React, { useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CommonsMathText } from './CommonsMathText';

interface CommonsMarkdownProps {
  content: string;
  highlightTerms?: string[];
  compact?: boolean;
  className?: string;
}

const SAFE_URL_RE = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;

function sanitizeMarkdownUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (SAFE_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function enhanceChildrenWithMath(
  children: React.ReactNode,
  highlightTerms?: string[]
): React.ReactNode {
  return React.Children.map(children, (child, idx) => {
    if (typeof child === 'string') {
      return <CommonsMathText key={idx} text={child} highlightTerms={highlightTerms} />;
    }
    if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.props?.children) {
      // Never process LaTeX inside inline/block <code> elements
      if (child.type === 'code' || child.type === 'pre') {
        return child;
      }
      return React.cloneElement(child, {
        ...child.props,
        children: enhanceChildrenWithMath(child.props.children, highlightTerms),
      });
    }
    return child;
  });
}

/**
 * Sanitized Markdown + GFM + LaTeX renderer for Boardly Commons posts.
 * - Uses react-markdown (no raw HTML injection) + remark-gfm (tables, lists, strikethrough, autolinks).
 * - Sanitizes all href/src URLs against javascript:/data: payloads.
 * - Preserves inline KaTeX math and search highlight terms across headings, paragraphs, and list items.
 */
export const CommonsMarkdown: React.FC<CommonsMarkdownProps> = ({
  content,
  highlightTerms,
  compact = false,
  className = '',
}) => {
  const normalized = useMemo(() => String(content ?? '').replace(/\r\n/g, '\n').trim(), [content]);

  const components = useMemo<Components>(
    () => ({
      h1: ({ children }) => (
        <h3 className="cm-md-h cm-md-h1">{enhanceChildrenWithMath(children, highlightTerms)}</h3>
      ),
      h2: ({ children }) => (
        <h4 className="cm-md-h cm-md-h2">{enhanceChildrenWithMath(children, highlightTerms)}</h4>
      ),
      h3: ({ children }) => (
        <h5 className="cm-md-h cm-md-h3">{enhanceChildrenWithMath(children, highlightTerms)}</h5>
      ),
      h4: ({ children }) => (
        <h6 className="cm-md-h cm-md-h4">{enhanceChildrenWithMath(children, highlightTerms)}</h6>
      ),
      h5: ({ children }) => (
        <h6 className="cm-md-h cm-md-h4">{enhanceChildrenWithMath(children, highlightTerms)}</h6>
      ),
      h6: ({ children }) => (
        <h6 className="cm-md-h cm-md-h4">{enhanceChildrenWithMath(children, highlightTerms)}</h6>
      ),
      p: ({ children }) => (
        <p className="cm-md-p">{enhanceChildrenWithMath(children, highlightTerms)}</p>
      ),
      ul: ({ children }) => <ul className="cm-md-ul">{children}</ul>,
      ol: ({ children }) => <ol className="cm-md-ol">{children}</ol>,
      li: ({ children }) => (
        <li className="cm-md-li">{enhanceChildrenWithMath(children, highlightTerms)}</li>
      ),
      blockquote: ({ children }) => (
        <blockquote className="cm-md-bq">{enhanceChildrenWithMath(children, highlightTerms)}</blockquote>
      ),
      strong: ({ children }) => (
        <strong className="cm-md-strong">{enhanceChildrenWithMath(children, highlightTerms)}</strong>
      ),
      em: ({ children }) => <em>{enhanceChildrenWithMath(children, highlightTerms)}</em>,
      a: ({ href, children }) => {
        const safeHref = sanitizeMarkdownUrl(href || '');
        if (!safeHref) {
          return <span>{enhanceChildrenWithMath(children, highlightTerms)}</span>;
        }
        const isExternal = /^https?:\/\//i.test(safeHref);
        return (
          <a
            href={safeHref}
            className="cm-md-link"
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer nofollow' : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            {enhanceChildrenWithMath(children, highlightTerms)}
          </a>
        );
      },
      code: ({ className: codeClassName, children }) => {
        const isBlock = Boolean(codeClassName && codeClassName.includes('language-'));
        return isBlock ? (
          <code className={`cm-md-code-block ${codeClassName || ''}`}>{children}</code>
        ) : (
          <code className="cm-md-code">{children}</code>
        );
      },
      pre: ({ children }) => <pre className="cm-md-pre">{children}</pre>,
      hr: () => <hr className="cm-md-hr" />,
      table: ({ children }) => (
        <div className="cm-md-table-wrap">
          <table className="cm-md-table">{children}</table>
        </div>
      ),
      th: ({ children }) => <th>{enhanceChildrenWithMath(children, highlightTerms)}</th>,
      td: ({ children }) => <td>{enhanceChildrenWithMath(children, highlightTerms)}</td>,
      img: () => null,
    }),
    [highlightTerms]
  );

  if (!normalized) return null;

  return (
    <div className={`cm-md ${compact ? 'cm-md--compact' : ''} ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={sanitizeMarkdownUrl}
        skipHtml
        components={components}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
};

export default CommonsMarkdown;
