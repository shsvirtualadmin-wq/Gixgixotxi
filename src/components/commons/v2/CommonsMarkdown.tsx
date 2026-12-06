import React, { memo, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { decodeHtmlEntities } from '@/utils/decodeHtmlEntities';
import { CommonsMathText } from './CommonsMathText';

interface CommonsMarkdownProps {
  text: string;
  highlightTerms?: string[];
  className?: string;
}

const MATH_PLACEHOLDER_PREFIX = '@@BOARDLYMATH';
const MATH_PLACEHOLDER_SUFFIX = '@@';
const MATH_PLACEHOLDER_RE = /@@BOARDLYMATH(\d+)@@/g;

function protectMathForMarkdown(raw: string): { text: string; slots: string[] } {
  const slots: string[] = [];
  const tokenRe =
    /(```[\s\S]*?```|`[^`\n]+`|\\\$)|(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\\$|[^$\n])+?\$)/g;
  const text = raw.replace(
    tokenRe,
    (full, passthrough: string | undefined, mathExpr: string | undefined) => {
      if (passthrough) return passthrough;
      if (!mathExpr) return full;
      const idx = slots.length;
      slots.push(mathExpr);
      return `${MATH_PLACEHOLDER_PREFIX}${idx}${MATH_PLACEHOLDER_SUFFIX}`;
    }
  );
  return { text, slots };
}

function restoreMathPlaceholders(str: string, slots: string[]): string {
  if (!slots.length || !str.includes(MATH_PLACEHOLDER_PREFIX)) return str;
  return str.replace(MATH_PLACEHOLDER_RE, (full, idxStr: string) => slots[Number(idxStr)] ?? full);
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
  mathSlots: string[],
  highlightTerms?: string[]
): React.ReactNode {
  return React.Children.map(children, (child, idx) => {
    if (typeof child === 'string') {
      return (
        <CommonsMathText
          key={idx}
          text={restoreMathPlaceholders(child, mathSlots)}
          highlightTerms={highlightTerms}
        />
      );
    }
    return child;
  });
}

/**
 * Sanitized Markdown renderer for Boardly Commons & Profile posts.
 * - Decodes HTML entities and supports GFM headings, lists, links, tables, blockquotes, bold/italic, code blocks.
 * - Blocks raw HTML (`skipHtml`) and unsafe URL schemes (`javascript:`, `data:`, `vbscript:`).
 * - Protects KaTeX math (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) from Markdown escaping and renders via CommonsMathText.
 */
export const CommonsMarkdown = memo(function CommonsMarkdown({
  text,
  highlightTerms,
  className = '',
}: CommonsMarkdownProps) {
  const { text: protectedMarkdown, slots: mathSlots } = useMemo(() => {
    const normalized = decodeHtmlEntities(String(text || '')).replace(/\r\n/g, '\n');
    return protectMathForMarkdown(normalized);
  }, [text]);

  const components = useMemo(
    () => ({
      p: ({ children }: { children?: React.ReactNode }) => (
        <p className="whitespace-pre-line">
          {renderWithMathAndHighlights(children, mathSlots, highlightTerms)}
        </p>
      ),
      li: ({ children }: { children?: React.ReactNode }) => (
        <li>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</li>
      ),
      h1: ({ children }: { children?: React.ReactNode }) => (
        <h1>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</h1>
      ),
      h2: ({ children }: { children?: React.ReactNode }) => (
        <h2>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</h2>
      ),
      h3: ({ children }: { children?: React.ReactNode }) => (
        <h3>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</h3>
      ),
      h4: ({ children }: { children?: React.ReactNode }) => (
        <h4>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</h4>
      ),
      strong: ({ children }: { children?: React.ReactNode }) => (
        <strong>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</strong>
      ),
      em: ({ children }: { children?: React.ReactNode }) => (
        <em>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</em>
      ),
      blockquote: ({ children }: { children?: React.ReactNode }) => (
        <blockquote>{children}</blockquote>
      ),
      td: ({ children }: { children?: React.ReactNode }) => (
        <td>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</td>
      ),
      th: ({ children }: { children?: React.ReactNode }) => (
        <th>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</th>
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
          return <span>{renderWithMathAndHighlights(children, mathSlots, highlightTerms)}</span>;
        }
        const isExternal = /^https?:\/\//i.test(safeHref);
        return (
          <a
            href={safeHref}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer nofollow' : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            {renderWithMathAndHighlights(children, mathSlots, highlightTerms)}
          </a>
        );
      },
    }),
    [mathSlots, highlightTerms]
  );

  if (!protectedMarkdown.trim()) return null;

  return (
    <div className={className ? `cm-md ${className}` : 'cm-md'}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        urlTransform={sanitizeMarkdownUrl}
        components={components}
      >
        {protectedMarkdown}
      </ReactMarkdown>
    </div>
  );
});

export default CommonsMarkdown;
