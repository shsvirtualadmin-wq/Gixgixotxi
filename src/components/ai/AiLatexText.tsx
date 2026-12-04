import React, { useEffect, useMemo, useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { convertAsciiMathToLatex } from '@/lib/math';

interface MathSegment {
  kind: 'text' | 'inline-math' | 'display-math';
  value: string;
}

const MATH_TOKEN_RE =
  /(?:\\\$)|(?:\$\$([\s\S]+?)\$\$)|(?:\\\[([\s\S]+?)\\\])|(?:\$([^$\n]+?)\$)|(?:\\\(([\s\S]+?)\\\))/g;

function tokenizeLatex(raw: string): MathSegment[] {
  if (!raw) return [];
  const normalized = convertAsciiMathToLatex(raw);
  const out: MathSegment[] = [];
  let last = 0;
  MATH_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = MATH_TOKEN_RE.exec(normalized)) !== null) {
    if (m.index > last) {
      out.push({
        kind: 'text',
        value: normalized.slice(last, m.index).replace(/\\\$/g, '$'),
      });
    }
    if (m[0] === '\\$') {
      out.push({ kind: 'text', value: '$' });
    } else if (m[1] !== undefined || m[2] !== undefined) {
      out.push({ kind: 'display-math', value: (m[1] ?? m[2] ?? '').trim() });
    } else if (m[3] !== undefined || m[4] !== undefined) {
      const inner = (m[3] ?? m[4] ?? '').trim();
      // Keep plain currency like $50 untouched
      if (/^\d+(?:,\d{3})*(?:\.\d+)?$/.test(inner) && m[3] !== undefined) {
        out.push({ kind: 'text', value: m[0] });
      } else {
        out.push({ kind: 'inline-math', value: inner });
      }
    }
    last = MATH_TOKEN_RE.lastIndex;
  }

  if (last < normalized.length) {
    out.push({
      kind: 'text',
      value: normalized.slice(last).replace(/\\\$/g, '$'),
    });
  }

  return out;
}

function renderInlineFormatting(text: string, prefix: string): React.ReactNode[] {
  if (!text) return [];
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    const key = `${prefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={key}
          style={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '0.9em',
            padding: '1px 5px',
            borderRadius: '6px',
            background: 'var(--in)',
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

function expandChemMacrosForKatex(tex: string): string {
  if (!tex.includes('\\ce{')) return tex;
  return tex.replace(/\\ce\{([^{}]+)\}/g, (_m, inner: string) => {
    const converted = inner
      .replace(/<=>|<->/g, ' \\rightleftharpoons ')
      .replace(/->/g, ' \\rightarrow ')
      .replace(/<-/g, ' \\leftarrow ')
      .replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}')
      .replace(/\^([0-9]*[+-])/g, '^{$1}');
    return `\\mathrm{${converted}}`;
  });
}

function renderKatexSafe(tex: string, displayMode: boolean): string {
  try {
    const safeTex = expandChemMacrosForKatex(tex);
    return katex.renderToString(safeTex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'htmlAndMathml',
      maxSize: 20,
      maxExpand: 1000,
    });
  } catch {
    return '';
  }
}

function renderInlineLatexAndFormatting(raw: string, keyPrefix: string): React.ReactNode[] {
  const segments = tokenizeLatex(raw || '');
  return segments.map((seg, idx) => {
    if (seg.kind === 'text') {
      return (
        <React.Fragment key={`${keyPrefix}-t-${idx}`}>
          {renderInlineFormatting(seg.value, `${keyPrefix}-f-${idx}`)}
        </React.Fragment>
      );
    }
    const isDisplay = seg.kind === 'display-math';
    const html = renderKatexSafe(seg.value, isDisplay);
    if (!html) {
      return <React.Fragment key={`${keyPrefix}-fb-${idx}`}>{seg.value}</React.Fragment>;
    }
    if (isDisplay) {
      return (
        <span
          key={`${keyPrefix}-dm-${idx}`}
          dir="ltr"
          className="bai-math-display"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }
    return (
      <span
        key={`${keyPrefix}-im-${idx}`}
        dir="ltr"
        className="bai-math-inline"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  });
}

function renderMarkdownBlocks(raw: string): React.ReactNode {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let paraLines: string[] = [];

  const flushParagraph = (idx: number) => {
    if (paraLines.length === 0) return;
    const textBlock = paraLines.join(' ').trim();
    paraLines = [];
    if (!textBlock) return;
    blocks.push(
      <span key={`p-${idx}`} style={{ display: 'block', marginTop: blocks.length > 0 ? 6 : 0 }}>
        {renderInlineLatexAndFormatting(textBlock, `p-${idx}`)}
      </span>
    );
  };

  const flushList = (idx: number) => {
    if (listItems.length === 0) return;
    const items = listItems;
    listItems = [];
    blocks.push(
      <ul
        key={`ul-${idx}`}
        style={{
          margin: blocks.length > 0 ? '6px 0 0 0' : '0',
          paddingLeft: 18,
          listStyleType: 'disc',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        {items.map((item, j) => (
          <li key={`li-${idx}-${j}`}>
            {renderInlineLatexAndFormatting(item, `li-${idx}-${j}`)}
          </li>
        ))}
      </ul>
    );
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph(idx);
      flushList(idx);
      return;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushParagraph(idx);
      flushList(idx);
      blocks.push(
        <strong
          key={`h-${idx}`}
          style={{
            display: 'block',
            marginTop: blocks.length > 0 ? 8 : 0,
            fontWeight: 700,
          }}
        >
          {renderInlineLatexAndFormatting(headingMatch[1].trim(), `h-${idx}`)}
        </strong>
      );
      return;
    }

    const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph(idx);
      listItems.push(bulletMatch[1].trim());
      return;
    }

    flushList(idx);
    paraLines.push(trimmed);
  });

  flushParagraph(lines.length);
  flushList(lines.length);

  return blocks.length > 0 ? blocks : renderInlineLatexAndFormatting(raw, 'inline');
}

export interface AiLatexTextProps {
  text: string;
  className?: string;
  markdown?: boolean;
}

/**
 * Zero-flash LaTeX & Markdown renderer for Boardly AI.
 * - Imports KaTeX synchronously inside the lazy-loaded Boardly AI bundle so math
 *   typesets on the very first paint with ZERO flash of raw `$...$`.
 * - Supports inline/display math, safe `\ce{...}` chemistry notation, bold/italic/code,
 *   and structured markdown blocks (headings, bullet lists, multi-line steps).
 */
export const AiLatexText: React.FC<AiLatexTextProps> = React.memo(
  ({ text, className = '', markdown = false }) => {
    const [revealed, setRevealed] = useState(true);

    const rendered = useMemo(() => {
      const safe = text || '';
      const hasBlockSyntax =
        markdown &&
        (safe.includes('\n') || /^#{1,4}\s+/m.test(safe) || /^(?:[-*•])\s+/m.test(safe));
      if (hasBlockSyntax) {
        return renderMarkdownBlocks(safe);
      }
      return renderInlineLatexAndFormatting(safe, 'in');
    }, [text, markdown]);

    useEffect(() => {
      if (revealed) return;
      const t = window.setTimeout(() => setRevealed(true), 3000);
      return () => window.clearTimeout(t);
    }, [revealed]);

    return (
      <span className={`bai-math-wrap ${revealed ? '' : 'pending'} ${className}`.trim()}>
        {rendered}
      </span>
    );
  }
);

AiLatexText.displayName = 'AiLatexText';
