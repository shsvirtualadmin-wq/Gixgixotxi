import {
  D1FormulaCategoryRow,
  D1FormulaChapterRow,
  D1FormulaItemRow,
  D1FormulaReportRow,
  D1FormulaImportLogRow,
  FORMULA_VAULT_CATEGORIES_SEED,
  FORMULA_VAULT_CHAPTERS_SEED,
  FORMULA_VAULT_ITEMS_SEED,
} from '../constants/formulaVaultSeed';
import { auth } from '../lib/firebase';
import { validateMath } from '../lib/math';
import { BOARDLY_PLANS, normalizePlanTier, type PlanTier } from '../lib/planTier';

export interface FormulaOfTheDayItem extends D1FormulaItemRow {
  chapter_title: string;
  chapter_no: number;
  category_name: string;
}

export interface FormulaVaultOverviewResponse {
  categories: D1FormulaCategoryRow[];
  chapters: D1FormulaChapterRow[];
  formulaOfTheDay: FormulaOfTheDayItem | null;
  bookmarkedIds: string[];
  isGuest: boolean;
}

export interface FormulaChapterDetailResponse {
  chapter: D1FormulaChapterRow;
  category: D1FormulaCategoryRow | null;
  formulas: D1FormulaItemRow[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface FormulaSearchResponse {
  query: string;
  chapters: D1FormulaChapterRow[];
  formulas: Array<
    D1FormulaItemRow & {
      chapter_title?: string;
      chapter_no?: number;
      category_name?: string;
    }
  >;
}

export interface FormulaBankHealthData {
  ok: boolean;
  totalCategories: number;
  totalChapters: number;
  totalFormulas: number;
  liveFormulas: number;
  draftFormulas: number;
  brokenFormulasCount: number;
  emptyChaptersCount: number;
  duplicateFormulasCount: number;
  duplicateChaptersCount: number;
  openReportsCount: number;
  brokenFormulas: Array<
    D1FormulaItemRow & {
      error: string;
      chapter_title: string;
      category_name: string;
    }
  >;
  emptyChapters: Array<
    D1FormulaChapterRow & {
      category_name: string;
    }
  >;
  duplicateFormulas: Array<{
    formula: D1FormulaItemRow;
    duplicateOfId: string;
    reason: string;
    chapter_title: string;
    category_name: string;
  }>;
  duplicateChapters: Array<{
    chapter: D1FormulaChapterRow;
    duplicateOfId?: string;
    reason: string;
    category_name: string;
  }>;
}

export interface FormulaItemEnriched extends D1FormulaItemRow {
  chapter_title?: string;
  chapter_no?: number;
  category_name?: string;
}

export interface FormulaPdfQuotaApiResponse {
  planTier: PlanTier;
  limit: number;
  used: number;
  left: number;
  nextInMin: number;
  timestamps: number[];
  windowMs: number;
}

const LOCAL_PDF_DOWNLOADS_PREFIX = 'boardly_pdf_downloads_v1:';
const PDF_WINDOW_MS = 60 * 60 * 1000;

export function getLocalPdfDownloadTimestamps(uid?: string | null, nowMs: number = Date.now()): number[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_PDF_DOWNLOADS_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(Number)
      .filter((t) => Number.isFinite(t) && nowMs - t < PDF_WINDOW_MS && t <= nowMs + 60_000)
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

export function mergeAndStorePdfDownloadTimestamps(
  uid: string | null | undefined,
  timestamps: readonly number[],
  nowMs: number = Date.now()
): number[] {
  const existing = getLocalPdfDownloadTimestamps(uid, nowMs);
  const merged = Array.from(new Set([...existing, ...timestamps.map(Number)]))
    .filter((t) => Number.isFinite(t) && nowMs - t < PDF_WINDOW_MS && t <= nowMs + 60_000)
    .sort((a, b) => a - b);
  if (uid && typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${LOCAL_PDF_DOWNLOADS_PREFIX}${uid}`, JSON.stringify(merged));
    } catch {
      // ignore storage errors
    }
  }
  return merged;
}

export function recordLocalPdfDownloadTimestamp(
  uid: string | null | undefined,
  nowMs: number = Date.now()
): number[] {
  return mergeAndStorePdfDownloadTimestamps(uid, [nowMs], nowMs);
}

export interface ParsedFormulaImportRow {
  rowNumber: number;
  subject: string;
  category: string;
  chapter_no: number;
  chapter: string;
  topic: string;
  subtopic: string;
  subtopics: string;
  formula_no: number;
  order: number;
  title: string;
  formula_latex: string;
  note: string;
  tags: string;
  isValid: boolean;
  isDuplicate: boolean;
  error?: string;
  duplicateReason?: string;
}

export interface FormulaImportRowError {
  rowNumber: number;
  reason: string;
}

export interface FormulaChunkImportProgress {
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  processedRows: number;
  totalRows: number;
  currentChunkIndex: number;
  totalChunks: number;
  errors: FormulaImportRowError[];
  failedChunkIndex?: number | null;
  failedChunkMessage?: string | null;
}

async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra || {}),
  };
  try {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Guest fallback
  }
  return headers;
}

// ── In-memory caches for instant navigation & zero flicker ────────────────────
let cachedOverview: FormulaVaultOverviewResponse | null = null;
let cachedOverviewAt = 0;
const chapterFormulaCache = new Map<string, FormulaChapterDetailResponse>();
const itemsListCache = new Map<string, { items: FormulaItemEnriched[]; at: number }>();

export function invalidateFormulaVaultCache(chapterId?: string): void {
  cachedOverview = null;
  cachedOverviewAt = 0;
  itemsListCache.clear();
  if (chapterId) {
    chapterFormulaCache.delete(`${chapterId}:0`);
    chapterFormulaCache.delete(`${chapterId}:1`);
  } else {
    chapterFormulaCache.clear();
  }
}

export async function fetchFormulaVaultOverview(options?: {
  includeDrafts?: boolean;
  forceRefresh?: boolean;
}): Promise<FormulaVaultOverviewResponse> {
  const includeDrafts = Boolean(options?.includeDrafts);
  const now = Date.now();
  if (!includeDrafts && !options?.forceRefresh && cachedOverview && now - cachedOverviewAt < 45_000) {
    return cachedOverview;
  }

  try {
    const headers = await getAuthHeaders();
    const qs = includeDrafts ? '?include_drafts=1' : '';
    const res = await fetch(`/api/formulas/overview${qs}`, { headers });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success) {
        const sortedChapters = (
          Array.isArray(data.chapters) ? [...data.chapters] : [...FORMULA_VAULT_CHAPTERS_SEED]
        ).sort(
          (a, b) =>
            Number(a.chapter_no || 0) - Number(b.chapter_no || 0) ||
            Number(a.sort_order || 0) - Number(b.sort_order || 0)
        );
        const result: FormulaVaultOverviewResponse = {
          categories: Array.isArray(data.categories) ? data.categories : FORMULA_VAULT_CATEGORIES_SEED,
          chapters: sortedChapters,
          formulaOfTheDay: data.formulaOfTheDay || null,
          bookmarkedIds: Array.isArray(data.bookmarkedIds) ? data.bookmarkedIds : [],
          isGuest: Boolean(data.isGuest),
        };
        if (!includeDrafts) {
          cachedOverview = result;
          cachedOverviewAt = now;
        }
        return result;
      }
    }
  } catch {
    // Fallback to local seed
  }

  const featured = FORMULA_VAULT_ITEMS_SEED.filter((f) => f.is_featured === 1);
  const fotd = featured[0] || FORMULA_VAULT_ITEMS_SEED[0] || null;
  const fotdCh = fotd ? FORMULA_VAULT_CHAPTERS_SEED.find((c) => c.id === fotd.chapter_id) : null;
  const fotdCat = fotd ? FORMULA_VAULT_CATEGORIES_SEED.find((c) => c.id === fotd.category_id) : null;

  return {
    categories: FORMULA_VAULT_CATEGORIES_SEED,
    chapters: FORMULA_VAULT_CHAPTERS_SEED,
    formulaOfTheDay: fotd
      ? {
          ...fotd,
          chapter_title: fotdCh?.title || '',
          chapter_no: fotdCh?.chapter_no || 1,
          category_name: fotdCat?.name || '',
        }
      : null,
    bookmarkedIds: [],
    isGuest: !auth?.currentUser,
  };
}

export async function fetchChapterFormulas(
  chapterId: string,
  options?: { includeDrafts?: boolean; forceRefresh?: boolean }
): Promise<FormulaChapterDetailResponse> {
  const includeDrafts = Boolean(options?.includeDrafts);
  const cacheKey = `${chapterId}:${includeDrafts ? '1' : '0'}`;
  if (!options?.forceRefresh && chapterFormulaCache.has(cacheKey)) {
    return chapterFormulaCache.get(cacheKey)!;
  }

  try {
    const headers = await getAuthHeaders();
    const qs = includeDrafts ? '?include_drafts=1&page_size=200' : '?page_size=200';
    const res = await fetch(`/api/formulas/chapters/${encodeURIComponent(chapterId)}${qs}`, {
      headers,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && data.chapter) {
        const sortedFormulas = (Array.isArray(data.formulas) ? [...data.formulas] : []).sort(
          (a, b) =>
            Number(a.formula_no || 0) - Number(b.formula_no || 0) ||
            Number(a.sort_order || 0) - Number(b.sort_order || 0)
        );
        const result: FormulaChapterDetailResponse = {
          chapter: data.chapter,
          category: data.category || null,
          formulas: sortedFormulas,
          total: Number(data.total || 0),
          page: Number(data.page || 1),
          pageSize: Number(data.pageSize || 200),
          hasMore: Boolean(data.hasMore),
        };
        chapterFormulaCache.set(cacheKey, result);
        return result;
      }
    }
  } catch {
    // Fallback to seed
  }

  const ch =
    FORMULA_VAULT_CHAPTERS_SEED.find((c) => c.id === chapterId || c.slug === chapterId) ||
    FORMULA_VAULT_CHAPTERS_SEED[0];
  const cat = FORMULA_VAULT_CATEGORIES_SEED.find((c) => c.id === ch?.category_id) || null;
  const items = FORMULA_VAULT_ITEMS_SEED.filter((f) => f.chapter_id === ch?.id);
  const fallback: FormulaChapterDetailResponse = {
    chapter: ch,
    category: cat,
    formulas: items,
    total: items.length,
    page: 1,
    pageSize: 200,
    hasMore: false,
  };
  chapterFormulaCache.set(cacheKey, fallback);
  return fallback;
}

export async function fetchFormulaItems(options?: {
  categoryId?: string;
  includeDrafts?: boolean;
  forceRefresh?: boolean;
}): Promise<FormulaItemEnriched[]> {
  const categoryId = String(options?.categoryId || '').trim();
  const includeDrafts = Boolean(options?.includeDrafts);
  const cacheKey = `${includeDrafts ? 'd' : 'l'}:${categoryId || 'all'}`;
  const now = Date.now();
  const cached = itemsListCache.get(cacheKey);
  if (!includeDrafts && !options?.forceRefresh && cached && now - cached.at < 45_000) {
    return cached.items;
  }

  const headers = await getAuthHeaders();
  const params = new URLSearchParams();
  if (categoryId && categoryId !== 'all') params.set('category_id', categoryId);
  if (includeDrafts) params.set('include_drafts', '1');
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`/api/formulas/items${qs}`, { headers });
  if (!res.ok) {
    throw new Error(`Failed to load formulas (${res.status})`);
  }
  const data = await res.json();
  if (!data || !data.success) {
    throw new Error(data?.error || 'Failed to load formulas.');
  }
  const items: FormulaItemEnriched[] = Array.isArray(data.formulas) ? data.formulas : [];
  if (!includeDrafts) {
    itemsListCache.set(cacheKey, { items, at: now });
  }
  return items;
}

export async function fetchFormulaPdfQuota(
  clientPlanTier?: PlanTier
): Promise<FormulaPdfQuotaApiResponse> {
  const uid = auth.currentUser?.uid || null;
  const nowMs = Date.now();
  const localTimestamps = getLocalPdfDownloadTimestamps(uid, nowMs);
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/pdf-quota', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    const fallbackTier: PlanTier = clientPlanTier ? normalizePlanTier(clientPlanTier) : 'free';
    const limit = BOARDLY_PLANS[fallbackTier].limits.pdfDownloadsPerHour;
    const used = localTimestamps.length;
    const left = Math.max(0, limit - used);
    const nextInMin =
      limit > 0 && left === 0 && localTimestamps.length > 0
        ? Math.max(1, Math.ceil((localTimestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000))
        : 0;
    return {
      planTier: fallbackTier,
      limit,
      used,
      left,
      nextInMin,
      timestamps: localTimestamps,
      windowMs: PDF_WINDOW_MS,
    };
  }
  const serverTier = normalizePlanTier(data.planTier);
  const resolvedTier: PlanTier =
    clientPlanTier &&
    BOARDLY_PLANS[normalizePlanTier(clientPlanTier)].limits.pdfDownloadsPerHour >
      BOARDLY_PLANS[serverTier].limits.pdfDownloadsPerHour
      ? normalizePlanTier(clientPlanTier)
      : serverTier;
  const serverTimestamps = Array.isArray(data.timestamps)
    ? data.timestamps.map(Number).filter(Number.isFinite)
    : [];
  const mergedTimestamps = mergeAndStorePdfDownloadTimestamps(uid, serverTimestamps, nowMs);
  const limit = BOARDLY_PLANS[resolvedTier].limits.pdfDownloadsPerHour;
  const used = mergedTimestamps.length;
  const left = Math.max(0, limit - used);
  const nextInMin =
    limit > 0 && left === 0 && mergedTimestamps.length > 0
      ? Math.max(1, Math.ceil((mergedTimestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000))
      : 0;
  return {
    planTier: resolvedTier,
    limit,
    used,
    left,
    nextInMin,
    timestamps: mergedTimestamps,
    windowMs: Number(data.windowMs || PDF_WINDOW_MS),
  };
}

export async function consumeFormulaPdfQuota(payload: {
  scope: string;
  title: string;
  formula_count: number;
  planTier?: PlanTier;
}): Promise<FormulaPdfQuotaApiResponse> {
  const uid = auth.currentUser?.uid || null;
  const nowMs = Date.now();
  const clientTier = payload.planTier ? normalizePlanTier(payload.planTier) : undefined;
  if (clientTier) {
    const clientLimit = BOARDLY_PLANS[clientTier].limits.pdfDownloadsPerHour;
    const localTs = getLocalPdfDownloadTimestamps(uid, nowMs);
    if (clientLimit <= 0) {
      const err: any = new Error('PDF downloads require Pro, Plus, or Max.');
      err.code = 'PLAN_REQUIRED';
      err.quota = {
        planTier: clientTier,
        limit: 0,
        used: localTs.length,
        left: 0,
        nextInMin: 0,
        timestamps: localTs,
        windowMs: PDF_WINDOW_MS,
      };
      throw err;
    }
    if (localTs.length >= clientLimit) {
      const nextInMin = Math.max(1, Math.ceil((localTs[0] + PDF_WINDOW_MS - nowMs) / 60_000));
      const err: any = new Error(
        `Hourly PDF limit reached (${clientLimit}/hour). Next download in ${nextInMin} min.`
      );
      err.code = 'QUOTA_EXCEEDED';
      err.nextInMin = nextInMin;
      err.quota = {
        planTier: clientTier,
        limit: clientLimit,
        used: localTs.length,
        left: 0,
        nextInMin,
        timestamps: localTs,
        windowMs: PDF_WINDOW_MS,
      };
      throw err;
    }
  }

  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/pdf-quota/consume', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  const serverTier = normalizePlanTier(data?.planTier);
  const effectiveTier: PlanTier =
    clientTier &&
    BOARDLY_PLANS[clientTier].limits.pdfDownloadsPerHour >
      BOARDLY_PLANS[serverTier].limits.pdfDownloadsPerHour
      ? clientTier
      : serverTier;
  const effectiveLimit = BOARDLY_PLANS[effectiveTier].limits.pdfDownloadsPerHour;

  if (!res.ok || !data?.success) {
    // If legacy server rejected using older lower limits (e.g. Pro=1 or Plus=2) while user's
    // BOARDLY_PLANS limit (Pro=2, Plus=5, Max=10) still allows this download, honor BOARDLY_PLANS.
    const localTs = getLocalPdfDownloadTimestamps(uid, nowMs);
    if (
      res.status === 429 &&
      clientTier &&
      effectiveLimit > 0 &&
      localTs.length < effectiveLimit
    ) {
      const updatedTs = recordLocalPdfDownloadTimestamp(uid, nowMs);
      const left = Math.max(0, effectiveLimit - updatedTs.length);
      const nextInMin =
        left === 0 && updatedTs.length > 0
          ? Math.max(1, Math.ceil((updatedTs[0] + PDF_WINDOW_MS - nowMs) / 60_000))
          : 0;
      return {
        planTier: effectiveTier,
        limit: effectiveLimit,
        used: updatedTs.length,
        left,
        nextInMin,
        timestamps: updatedTs,
        windowMs: PDF_WINDOW_MS,
      };
    }

    const err: any = new Error(data?.error || 'Unable to authorize PDF download.');
    err.code =
      data?.code || (res.status === 429 ? 'QUOTA_EXCEEDED' : res.status === 403 ? 'PLAN_REQUIRED' : 'ERROR');
    err.nextInMin = Number(data?.nextInMin || 0);
    const ts = Array.isArray(data?.timestamps)
      ? mergeAndStorePdfDownloadTimestamps(uid, data.timestamps, nowMs)
      : localTs;
    err.quota = {
      planTier: effectiveTier,
      limit: effectiveLimit,
      used: ts.length,
      left: Math.max(0, effectiveLimit - ts.length),
      nextInMin: Number(data?.nextInMin || 0),
      timestamps: ts,
      windowMs: Number(data?.windowMs || PDF_WINDOW_MS),
    };
    throw err;
  }

  const serverTimestamps = Array.isArray(data.timestamps)
    ? data.timestamps.map(Number).filter(Number.isFinite)
    : [];
  const mergedTimestamps = mergeAndStorePdfDownloadTimestamps(
    uid,
    serverTimestamps.length > 0 ? serverTimestamps : [nowMs],
    nowMs
  );
  const used = mergedTimestamps.length;
  const left = Math.max(0, effectiveLimit - used);
  const nextInMin =
    effectiveLimit > 0 && left === 0 && mergedTimestamps.length > 0
      ? Math.max(1, Math.ceil((mergedTimestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000))
      : 0;
  return {
    planTier: effectiveTier,
    limit: effectiveLimit,
    used,
    left,
    nextInMin,
    timestamps: mergedTimestamps,
    windowMs: Number(data.windowMs || PDF_WINDOW_MS),
  };
}

export async function searchFormulaVault(
  query: string,
  categoryId?: string
): Promise<FormulaSearchResponse> {
  const normalizeSearchStr = (val: string): string =>
    String(val || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  const rawTrimmed = String(query || '').replace(/\s+/g, ' ').trim();
  const q = normalizeSearchStr(rawTrimmed);
  if (!q) {
    return { query: '', chapters: [], formulas: [] };
  }
  try {
    const headers = await getAuthHeaders();
    const params = new URLSearchParams({ q: rawTrimmed });
    if (categoryId && categoryId !== 'all') params.set('category_id', categoryId);
    const res = await fetch(`/api/formulas/search?${params.toString()}`, { headers });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success) {
        return {
          query: rawTrimmed,
          chapters: Array.isArray(data.chapters) ? data.chapters : [],
          formulas: Array.isArray(data.formulas) ? data.formulas : [],
        };
      }
    }
  } catch {
    // Local search fallback
  }

  const tokens = q.split(' ').filter(Boolean);
  const chapters = FORMULA_VAULT_CHAPTERS_SEED.filter((c) => {
    if (categoryId && categoryId !== 'all' && c.category_id !== categoryId) return false;
    const cat = FORMULA_VAULT_CATEGORIES_SEED.find((catItem) => catItem.id === c.category_id);
    const hay = normalizeSearchStr(`${c.chapter_no} ${c.title} ${cat?.name || ''} ${c.search_text}`);
    return tokens.every((t) => hay.includes(t));
  });
  const formulas = FORMULA_VAULT_ITEMS_SEED.filter((f) => {
    if (categoryId && categoryId !== 'all' && f.category_id !== categoryId) return false;
    const ch = FORMULA_VAULT_CHAPTERS_SEED.find((c) => c.id === f.chapter_id);
    const cat = FORMULA_VAULT_CATEGORIES_SEED.find((c) => c.id === f.category_id);
    const hay = normalizeSearchStr(
      `${f.formula_no} ${f.title} ${f.note} ${f.plain_text} ${f.formula_latex} ${ch?.chapter_no || ''} ${ch?.title || ''} ${cat?.name || ''}`
    );
    return tokens.every((t) => hay.includes(t));
  }).map((f) => {
    const ch = FORMULA_VAULT_CHAPTERS_SEED.find((c) => c.id === f.chapter_id);
    const cat = FORMULA_VAULT_CATEGORIES_SEED.find((c) => c.id === f.category_id);
    return {
      ...f,
      chapter_title: ch?.title || '',
      chapter_no: ch?.chapter_no || 1,
      category_name: cat?.name || '',
    };
  });

  return { query: rawTrimmed, chapters, formulas };
}

export async function toggleFormulaBookmark(formulaId: string): Promise<{
  bookmarked: boolean;
  bookmarkedIds: string[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/bookmarks/toggle', {
    method: 'POST',
    headers,
    body: JSON.stringify({ formula_id: formulaId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Sign in required to save bookmarks.');
  }
  if (cachedOverview) {
    cachedOverview = {
      ...cachedOverview,
      bookmarkedIds: Array.isArray(data.bookmarkedIds) ? data.bookmarkedIds : cachedOverview.bookmarkedIds,
    };
  }
  return {
    bookmarked: Boolean(data.bookmarked),
    bookmarkedIds: Array.isArray(data.bookmarkedIds) ? data.bookmarkedIds : [],
  };
}

export async function fetchBookmarkedFormulas(): Promise<
  Array<
    D1FormulaItemRow & {
      chapter_title?: string;
      chapter_no?: number;
      category_name?: string;
    }
  >
> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/bookmarks', { headers });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.bookmarks) ? data.bookmarks : [];
}

export async function requestChapterPdfSignedUrl(chapterId: string): Promise<{
  downloadUrl: string;
  r2Key: string;
  expiresAt: number;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/chapters/${encodeURIComponent(chapterId)}/pdf-url`, {
    method: 'POST',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err: any = new Error(data.error || 'Unable to generate chapter PDF.');
    err.requiresPro = Boolean(data.requiresPro || data.code === 'PRO_REQUIRED');
    err.requiresAuth = Boolean(data.requiresAuth || data.code === 'AUTH_REQUIRED');
    throw err;
  }
  return {
    downloadUrl: String(data.downloadUrl || data.signedUrl || ''),
    r2Key: String(data.r2Key || ''),
    expiresAt: Number(data.expiresAt || 0),
  };
}

export async function submitFormulaReport(params: {
  formulaId: string;
  reason: string;
  details: string;
}): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/reports', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      formula_id: params.formulaId,
      reason: params.reason,
      details: params.details,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to submit formula report.');
  }
  return String(data.reportId || '');
}

// ── Admin CRUD & Management ─────────────────────────────────────────────────

export async function createFormulaCategory(payload: {
  name: string;
  slug?: string;
  description?: string;
  icon?: string;
  guest_access?: boolean;
}): Promise<D1FormulaCategoryRow> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/categories', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to create category.');
  }
  invalidateFormulaVaultCache();
  return data.category;
}

export async function updateFormulaCategory(
  id: string,
  payload: Partial<{
    name: string;
    slug: string;
    description: string;
    icon: string;
    guest_access: boolean;
    is_active: boolean;
    sort_order: number;
  }>
): Promise<D1FormulaCategoryRow> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to update category.');
  }
  invalidateFormulaVaultCache();
  return data.category;
}

export async function reorderFormulaCategories(
  orderedIds: string[]
): Promise<D1FormulaCategoryRow[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/categories/reorder', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderedIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to reorder categories.');
  }
  invalidateFormulaVaultCache();
  return data.categories || [];
}

export async function deleteFormulaCategory(id: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to delete category.');
  }
  invalidateFormulaVaultCache();
}

export async function createFormulaChapter(payload: {
  category_id: string;
  chapter_no?: number;
  title: string;
  subtopics?: string;
  status?: 'live' | 'draft';
}): Promise<D1FormulaChapterRow> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/chapters', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to create chapter.');
  }
  invalidateFormulaVaultCache();
  return data.chapter;
}

export async function updateFormulaChapter(
  id: string,
  payload: Partial<{
    chapter_no: number;
    title: string;
    subtopics: string;
    status: 'live' | 'draft';
    sort_order: number;
  }>
): Promise<D1FormulaChapterRow> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/chapters/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to update chapter.');
  }
  invalidateFormulaVaultCache(id);
  return data.chapter;
}

export async function reorderFormulaChapters(
  categoryId: string,
  orderedIds: string[]
): Promise<D1FormulaChapterRow[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/chapters/reorder', {
    method: 'POST',
    headers,
    body: JSON.stringify({ category_id: categoryId, orderedIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to reorder chapters.');
  }
  invalidateFormulaVaultCache();
  return data.chapters || [];
}

export async function deleteFormulaChapter(id: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/chapters/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to delete chapter.');
  }
  invalidateFormulaVaultCache(id);
}

export async function createFormulaItem(payload: {
  category_id?: string;
  chapter_id: string;
  formula_no?: number;
  title?: string;
  topic?: string;
  subtopic?: string;
  tags?: string;
  formula_latex: string;
  formula_plain?: string;
  note?: string;
  status?: 'live' | 'draft';
  is_featured?: boolean;
}): Promise<D1FormulaItemRow> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/items', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to create formula.');
  }
  invalidateFormulaVaultCache(payload.chapter_id);
  return data.formula;
}

export async function updateFormulaItem(
  id: string,
  payload: Partial<{
    formula_no: number;
    title: string;
    topic: string;
    subtopic: string;
    tags: string;
    formula_latex: string;
    formula_plain: string;
    note: string;
    status: 'live' | 'draft';
    is_featured: boolean;
    sort_order: number;
  }>
): Promise<D1FormulaItemRow> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/items/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to update formula.');
  }
  invalidateFormulaVaultCache(data.formula?.chapter_id);
  return data.formula;
}

export async function reorderFormulaItems(
  chapterId: string,
  orderedIds: string[]
): Promise<D1FormulaItemRow[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/items/reorder', {
    method: 'POST',
    headers,
    body: JSON.stringify({ chapter_id: chapterId, orderedIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to reorder formulas.');
  }
  invalidateFormulaVaultCache(chapterId);
  return data.formulas || [];
}

export async function deleteFormulaItem(id: string, chapterId?: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/items/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to delete formula.');
  }
  invalidateFormulaVaultCache(chapterId);
}

export async function downloadFormulaCsvExport(params: {
  chapterId?: string;
  categoryId?: string;
  filenameHint?: string;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (params.chapterId) qs.set('chapter_id', params.chapterId);
  if (params.categoryId) qs.set('category_id', params.categoryId);
  const res = await fetch(`/api/formulas/export-csv?${qs.toString()}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to export CSV.');
  }
  const csvText = await res.text();
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${params.filenameHint || 'formulas_export'}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function fetchFormulaBankHealth(): Promise<FormulaBankHealthData> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/health', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to load Formula Bank health.');
  }
  const h = data.health || data;
  const brokenFormulas = Array.isArray(h.brokenFormulas)
    ? h.brokenFormulas
    : Array.isArray(h.brokenLatexFormulas)
    ? h.brokenLatexFormulas
    : [];
  const emptyChapters = Array.isArray(h.emptyChapters) ? h.emptyChapters : [];
  const duplicateFormulas = Array.isArray(h.duplicateFormulas)
    ? h.duplicateFormulas
    : Array.isArray(h.duplicateNumbers)
    ? h.duplicateNumbers
    : [];
  const duplicateChapters = Array.isArray(h.duplicateChapters) ? h.duplicateChapters : [];
  const duplicateFormulasCount = Math.max(
    Number(h.duplicateFormulasCount ?? h.duplicateNumbersCount ?? 0),
    duplicateFormulas.length + duplicateChapters.length
  );
  const brokenFormulasCount = Math.max(
    Number(h.brokenFormulasCount ?? h.brokenLatexCount ?? 0),
    brokenFormulas.length
  );
  const emptyChaptersCount = Math.max(
    Number(h.emptyChaptersCount ?? 0),
    emptyChapters.length
  );

  return {
    ok: Boolean(
      h.ok ??
        (brokenFormulasCount === 0 && emptyChaptersCount === 0 && duplicateFormulasCount === 0)
    ),
    totalCategories: Number(h.totalCategories || 0),
    totalChapters: Number(h.totalChapters || 0),
    totalFormulas: Number(h.totalFormulas || 0),
    liveFormulas: Number(h.liveFormulas || 0),
    draftFormulas: Number(h.draftFormulas || 0),
    brokenFormulasCount,
    emptyChaptersCount,
    duplicateFormulasCount,
    duplicateChaptersCount: Math.max(
      Number(h.duplicateChaptersCount ?? 0),
      duplicateChapters.length
    ),
    openReportsCount: Number(h.openReportsCount || 0),
    brokenFormulas,
    emptyChapters,
    duplicateFormulas,
    duplicateChapters,
  };
}

export async function fixFormulaBankHealth(action: string): Promise<{ fixedCount: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/formulas/health/fix', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to fix Formula Bank issues.');
  }
  invalidateFormulaVaultCache();
  return { fixedCount: Number(data.fixedCount || 0) };
}

export async function fetchFormulaReports(status = 'all'): Promise<{
  reports: Array<
    D1FormulaReportRow & {
      formula_latex?: string;
      formula_no?: number;
      formula_note?: string;
      chapter_title?: string;
      category_name?: string;
    }
  >;
  importLogs: D1FormulaImportLogRow[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/reports?status=${encodeURIComponent(status)}`, {
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to load formula reports.');
  }
  return {
    reports: Array.isArray(data.reports) ? data.reports : [],
    importLogs: Array.isArray(data.importLogs) ? data.importLogs : [],
  };
}

export async function updateFormulaReportStatus(
  id: string,
  status: 'open' | 'resolved' | 'ignored'
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/formulas/reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to update report status.');
  }
}

// ── Bulk Import Formulas Parser & 100-Row Chunk Importer ────────────────────

function parseDelimitedTable(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

export const FORMULA_CSV_COLUMNS = [
  'subject',
  'chapter',
  'topic',
  'subtopic',
  'title',
  'formula',
  'note',
  'tags',
  'order',
] as const;

export function generateFormulaImportTemplateCsv(categoryName = 'Mathematics'): string {
  const subject = String(categoryName || 'Mathematics').trim();
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = FORMULA_CSV_COLUMNS.join(',');
  const rows = [
    [
      subject,
      'Number theory',
      'HCF & LCM',
      '',
      'Division Algorithm',
      '\\text{Dividend} = (\\text{Divisor} \\times \\text{Quotient}) + \\text{Remainder}',
      'The remainder is less than the divisor.',
      'division|remainder',
      1,
    ],
    [
      subject,
      'Number theory',
      'Divisors',
      'Counting',
      'Number of Positive Divisors',
      'd(N) = (a_1 + 1)(a_2 + 1)\\cdots(a_k + 1)',
      'Distinct prime factors only.',
      'divisors|primes',
      1,
    ],
    [
      subject,
      'Number theory',
      'Divisors',
      'Sum & product',
      'Product of Divisors',
      '\\prod d = N^{d(N)/2}',
      '',
      'divisors',
      2,
    ],
  ];
  return [header, ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

export function parseFormulaImportInput(
  rawText: string,
  options: {
    lockedCategoryName: string;
    defaultChapterTitle?: string;
    existingFormulasInCategory?: D1FormulaItemRow[];
    existingChaptersInCategory?: D1FormulaChapterRow[];
  }
): {
  rows: ParsedFormulaImportRow[];
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
} {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { rows: [], validCount: 0, invalidCount: 0, duplicateCount: 0 };
  }

  const rawObjects: Array<Record<string, any>> = [];
  let isNewHierarchySchema = false;

  // 1. Try JSON array
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed.rows) ? parsed.rows : [parsed];
      for (const item of arr) {
        if (item && typeof item === 'object') {
          rawObjects.push(item);
          if ('subject' in item || 'topic' in item || ('formula' in item && !('formula_latex' in item))) {
            isNewHierarchySchema = true;
          }
        }
      }
    } catch {
      // Fall through to CSV/block parser
    }
  }

  // 2. CSV / TSV or Formula Block parser
  if (rawObjects.length === 0) {
    const firstLineRaw = trimmed.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')[0] || '';
    const delimiter = firstLineRaw.includes('\t') ? '\t' : ',';
    const table = parseDelimitedTable(trimmed, delimiter);

    if (table.length > 0) {
      const firstCols = table[0].map((c) => c.toLowerCase().replace(/[^a-z0-9_]/g, ''));
      const hasLegacyHeader =
        firstCols.includes('formula_latex') ||
        firstCols.includes('formulalatex') ||
        firstCols.includes('chapter_no') ||
        firstCols.includes('formula_no');
      const hasNewHeader =
        firstCols.includes('subject') ||
        firstCols.includes('topic') ||
        (firstCols.includes('formula') && firstCols.includes('title'));
      const looksLikeHeader =
        hasLegacyHeader ||
        hasNewHeader ||
        firstCols.includes('latex') ||
        firstCols.includes('formula') ||
        firstCols.includes('chapter');

      if (looksLikeHeader) {
        isNewHierarchySchema = hasNewHeader && !hasLegacyHeader;
        for (let i = 1; i < table.length; i++) {
          const cols = table[i];
          const obj: Record<string, any> = {};
          firstCols.forEach((colName, idx) => {
            obj[colName] = cols[idx] ?? '';
          });
          rawObjects.push(obj);
        }
      } else {
        // Headerless CSV or formula blocks
        for (let i = 0; i < table.length; i++) {
          const cols = table[i];
          if (cols.length >= 9) {
            isNewHierarchySchema = true;
            rawObjects.push({
              subject: cols[0],
              chapter: cols[1],
              topic: cols[2],
              subtopic: cols[3],
              title: cols[4],
              formula: cols[5],
              note: cols[6] || '',
              tags: cols[7] || '',
              order: cols[8] || '',
            });
          } else if (cols.length >= 6) {
            rawObjects.push({
              category: cols[0],
              chapter_no: cols[1],
              chapter: cols[2],
              subtopics: cols[3],
              formula_no: cols[4],
              formula_latex: cols[5],
              note: cols[6] || '',
            });
          } else {
            const line = cols.join(delimiter);
            if (line.includes('|')) {
              const parts = line.split('|').map((p) => p.trim());
              rawObjects.push({
                chapter: parts[0] || options.defaultChapterTitle || '',
                formula_no: i + 1,
                formula_latex: parts[1] || parts[0] || '',
                note: parts[2] || '',
              });
            } else {
              rawObjects.push({
                chapter: options.defaultChapterTitle || '',
                formula_no: i + 1,
                formula_latex: line,
                note: '',
              });
            }
          }
        }
      }
    }
  }

  const normalizeChapKey = (raw: string): string =>
    String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^(?:chapter|chap|ch|sheet)?\s*\d+\s*[:.\-–—]?\s*/i, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const extractChapNoAndTitle = (
    rawTitle: string,
    fallbackNo?: number
  ): { chapterNo: number | null; cleanTitle: string } => {
    const t = String(rawTitle || '').trim();
    const m = /^(?:chapter|chap|ch|sheet)?\s*(\d{1,3})\s*[:.\-–—\s]+\s*(.+)$/i.exec(t);
    if (m && m[2].trim()) {
      const parsed = Number(m[1]);
      return {
        chapterNo: Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackNo || null,
        cleanTitle: m[2].trim(),
      };
    }
    const fb = Number(fallbackNo);
    return {
      chapterNo: Number.isFinite(fb) && fb > 0 ? fb : null,
      cleanTitle: t,
    };
  };

  // Build existing lookup for duplicate detection and chapter matching
  const existingChaptersList = [...(options.existingChaptersInCategory || [])].sort(
    (a, b) =>
      Number(a.chapter_no || 0) - Number(b.chapter_no || 0) ||
      Number(a.sort_order || 0) - Number(b.sort_order || 0)
  );
  const existingChaptersByKey = new Map<string, D1FormulaChapterRow>();
  for (const ch of existingChaptersList) {
    existingChaptersByKey.set(ch.title.trim().toLowerCase(), ch);
    existingChaptersByKey.set(normalizeChapKey(ch.title), ch);
    existingChaptersByKey.set(ch.id.toLowerCase(), ch);
    existingChaptersByKey.set(ch.slug.toLowerCase(), ch);
  }
  const fallbackDefaultChapterTitle =
    String(options.defaultChapterTitle || '').trim() ||
    existingChaptersList[0]?.title ||
    '';
  const existingFormulas = options.existingFormulasInCategory || [];
  const seenInBatch = new Set<string>();

  const rows: ParsedFormulaImportRow[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;

  for (let i = 0; i < rawObjects.length; i++) {
    const r = rawObjects[i] || {};
    const rowNumber = i + 1;

    const rawSubject = String(r.subject ?? r.category ?? '').trim();
    const subject = rawSubject || (isNewHierarchySchema ? '' : String(options.lockedCategoryName || '').trim());

    const rawChapterInput = String(
      r.chapter ?? r.chapter_title ?? r.chaptertitle ?? r.chapter_id ?? (isNewHierarchySchema ? '' : fallbackDefaultChapterTitle) ?? ''
    ).trim();
    const chapterNoRaw = Number(r.chapter_no ?? r.chapterno ?? r.chapter_number ?? 0);
    const extracted = extractChapNoAndTitle(rawChapterInput, chapterNoRaw);
    const matchedExistingCh =
      existingChaptersByKey.get(rawChapterInput.toLowerCase()) ||
      existingChaptersByKey.get(normalizeChapKey(extracted.cleanTitle)) ||
      (extracted.chapterNo
        ? existingChaptersList.find(
            (c) =>
              Number(c.chapter_no) === extracted.chapterNo &&
              (!extracted.cleanTitle ||
                normalizeChapKey(c.title) === normalizeChapKey(extracted.cleanTitle))
          )
        : undefined);

    const chapter = matchedExistingCh
      ? matchedExistingCh.title
      : extracted.cleanTitle || (isNewHierarchySchema ? '' : fallbackDefaultChapterTitle);
    const chapter_no = matchedExistingCh
      ? Number(matchedExistingCh.chapter_no || 1)
      : extracted.chapterNo && extracted.chapterNo > 0
      ? extracted.chapterNo
      : 1;

    const rawTopic = String(r.topic ?? '').trim();
    const topic = rawTopic || (isNewHierarchySchema ? '' : chapter);
    const rawSubtopic = String(r.subtopic ?? '').trim();
    const subtopic = rawSubtopic || 'General';
    const subtopics = String(
      r.subtopics ?? (rawTopic || rawSubtopic ? [rawTopic, rawSubtopic].filter(Boolean).join(' · ') : matchedExistingCh?.subtopics ?? '')
    ).trim();

    const orderRaw = Number(r.order ?? r.sort_order ?? 0);
    const formulaNoRaw = Number(r.formula_no ?? r.formulano ?? (Number.isFinite(orderRaw) && orderRaw > 0 ? orderRaw : 0));
    const formula_no = Number.isFinite(formulaNoRaw) && formulaNoRaw > 0 ? formulaNoRaw : rowNumber;
    const order = Number.isFinite(orderRaw) && orderRaw > 0 ? orderRaw : formula_no;

    const formula_latex = String(
      r.formula ?? r.formula_latex ?? r.formulalatex ?? r.latex ?? ''
    ).trim();
    const note = String(r.note ?? r.notes ?? r.explanation ?? '').trim();
    const title = String(r.title ?? r.name ?? '').trim();
    const tags = String(r.tags ?? '')
      .split('|')
      .map((t) => t.trim().replace(/^#+/, ''))
      .filter(Boolean)
      .join('|');

    let error: string | undefined;
    if (isNewHierarchySchema) {
      const missing: string[] = [];
      if (!subject) missing.push('subject');
      if (!chapter) missing.push('chapter');
      if (!topic) missing.push('topic');
      if (!title) missing.push('title');
      if (!formula_latex) missing.push('formula');
      if (missing.length > 0) {
        error = `Missing required column(s): ${missing.join(', ')}`;
      } else {
        const check = validateMath(formula_latex);
        if (!check.valid) {
          error = `Broken LaTeX: ${check.error || 'unbalanced braces or invalid syntax'}`;
        }
      }
    } else if (!chapter) {
      error = 'Missing chapter (specify chapter column or choose a default chapter)';
    } else if (!formula_latex) {
      error = 'Missing formula_latex';
    } else {
      const check = validateMath(formula_latex);
      if (!check.valid) {
        error = `Broken LaTeX: ${check.error || 'unbalanced braces or invalid syntax'}`;
      }
    }

    let isDuplicate = false;
    let duplicateReason: string | undefined;
    const normSubjKey = subject.toLowerCase();
    const normKey = normalizeChapKey(chapter) || chapter.toLowerCase();
    const batchKeyHierarchy = title
      ? `${normSubjKey}::${normKey}::${topic.toLowerCase()}::${subtopic.toLowerCase()}::${title.toLowerCase()}`
      : '';
    const batchKeyLatex = `${normSubjKey}::${normKey}::latex::${formula_latex.toLowerCase()}`;

    if (!error) {
      if (
        (batchKeyHierarchy && seenInBatch.has(batchKeyHierarchy)) ||
        seenInBatch.has(batchKeyLatex)
      ) {
        isDuplicate = true;
        duplicateReason = `Duplicate formula "${title || formula_no}" or identical LaTeX inside this file`;
      } else {
        if (batchKeyHierarchy) seenInBatch.add(batchKeyHierarchy);
        seenInBatch.add(batchKeyLatex);
        const targetCh = matchedExistingCh || existingChaptersByKey.get(normKey);
        if (targetCh && (!rawSubject || rawSubject.toLowerCase() === String(options.lockedCategoryName || '').trim().toLowerCase())) {
          const matchExisting = existingFormulas.find(
            (ef) =>
              ef.chapter_id === targetCh.id &&
              ((title &&
                String(ef.title || '').trim().toLowerCase() === title.toLowerCase() &&
                String(ef.topic || targetCh.title).trim().toLowerCase() === topic.toLowerCase() &&
                String(ef.subtopic || 'General').trim().toLowerCase() === subtopic.toLowerCase()) ||
                ef.formula_latex.trim().toLowerCase() === formula_latex.toLowerCase())
          );
          if (matchExisting) {
            isDuplicate = true;
            duplicateReason =
              matchExisting.formula_latex.trim().toLowerCase() === formula_latex.toLowerCase()
                ? `Formula LaTeX already exists in "${targetCh.title}"`
                : `Duplicate title "${title}" in "${targetCh.title}"`;
          }
        }
      }
    }

    const isValid = !error;
    if (isValid) {
      validCount += 1;
      if (isDuplicate) duplicateCount += 1;
    } else {
      invalidCount += 1;
    }

    rows.push({
      rowNumber,
      subject: subject || String(options.lockedCategoryName || ''),
      category: subject || String(options.lockedCategoryName || ''),
      chapter_no,
      chapter,
      topic: topic || chapter,
      subtopic,
      subtopics,
      formula_no,
      order,
      title,
      formula_latex,
      note,
      tags,
      isValid,
      isDuplicate,
      ...(error ? { error } : {}),
      ...(duplicateReason ? { duplicateReason } : {}),
    });
  }

  return { rows, validCount, invalidCount, duplicateCount };
}

export async function runChunkedFormulaImport(params: {
  categoryId: string;
  defaultChapterId?: string;
  duplicateStrategy: 'skip' | 'update';
  sourceType: 'csv' | 'gsheet' | 'paste';
  fileName?: string;
  rawCsvText?: string;
  rows: ParsedFormulaImportRow[];
  startChunkIndex?: number;
  initialProgress?: Partial<FormulaChunkImportProgress>;
  onProgress?: (progress: FormulaChunkImportProgress) => void;
}): Promise<FormulaChunkImportProgress> {
  const CHUNK_SIZE = 50;
  const totalRows = params.rows.length;
  const totalChunks = Math.max(1, Math.ceil(totalRows / CHUNK_SIZE));
  const startChunk = Math.max(0, Number(params.startChunkIndex || 0));
  const importBatchId = `fimp_${Date.now()}`;

  let importedCount = Number(params.initialProgress?.importedCount || 0);
  let updatedCount = Number(params.initialProgress?.updatedCount || 0);
  let skippedCount = Number(params.initialProgress?.skippedCount || 0);
  let failedCount = Number(params.initialProgress?.failedCount || 0);
  const errors: FormulaImportRowError[] = [...(params.initialProgress?.errors || [])];

  for (let chunkIdx = startChunk; chunkIdx < totalChunks; chunkIdx++) {
    const offset = chunkIdx * CHUNK_SIZE;
    const slice = params.rows.slice(offset, offset + CHUNK_SIZE).map((r) => ({
      rowNumber: Number(r.rowNumber || 1),
      subject: String(r.subject || r.category || ''),
      category: String(r.category || r.subject || ''),
      chapter_no: Number(r.chapter_no || 1),
      chapter: String(r.chapter ?? ''),
      topic: String(r.topic ?? ''),
      subtopic: String(r.subtopic || 'General'),
      subtopics: String(r.subtopics ?? ''),
      formula_no: Number(r.formula_no || r.order || 1),
      order: Number(r.order || r.formula_no || 1),
      title: String(r.title ?? ''),
      formula_latex: String(r.formula_latex ?? ''),
      note: String(r.note ?? ''),
      tags: String(r.tags ?? ''),
      isValid: Boolean(r.isValid),
      isDuplicate: Boolean(r.isDuplicate),
    }));
    const isLastChunk = chunkIdx === totalChunks - 1;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/formulas/import-chunk', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          category_id: String(params.categoryId || ''),
          default_chapter_id: String(params.defaultChapterId || ''),
          duplicate_strategy: params.duplicateStrategy === 'update' ? 'update' : 'skip',
          source_type: params.sourceType || 'csv',
          file_name: String(params.fileName || 'bulk_import.csv'),
          raw_csv_text: chunkIdx === 0 && params.rawCsvText ? String(params.rawCsvText) : '',
          chunk_offset: offset,
          is_final_chunk: isLastChunk,
          import_batch_id: importBatchId,
          rows: slice,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const progress: FormulaChunkImportProgress = {
          importedCount,
          updatedCount,
          skippedCount,
          failedCount,
          processedRows: offset,
          totalRows,
          currentChunkIndex: chunkIdx,
          totalChunks,
          errors,
          failedChunkIndex: chunkIdx,
          failedChunkMessage: data.error || `Chunk ${chunkIdx + 1} failed (${res.status})`,
        };
        params.onProgress?.(progress);
        return progress;
      }

      importedCount += Number(data.importedCount || 0);
      updatedCount += Number(data.updatedCount || 0);
      skippedCount += Number(data.skippedCount || 0);
      const chunkErrors: FormulaImportRowError[] = Array.isArray(data.errors) ? data.errors : [];
      failedCount += chunkErrors.length;
      errors.push(...chunkErrors);

      const progress: FormulaChunkImportProgress = {
        importedCount,
        updatedCount,
        skippedCount,
        failedCount,
        processedRows: Math.min(totalRows, offset + slice.length),
        totalRows,
        currentChunkIndex: chunkIdx + 1,
        totalChunks,
        errors,
        failedChunkIndex: null,
        failedChunkMessage: null,
      };
      params.onProgress?.(progress);
    } catch (err: any) {
      const progress: FormulaChunkImportProgress = {
        importedCount,
        updatedCount,
        skippedCount,
        failedCount,
        processedRows: offset,
        totalRows,
        currentChunkIndex: chunkIdx,
        totalChunks,
        errors,
        failedChunkIndex: chunkIdx,
        failedChunkMessage: err?.message || `Network error on chunk ${chunkIdx + 1}`,
      };
      params.onProgress?.(progress);
      return progress;
    }
  }

  invalidateFormulaVaultCache();
  return {
    importedCount,
    updatedCount,
    skippedCount,
    failedCount,
    processedRows: totalRows,
    totalRows,
    currentChunkIndex: totalChunks,
    totalChunks,
    errors,
    failedChunkIndex: null,
    failedChunkMessage: null,
  };
}

export function downloadFormulaImportErrorsCsv(errors: FormulaImportRowError[]): void {
  const header = 'row_number,error_reason';
  const lines = errors.map(
    (e) => `${e.rowNumber},"${String(e.reason || '').replace(/"/g, '""')}"`
  );
  const csv = [header, ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `formula_import_errors_${Date.now()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
