import React, { useEffect, useMemo, useState } from 'react';
import type katexType from 'katex';
import { ensureKatexLoaded } from '@/components/ui/MathText';
import { normalizeLatexThousandsCommas } from '@/lib/math';

type KatexModule = typeof katexType;

const MATH_DETECT_RE = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/;
const MATH_TOKEN_RE =
  /(?:\\\$)|(?:\$\$([\s\S]+?)\$\$)|(?:\\\[([\s\S]+?)\\\])|(?:\$([^$\n]+?)\$)|(?:\\\(([\s\S]+?)\\\))/g;

let cachedKatex: KatexModule | null = null;
const katexHtmlCache = new Map<string, string>();

if (typeof window !== 'undefined') {
  void ensureKatexLoaded().then((mod) => {
    if (mod) cachedKatex = mod;
  });
}

function renderKatexCached(katex: KatexModule, expr: string, displayMode: boolean): string {
  const normalized = normalizeLatexThousandsCommas(expr.trim());
  const cacheKey = `${displayMode ? 'D' : 'I'}:${normalized}`;
  const hit = katexHtmlCache.get(cacheKey);
  if (hit !== undefined) return hit;

  try {
    const html = katex.renderToString(normalized, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'htmlAndMathml',
    });
    if (katexHtmlCache.size > 400) {
      katexHtmlCache.clear();
    }
    katexHtmlCache.set(cacheKey, html);
    return html;
  } catch {
    return normalized;
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlighted(text: string, query?: string): React.ReactNode {
  const clean = (query || '').trim();
  if (!clean || !text) return text;
  try {
    const re = new RegExp(`(${escapeRegExp(clean)})`, 'gi');
    const parts = text.split(re);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark key={idx} data-msg-hit="1">
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  } catch {
    return text;
  }
}

interface ParsedSegment {
  kind: 'text' | 'math';
  content: string;
  display?: boolean;
}

function parseMathSegments(raw: string): ParsedSegment[] {
  const out: ParsedSegment[] = [];
  let lastIndex = 0;
  MATH_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MATH_TOKEN_RE.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      out.push({ kind: 'text', content: raw.slice(lastIndex, match.index) });
    }
    if (match[0] === '\\$') {
      out.push({ kind: 'text', content: '$' });
    } else if (match[1] !== undefined || match[2] !== undefined) {
      out.push({
        kind: 'math',
        content: match[1] ?? match[2] ?? '',
        display: true,
      });
    } else {
      out.push({
        kind: 'math',
        content: match[3] ?? match[4] ?? '',
        display: false,
      });
    }
    lastIndex = MATH_TOKEN_RE.lastIndex;
  }

  if (lastIndex < raw.length) {
    out.push({ kind: 'text', content: raw.slice(lastIndex) });
  }
  return out;
}

interface ChatMathTextProps {
  text: string;
  searchQuery?: string;
}

/**
 * Zero-flash LaTeX renderer for chat messages.
 * Elements with `$...$` / `$$...$$` remain hidden via `.msg-mjp` until KaTeX resolves
 * (with a 3-second fail-safe reveal), so raw LaTeX source never flashes on screen.
 */
export const ChatMathText: React.FC<ChatMathTextProps> = ({ text, searchQuery }) => {
  const safeText = String(text ?? '');
  const hasMath = useMemo(() => MATH_DETECT_RE.test(safeText), [safeText]);

  const [katexMod, setKatexMod] = useState<KatexModule | null>(() => cachedKatex);
  const [failSafeRevealed, setFailSafeRevealed] = useState(false);

  useEffect(() => {
    if (!hasMath || katexMod) return;
    let active = true;

    void ensureKatexLoaded().then((mod) => {
      if (mod) {
        cachedKatex = mod;
        if (active) setKatexMod(mod);
      }
    });

    const failSafe = window.setTimeout(() => {
      if (active) setFailSafeRevealed(true);
    }, 3000);

    return () => {
      active = false;
      window.clearTimeout(failSafe);
    };
  }, [hasMath, katexMod]);

  const segments = useMemo(() => {
    if (!hasMath) return null;
    return parseMathSegments(safeText);
  }, [safeText, hasMath]);

  if (!hasMath || !segments) {
    return <>{renderHighlighted(safeText, searchQuery)}</>;
  }

  const isPending = !katexMod && !failSafeRevealed;

  return (
    <span className={isPending ? 'msg-mjp' : 'msg-mjd'}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return (
            <React.Fragment key={idx}>
              {renderHighlighted(seg.content, searchQuery)}
            </React.Fragment>
          );
        }
        if (!katexMod) {
          return <span key={idx}>{seg.content}</span>;
        }
        const html = renderKatexCached(katexMod, seg.content, Boolean(seg.display));
        return (
          <span
            key={idx}
            style={
              seg.display
                ? { display: 'block', margin: '4px 0', overflowX: 'auto' }
                : { display: 'inline-block', verticalAlign: 'baseline' }
            }
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};
