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

// Kick off KaTeX loading eagerly when this module is imported by Commons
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
    if (katexHtmlCache.size > 600) {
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

function renderHighlightedText(text: string, highlightTerms?: string[]): React.ReactNode {
  if (!highlightTerms || highlightTerms.length === 0 || !text) {
    return text;
  }
  const clean = highlightTerms.filter((t) => t.trim().length > 0);
  if (clean.length === 0) return text;
  try {
    const re = new RegExp(`(${clean.map(escapeRegExp).join('|')})`, 'giu');
    const parts = text.split(re);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? <mark key={idx}>{part}</mark> : <React.Fragment key={idx}>{part}</React.Fragment>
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

/**
 * Extracts a leading/standalone display formula block (`$$...$$`) from body text
 * so post cards can render the signature subject-styled formula box cleanly.
 */
export function extractDisplayFormula(raw: string): {
  bodyWithoutBox: string;
  formulaBox: string | null;
} {
  const text = String(raw || '');
  const match = text.match(/\$\$([\s\S]+?)\$\$/);
  if (!match) {
    return { bodyWithoutBox: text, formulaBox: null };
  }
  const formulaBox = match[0].trim();
  const bodyWithoutBox = text
    .replace(match[0], '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { bodyWithoutBox, formulaBox };
}

interface CommonsMathTextProps {
  text: string;
  highlightTerms?: string[];
  className?: string;
  /** Disable hiding while loading (used for live composer preview while typing) */
  livePreview?: boolean;
}

/**
 * Zero-flash LaTeX renderer for Boardly Commons.
 * Any element containing `$...$` or `$$...$$` is marked `.cm-mjp` (`visibility: hidden`)
 * until KaTeX is ready (with a 3-second fail-safe reveal), and once KaTeX is loaded it
 * renders synchronously on the very first React render so raw `$...$` code never flashes.
 */
export const CommonsMathText: React.FC<CommonsMathTextProps> = ({
  text,
  highlightTerms,
  className = '',
  livePreview = false,
}) => {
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

    // 3-second fail-safe so text can never remain permanently hidden if KaTeX fails to load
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
    return (
      <span className={className}>
        {renderHighlightedText(safeText, highlightTerms)}
      </span>
    );
  }

  const isPending = !katexMod && !failSafeRevealed && !livePreview;

  return (
    <span className={`${className} ${isPending ? 'cm-mjp' : 'cm-mjd'}`.trim()}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return (
            <React.Fragment key={idx}>
              {renderHighlightedText(seg.content, highlightTerms)}
            </React.Fragment>
          );
        }
        if (!katexMod) {
          // Hidden via .cm-mjp until KaTeX resolves (or revealed after 3s fail-safe / livePreview)
          return <span key={idx}>{seg.content}</span>;
        }
        const html = renderKatexCached(katexMod, seg.content, Boolean(seg.display));
        return (
          <span
            key={idx}
            className={seg.display ? 'block my-1 overflow-x-auto' : 'inline-block align-baseline'}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};
