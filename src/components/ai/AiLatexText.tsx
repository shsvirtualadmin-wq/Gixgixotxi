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

function renderKatexSafe(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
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

export interface AiLatexTextProps {
  text: string;
  className?: string;
}

/**
 * Zero-flash LaTeX renderer for Boardly AI.
 * - Imports KaTeX synchronously inside the lazy-loaded Boardly AI bundle so math
 *   typesets on the very first paint with ZERO flash of raw `$...$`.
 * - Keeps a 3-second fail-safe reveal guard in case any deferred font/render is pending.
 */
export const AiLatexText: React.FC<AiLatexTextProps> = React.memo(({ text, className = '' }) => {
  const [revealed, setRevealed] = useState(true);

  const rendered = useMemo(() => {
    const segments = tokenizeLatex(text || '');
    return segments.map((seg, idx) => {
      if (seg.kind === 'text') {
        return (
          <React.Fragment key={`t-${idx}`}>
            {renderInlineFormatting(seg.value, `f-${idx}`)}
          </React.Fragment>
        );
      }
      const isDisplay = seg.kind === 'display-math';
      const html = renderKatexSafe(seg.value, isDisplay);
      if (!html) {
        return <React.Fragment key={`fb-${idx}`}>{seg.value}</React.Fragment>;
      }
      if (isDisplay) {
        return (
          <span
            key={`dm-${idx}`}
            dir="ltr"
            className="bai-math-display"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
      return (
        <span
          key={`im-${idx}`}
          dir="ltr"
          className="bai-math-inline"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    });
  }, [text]);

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
});

AiLatexText.displayName = 'AiLatexText';
