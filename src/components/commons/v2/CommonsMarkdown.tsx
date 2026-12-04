import React, { memo, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CommonsMathText } from './CommonsMathText';

interface CommonsMarkdownProps {
  text: string;
  highlightTerms?: string[];
  className?: string;
}

function sanitizeMarkdownUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function renderWithMathAndHighlights(
  children: React.ReactNode,
  highlightTerms?: string[]
): React.ReactNode {
  return React.Children.map(children, (child, idx) => {
    if (typeof child === 'string') {
      return (
        <CommonsMathText
          key={idx}
          text={child}
          highlightTerms={highlightTerms}
        />
      );
    }
    return child;
  });
}

/**
 * Sanitized Markdown renderer for Boardly Commons posts (feed cards, detail modals, public post pages).
 * - Supports GFM headings, lists, links, tables, blockquotes, bold/italic, code blocks.
 * - Blocks raw HTML (`skipHtml`) and unsafe URL schemes (`javascript:`, `data:`, `vbscript:`).
 * - Preserves KaTeX math (`$...$`, `$$...$$`) and search query highlighting via CommonsMathText.
 */
export const CommonsMarkdown = memo(function CommonsMarkdown({
  text,
  highlightTerms,
  className = '',
}: CommonsMarkdownProps) {
  const normalized = useMemo(() => String(text || '').replace(/\r\n/g, '\n'), [text]);

  const components = useMemo(
    () => ({
      p: ({ children }: { children?: React.ReactNode }) => (
        <p>{renderWithMathAndHighlights(children, highlightTerms)}</p>
      ),
      li: ({ children }: { children?: React.ReactNode }) => (
        <li>{renderWithMathAndHighlights(children, highlightTerms)}</li>
      ),
      h1: ({ children }: { children?: React.ReactNode }) => (
        <h1>{renderWithMathAndHighlights(children, highlightTerms)}</h1>
      ),
      h2: ({ children }: { children?: React.ReactNode }) => (
        <h2>{renderWithMathAndHighlights(children, highlightTerms)}</h2>
      ),
      h3: ({ children }: { children?: React.ReactNode }) => (
        <h3>{renderWithMathAndHighlights(children, highlightTerms)}</h3>
      ),
      h4: ({ children }: { children?: React.ReactNode }) => (
        <h4>{renderWithMathAndHighlights(children, highlightTerms)}</h4>
      ),
      strong: ({ children }: { children?: React.ReactNode }) => (
        <strong>{renderWithMathAndHighlights(children, highlightTerms)}</strong>
      ),
      em: ({ children }: { children?: React.ReactNode }) => (
        <em>{renderWithMathAndHighlights(children, highlightTerms)}</em>
      ),
      blockquote: ({ children }: { children?: React.ReactNode }) => (
        <blockquote>{children}</blockquote>
      ),
      td: ({ children }: { children?: React.ReactNode }) => (
        <td>{renderWithMathAndHighlights(children, highlightTerms)}</td>
      ),
      th: ({ children }: { children?: React.ReactNode }) => (
        <th>{renderWithMathAndHighlights(children, highlightTerms)}</th>
      ),
      a: ({
        href,
        children,
      }: {
        href?: string;
        children?: React.ReactNode;
      }) => {
        const safeHref = sanitizeMarkdownUrl(href || '');
        if (!safeHref) {
          return <span>{renderWithMathAndHighlights(children, highlightTerms)}</span>;
        }
        const isExternal = /^https?:\/\//i.test(safeHref);
        return (
          <a
            href={safeHref}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer nofollow' : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            {renderWithMathAndHighlights(children, highlightTerms)}
          </a>
        );
      },
    }),
    [highlightTerms]
  );

  if (!normalized.trim()) return null;

  return (
    <div className={className ? `cm-md ${className}` : 'cm-md'}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        urlTransform={sanitizeMarkdownUrl}
        components={components}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});

export default CommonsMarkdown;
