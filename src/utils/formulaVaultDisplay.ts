import { BOARDLY_PLANS, type PlanTier } from '../lib/planTier';
import type { D1FormulaItemRow } from '../constants/formulaVaultSeed';

/**
 * Removes a redundant leading chapter number prefix from a chapter title
 * (e.g. "1 Number System", "01. Number System", "Chapter 1: Number System" -> "Number System")
 * so the chapter number is never rendered twice next to a chapter badge.
 */
export function stripLeadingChapterNumber(
  title?: string | null,
  chapterNo?: number | string | null
): string {
  const raw = String(title || '').trim();
  if (!raw) return '';

  const num = Number(chapterNo);
  if (Number.isFinite(num) && num > 0) {
    const escapedNum = String(Math.trunc(num));
    // Matches "1 Title", "01 Title", "01. Title", "1) Title", "1 - Title", "Chapter 1: Title"
    // Does NOT match ordinals like "1st Law" because the separator requires whitespace or punctuation.
    const exactPrefix = new RegExp(
      `^(?:chapter\\s+)?0*${escapedNum}(?:\\s*[.):–—-]\\s*|\\s+)`,
      'i'
    );
    const stripped = raw.replace(exactPrefix, '').trim();
    if (stripped) return stripped;
  }

  return raw;
}

/**
 * Formats a chapter number and title with the chapter number shown strictly once
 * (e.g. "01 Number System"), even if the raw title already started with the chapter number.
 */
export function formatChapterTitleWithNumber(
  chapterNo?: number | string | null,
  title?: string | null,
  options?: { padDigits?: number }
): string {
  const cleanTitle = stripLeadingChapterNumber(title, chapterNo);
  const num = Number(chapterNo);
  if (!Number.isFinite(num) || num <= 0) {
    return cleanTitle;
  }
  const padDigits = options?.padDigits ?? 2;
  const formattedNo =
    padDigits > 1 ? String(Math.trunc(num)).padStart(padDigits, '0') : String(Math.trunc(num));
  return cleanTitle ? `${formattedNo} ${cleanTitle}` : formattedNo;
}

/**
 * Splits a multi-clause LaTeX formula (such as equations separated by top-level
 * `, \qquad`, `, \quad`, `; \quad`, `\qquad`, or top-level `\\`) into individual
 * renderable segments so wide compound formulas can wrap neatly across lines instead
 * of clipping horizontally.
 *
 * Never splits inside `{...}` groups or `\begin{...}...\end{...}` environments
 * (such as `\begin{cases}...\end{cases}` or matrices).
 */
export function splitCompoundFormulaLatex(latex?: string | null): string[] {
  const raw = String(latex || '').trim();
  if (!raw) return [];

  const segments: string[] = [];
  let current = '';
  let braceDepth = 0;
  let envDepth = 0;
  let i = 0;

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) segments.push(trimmed);
    current = '';
  };

  while (i < raw.length) {
    const rest = raw.slice(i);

    if (rest.startsWith('\\begin{')) {
      const closeIdx = raw.indexOf('}', i + 7);
      if (closeIdx !== -1) {
        envDepth++;
        current += raw.slice(i, closeIdx + 1);
        i = closeIdx + 1;
        continue;
      }
    }

    if (rest.startsWith('\\end{')) {
      const closeIdx = raw.indexOf('}', i + 5);
      if (closeIdx !== -1) {
        envDepth = Math.max(0, envDepth - 1);
        current += raw.slice(i, closeIdx + 1);
        i = closeIdx + 1;
        continue;
      }
    }

    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length && (raw[i + 1] === '{' || raw[i + 1] === '}')) {
      current += raw.slice(i, i + 2);
      i += 2;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      current += ch;
      i++;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      current += ch;
      i++;
      continue;
    }

    if (braceDepth === 0 && envDepth === 0) {
      // Split on top-level `, \qquad`, `, \quad`, `; \qquad`, `; \quad`
      const punctSpacerMatch = rest.match(/^([,;])\s*\\q?quad(?![a-zA-Z])\s*/);
      if (punctSpacerMatch) {
        current += punctSpacerMatch[1];
        pushCurrent();
        i += punctSpacerMatch[0].length;
        continue;
      }

      // Split on top-level `\qquad`
      const qquadMatch = rest.match(/^\\qquad(?![a-zA-Z])\s*/);
      if (qquadMatch) {
        pushCurrent();
        i += qquadMatch[0].length;
        continue;
      }

      // Split on top-level explicit LaTeX line break `\\` (outside environments)
      const lineBreakMatch = rest.match(/^\\\\(?:\s*\[[^\]]*\])?\s*/);
      if (lineBreakMatch) {
        pushCurrent();
        i += lineBreakMatch[0].length;
        continue;
      }
    }

    current += ch;
    i++;
  }

  pushCurrent();
  return segments.length > 0 ? segments : [raw];
}

/**
 * Builds a deterministic, deduplicated, sorted pager pool for the enlarged formula dialog
 * and guarantees the target formula is present in the pool so Previous/Next navigation works.
 */
export function buildEnlargedFormulaPool<T extends Pick<D1FormulaItemRow, 'id' | 'formula_no' | 'sort_order'>>(
  targetFormula: T,
  candidates: readonly T[]
): T[] {
  const byId = new Map<string, T>();
  for (const item of candidates) {
    if (item && item.id) {
      byId.set(item.id, item);
    }
  }
  if (!byId.has(targetFormula.id)) {
    byId.set(targetFormula.id, targetFormula);
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      Number(a.formula_no || 0) - Number(b.formula_no || 0) ||
      Number(a.sort_order || 0) - Number(b.sort_order || 0)
  );
}

// ── Formula Vault Hierarchy, Topic Accents & Plan-Based PDF Quota Helpers ─────

export const FORMULA_TOPIC_PALETTE = [
  '#7c3aed',
  '#2b6af6',
  '#e8710a',
  '#0f8a5f',
  '#c2185b',
] as const;

/**
 * Deterministic accent colour for a topic or subject name, matching the Boardly Formulas palette.
 */
export function getFormulaTopicAccent(label?: string | null): string {
  const raw = String(label || '').trim();
  if (!raw) return FORMULA_TOPIC_PALETTE[0];
  let sum = 0;
  for (let i = 0; i < raw.length; i++) {
    sum += raw.charCodeAt(i);
  }
  return FORMULA_TOPIC_PALETTE[sum % FORMULA_TOPIC_PALETTE.length];
}

export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = String(hex || '#7c3aed').replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(124, 58, 237, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Parses pipe-separated tag strings (e.g. "division|remainder" or "#hcf | #lcm")
 * into clean lowercase/trimmed search labels without leading '#'.
 * Tags are optional search labels only — never used for grouping.
 */
export function parseFormulaTags(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split('|');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const cleaned = String(item || '')
      .trim()
      .replace(/^#+/, '')
      .trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export interface NormalizedFormulaRecord {
  id: string;
  category_id: string;
  chapter_id: string;
  subject: string;
  chapter: string;
  chapter_no: number;
  topic: string;
  subtopic: string;
  title: string;
  formula_latex: string;
  plain_text: string;
  note: string;
  tags: string[];
  order: number;
  formula_no: number;
  sort_order: number;
  raw: D1FormulaItemRow;
}

/**
 * Normalizes any D1 formula item into the canonical hierarchy:
 * subject > chapter > topic > subtopic.
 * Existing rows without explicit topic/subtopic gracefully fall back to chapter title / "General".
 */
export function normalizeFormulaRecord(
  item: D1FormulaItemRow & {
    category_name?: string;
    chapter_title?: string;
    chapter_no?: number;
  },
  context?: {
    subjectName?: string;
    chapterTitle?: string;
    chapterNo?: number;
  }
): NormalizedFormulaRecord {
  const chapterNo = Number(context?.chapterNo ?? item.chapter_no ?? 1) || 1;
  const subject = String(context?.subjectName || item.category_name || 'Formulas').trim();
  const rawChapter = String(context?.chapterTitle || item.chapter_title || 'General').trim();
  const chapter = stripLeadingChapterNumber(rawChapter, chapterNo) || rawChapter || 'General';
  const explicitTopic = String(item.topic || '').trim();
  const topic = explicitTopic || chapter;
  const subtopic = String(item.subtopic || '').trim() || 'General';
  const formulaNo = Number(item.formula_no || 0) || 1;
  const sortOrder = Number(item.sort_order || 0) || formulaNo;
  const title = String(item.title || '').trim() || `Formula #${formulaNo}`;
  const tags = parseFormulaTags(item.tags);

  return {
    id: item.id,
    category_id: item.category_id,
    chapter_id: item.chapter_id,
    subject,
    chapter,
    chapter_no: chapterNo,
    topic,
    subtopic,
    title,
    formula_latex: String(item.formula_latex || '').trim(),
    plain_text: String(item.plain_text || item.formula_plain || '').trim(),
    note: String(item.note || '').trim(),
    tags,
    order: sortOrder > 0 ? sortOrder : formulaNo,
    formula_no: formulaNo,
    sort_order: sortOrder,
    raw: item,
  };
}

export function sortNormalizedFormulas(
  a: Pick<NormalizedFormulaRecord, 'subject' | 'chapter' | 'topic' | 'subtopic' | 'order' | 'formula_no'>,
  b: Pick<NormalizedFormulaRecord, 'subject' | 'chapter' | 'topic' | 'subtopic' | 'order' | 'formula_no'>
): number {
  return (
    a.subject.localeCompare(b.subject) ||
    a.chapter.localeCompare(b.chapter) ||
    a.topic.localeCompare(b.topic) ||
    a.subtopic.localeCompare(b.subtopic) ||
    (a.order - b.order) ||
    (a.formula_no - b.formula_no)
  );
}

export type FormulaPdfPlanTier = PlanTier;

export const FORMULA_PDF_HOURLY_LIMITS: Record<FormulaPdfPlanTier, number> = {
  free: BOARDLY_PLANS.free.limits.pdfDownloadsPerHour,
  pro: BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour,
  plus: BOARDLY_PLANS.plus.limits.pdfDownloadsPerHour,
  max: BOARDLY_PLANS.max.limits.pdfDownloadsPerHour,
};

export const FORMULA_PDF_WINDOW_MS = 60 * 60 * 1000;

export interface FormulaPdfQuotaStatus {
  planTier: FormulaPdfPlanTier;
  limit: number;
  used: number;
  left: number;
  nextInMin: number;
  activeTimestamps: number[];
}

export function computePdfQuotaStatus(
  planTier: FormulaPdfPlanTier,
  timestamps: readonly number[],
  nowMs: number = Date.now()
): FormulaPdfQuotaStatus {
  const active = timestamps
    .filter((t) => Number.isFinite(t) && nowMs - t < FORMULA_PDF_WINDOW_MS && t <= nowMs + 60_000)
    .sort((a, b) => a - b);
  const limit = FORMULA_PDF_HOURLY_LIMITS[planTier] ?? 0;
  const used = active.length;
  const left = Math.max(0, limit - used);
  const nextInMin =
    limit > 0 && left === 0 && active.length > 0
      ? Math.max(1, Math.ceil((active[0] + FORMULA_PDF_WINDOW_MS - nowMs) / 60_000))
      : 0;
  return {
    planTier,
    limit,
    used,
    left,
    nextInMin,
    activeTimestamps: active,
  };
}

export function formatPdfQuotaText(quota: FormulaPdfQuotaStatus): string {
  if (quota.limit === 0) {
    return 'PDF downloads require Pro, Plus, or Max';
  }
  const plural = quota.limit > 1 ? 's' : '';
  const suffix = quota.nextInMin > 0 ? ` · next in ${quota.nextInMin} min` : '';
  return `${quota.left} of ${quota.limit} PDF download${plural} left this hour${suffix}`;
}

