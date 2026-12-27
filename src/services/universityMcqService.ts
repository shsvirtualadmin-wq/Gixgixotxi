import { requireCompleteUniversityCatalogue } from '../utils/completeUniversityCatalogue';
import { UET_ECAT_SCORING } from '@/constants/ecatScoring';
import { chapterStudyParams, parseChapterStudyPage, type ChapterStudyScope, type ChapterStudyPageData } from '@/utils/chapterStudy';
import { getPKTDateKey } from '@/hooks/usePKTDate';
import { prependUniqueAttempt } from '@/utils/practiceAttemptLifecycle';
import {
  D1UniversityRow,
  D1McqRow,
  D1McqReportRow,
  D1BankHealthIntegrityReport,
  AKU_CREST_URL,
  DEFAULT_D1_UNIVERSITIES,
  normalizeCorrectLetter,
} from '../constants/d1Universities';
import { auth } from '../lib/firebase';
import { recordCompletedPracticeForStreak } from './streakEngine';
import { trackStreakBatch } from './boardlyStreakService';
import {
  convertAsciiMathToLatex,
  repairD1McqRow,
  repairSplitOrGarbledMcqOptions,
} from '../lib/math';
import {
  primeUniversityLogoCache,
  markUniversityLogoCached,
  normalizeUniversityLogoUrl,
  clearFailedUniversityLogoCache,
  rememberUniversityLogoUrls,
  getRememberedUniversityLogoUrl,
  preloadUniversityLogosInBatches,
} from '../components/ui/UniversityLogoBox';

export interface ParsedImportMcqRow {
  rowIndex: number;
  subject: string;
  topic: string;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface ImportRowError {
  row: number;
  message: string;
}

export interface ChunkImportProgress {
  importedCount: number;
  failedCount: number;
  processedRows: number;
  totalRows: number;
  currentChunkIndex: number;
  totalChunks: number;
  errors: ImportRowError[];
}

export interface ResumableImportState {
  universityId: string;
  batchId?: string;
  storageMode?: 'unified-v1';
  storage?: {d1:number;neon:number;supabase:number;turso?:number;aiven?:number;convex?:number;appwrite?:number;tidb?:number};
  defaultSubject: string;
  defaultTopic: string;
  rows: ParsedImportMcqRow[];
  nextRowOffset: number;
  importedCount: number;
  failedCount: number;
  errors: ImportRowError[];
}

export interface LiveSubjectCountEntry {
  subject: string;
  count: number;
}

export interface BankHealthData {
  ok: boolean;
  totalUniversities: number;
  liveUniversities: number;
  comingSoonUniversities: number;
  totalMcqs: number;
  missingExplanations: number;
  openReports: number;
  lastImportAt?: string | null;
  databaseName?: string;
  byUniversity: Array<{
    id: string;
    name: string;
    slug: string;
    logo_url?: string;
    mcq_count: number;
    is_live: number;
  }>;
  bySubject: Record<string, number>;
  byDifficulty: {
    easy: number;
    medium: number;
    hard: number;
  };
  integrity?: D1BankHealthIntegrityReport;
}

const LOCAL_D1_STORAGE_KEY = 'boardly_d1_university_bank_v1';

interface LocalD1Mirror {
  universities: D1UniversityRow[];
  mcqs: D1McqRow[];
  reports: D1McqReportRow[];
  purgedAt: string;
}

function loadLocalD1Mirror(): LocalD1Mirror {
  const defaultState: LocalD1Mirror = {
    universities: DEFAULT_D1_UNIVERSITIES.map((u) => ({ ...u })),
    mcqs: [],
    reports: [],
    purgedAt: '2026-10-31T05:10:00.000Z',
  };
  if (typeof window === 'undefined' || !window.localStorage) return defaultState;
  try {
    const raw = window.localStorage.getItem(LOCAL_D1_STORAGE_KEY);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw);
    const universities = Array.isArray(parsed?.universities) && parsed.universities.length > 0
      ? parsed.universities
      : defaultState.universities;
    const mcqs = Array.isArray(parsed?.mcqs) ? parsed.mcqs : [];
    const reports = Array.isArray(parsed?.reports) ? parsed.reports : [];
    return {
      universities,
      mcqs,
      reports,
      purgedAt: parsed?.purgedAt || defaultState.purgedAt,
    };
  } catch {
    return defaultState;
  }
}

function normalizeUniversityRow(u: D1UniversityRow): D1UniversityRow {
  const anyU = u as any;
  // The existing AKU bank can have no configured logo in D1 or in older
  // dashboard snapshots. Use its bundled crest until a logo is configured.
  const isAku = u.id === 'uni_aku' ||
    /^(aku|aga-khan|aga-khan-university)$/i.test(u.slug?.trim() || '');
  const configuredLogo = isAku
    ? [u.logo_url, anyU.logoUrl, anyU.icon_url, anyU.image_key]
        .find((url) => typeof url === 'string' && url.trim())
    : u.logo_url || anyU.logoUrl || anyU.icon_url || anyU.image_key;
  const rawLogo =
    configuredLogo ||
    (isAku ? AKU_CREST_URL : '') ||
    getRememberedUniversityLogoUrl(u.id, u.slug) ||
    '';
  const updatedAt = anyU.updated_at || anyU.logo_updated_at || '';
  const normalizedLogo = normalizeUniversityLogoUrl(rawLogo, updatedAt);
  return {
    ...u,
    logo_url: normalizedLogo,
  };
}

function saveLocalD1Mirror(mirror: LocalD1Mirror): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const counts = new Map<string, number>();
    for (const m of mirror.mcqs) {
      counts.set(m.university_id, (counts.get(m.university_id) || 0) + 1);
    }
    const hasLocalMcqs = mirror.mcqs.length > 0;
    mirror.universities = mirror.universities.map((u) => {
      const normalized = normalizeUniversityRow(u);
      const localCount = counts.get(u.id) || 0;
      const serverCount = Math.max(0, Number(u.mcq_count || 0));
      const c = serverCount > 0 ? serverCount : hasLocalMcqs ? localCount : 0;
      return {
        ...normalized,
        mcq_count: c,
        is_live: c > 0 || Number(u.is_live) === 1 ? 1 : 0,
      };
    });
    window.localStorage.setItem(LOCAL_D1_STORAGE_KEY, JSON.stringify(mirror));
  } catch {
    // Non-fatal
  }
}

async function getD1RequestHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  try {
    const token = await auth.currentUser?.getIdToken(false).catch(() => null);
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      return headers;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      const guestToken =
        window.localStorage.getItem('boardly_guest_session_token') ||
        window.localStorage.getItem('boardly_guest_session_backup_v1');
      if (guestToken) {
        headers['X-Guest-Session'] = guestToken;
        headers['Authorization'] = `Bearer guest_${guestToken}`;
        return headers;
      }
      const localToken =
        window.localStorage.getItem('boardly_session_token') ||
        window.localStorage.getItem('boardly_cf_token');
      if (localToken) {
        headers['Authorization'] = `Bearer ${localToken}`;
      }
    }
  } catch {
    // Non-fatal
  }
  return headers;
}

let d1QuotaRetryUntil = 0;
async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  if (Date.now() < d1QuotaRetryUntil && /^\/api\/(mcqs|universities)(?:[/?]|$)/.test(url)) {
    throw new Error('D1_QUOTA_EXCEEDED: Database read limit reached; retry after midnight UTC.');
  }
  const method = String(init?.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const maxAttempts = isGet ? 2 : 1;
  const timeoutMs = 12_000;

  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const baseHeaders = await getD1RequestHeaders();
    const headers: Record<string, string> = {
      ...baseHeaders,
      ...((init?.headers as Record<string, string>) || {}),
    };

    const controller = new AbortController();
    const externalSignal = init?.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...init,
        credentials: 'include',
        ...(isGet ? { cache: 'no-store' as RequestCache } : {}),
        headers,
        signal: controller.signal,
      });
      const text = await res.text().catch(() => '');
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`Invalid JSON response from ${url} (${res.status})`);
      }
      if (!res.ok) {
        const err: any = new Error(data?.error || data?.message || `Request failed (${res.status})`);
        err.status = res.status;
        if (data?.code === 'D1_QUOTA_EXCEEDED') {
          const now = new Date();
          d1QuotaRetryUntil = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
          err.message = 'D1_QUOTA_EXCEEDED: ' + err.message;
          throw err;
        }
        if (isGet && attempt < maxAttempts && !/daily row (read|write) limit|D1_QUOTA_EXCEEDED/i.test(err.message) && (res.status >= 500 || res.status === 429 || res.status === 408)) {
          lastErr = err;
          await new Promise((resolve) => setTimeout(resolve, 350));
          continue;
        }
        throw err;
      }
      if (!data || typeof data !== 'object') {
        throw new Error(`Empty response from ${url}`);
      }
      return data as T;
    } catch (err: any) {
      lastErr = err;
      const isExternalAbort = Boolean(externalSignal?.aborted);
      if (isGet && attempt < maxAttempts && !isExternalAbort && !(url.includes('mastery=1') || url.includes('chapter_browse=1')) && !/daily row (read|write) limit|D1_QUOTA_EXCEEDED/i.test(String(err?.message || err))) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      if (err?.name === 'AbortError' && !isExternalAbort) {
        const timeoutErr: any = new Error(`Request timed out calling ${url}`);
        timeoutErr.status = 408;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(`Request failed calling ${url}`);
}

// ============================================================================
// Universities API (D1) — With In-Flight Deduplication & 60s Shared Cache
// ============================================================================

const UNIVERSITIES_CACHE_TTL_MS = 60_000;
const UNIVERSITIES_SWR_KEY = 'universities:list:v2';
let universitiesMemoryCache: { data: D1UniversityRow[]; expiresAt: number } | null = null;
let universitiesInFlightPromise: Promise<D1UniversityRow[]> | null = null;
let universitiesCacheBustVersion = 0;

function notifyUniversitiesUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('boardly-universities-updated'));
  }
}

type UniversityTopicsResult = {
  storageComplete?: boolean;
  subjects: Array<{
    subject: string;
    total: number;
    topics: Array<{ topic: string; count: number }>;
  }>;
  flat: Array<{ subject: string; topic: string; count: number }>;
};
const universityTopicsInFlight = new Map<string, Promise<UniversityTopicsResult>>();

export function getInitialCachedUniversities(): D1UniversityRow[] | null {
  if (universitiesMemoryCache && universitiesMemoryCache.data.length > 0) {
    return universitiesMemoryCache.data.map(normalizeUniversityRow);
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(LOCAL_D1_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.universities) && parsed.universities.length > 0) {
          return parsed.universities.map(normalizeUniversityRow);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

export function invalidateUniversitiesCache(): void {
  universitiesMemoryCache = null;
  universitiesInFlightPromise = null;
  universitiesCacheBustVersion = Date.now();
  invalidateLiveQuestionBankStatsCache();
  clearFailedUniversityLogoCache();
  if (typeof window !== 'undefined') {
    delete (window as any).__BOARDLY_EARLY_UNIVERSITIES__;
  }
}

export async function fetchUniversities(forceRefresh = false): Promise<D1UniversityRow[]> {
  if (!forceRefresh && universitiesMemoryCache && Date.now() < universitiesMemoryCache.expiresAt) {
    return universitiesMemoryCache.data;
  }
  if (!forceRefresh && universitiesInFlightPromise) {
    return universitiesInFlightPromise;
  }

  const p = (async () => {
    try {
      let res: { ok?: boolean; success?: boolean; universities?: D1UniversityRow[]; storageComplete?: boolean; linkedCountsComplete?: boolean } | null = null;
      if (
        !forceRefresh &&
        universitiesCacheBustVersion === 0 &&
        typeof window !== 'undefined' &&
        (window as any).__BOARDLY_EARLY_UNIVERSITIES__
      ) {
        const earlyPromise = (window as any).__BOARDLY_EARLY_UNIVERSITIES__;
        delete (window as any).__BOARDLY_EARLY_UNIVERSITIES__;
        try {
          const earlyData = await earlyPromise;
          if (earlyData && Array.isArray(earlyData.universities)) {
            res = earlyData;
          }
        } catch {
          res = null;
        }
      }
      if (!res) {
        const endpoint =
          forceRefresh || universitiesCacheBustVersion > 0
            ? `/api/universities?v=${universitiesCacheBustVersion || Date.now()}`
            : '/api/universities';
        res = await apiRequest<{ ok?: boolean; success?: boolean; universities?: D1UniversityRow[]; storageComplete?: boolean; linkedCountsComplete?: boolean }>(
          endpoint
        );
      }
      requireCompleteUniversityCatalogue(res);
      if (Array.isArray(res.universities) && res.universities.length > 0) {
        const normalizedRows = res.universities.map(normalizeUniversityRow);
        const satRow = normalizedRows.find(
          (u) =>
            u.slug?.toLowerCase() === 'sat' ||
            u.id?.toLowerCase() === 'uni_sat' ||
            u.name?.trim().toUpperCase() === 'SAT'
        );
        if (satRow) {
          console.info('[Universities D1] SAT logo_url value:', {
            id: satRow.id,
            name: satRow.name,
            slug: satRow.slug,
            logo_url: satRow.logo_url,
          });
        }
        const mirror = loadLocalD1Mirror();
        mirror.universities = normalizedRows;
        saveLocalD1Mirror(mirror);
        rememberUniversityLogoUrls(normalizedRows);
        for (const u of normalizedRows) {
          if (u.logo_url) {
            clearFailedUniversityLogoCache(u.logo_url);
          }
        }
        // Schedule deduplicated idle-time batch preloading (live universities first, then coming soon)
        const liveLogoUrls = normalizedRows
          .filter((u) => Number(u.mcq_count || 0) > 0 || Number(u.is_live || 0) > 0)
          .map((u) => u.logo_url);
        const soonLogoUrls = normalizedRows
          .filter((u) => !(Number(u.mcq_count || 0) > 0 || Number(u.is_live || 0) > 0))
          .map((u) => u.logo_url);
        preloadUniversityLogosInBatches([...liveLogoUrls, ...soonLogoUrls], { batchSize: 3 });
        universitiesMemoryCache = {
          data: normalizedRows,
          expiresAt: Date.now() + UNIVERSITIES_CACHE_TTL_MS,
        };
        return normalizedRows;
      }
      if (!import.meta.env.DEV) {
        throw new Error('Could not load universities right now. Please retry.');
      }
    } catch (err) {
      if (!import.meta.env.DEV) {
        throw err instanceof Error
          ? err
          : new Error('Could not load universities right now. Please retry.');
      }
      // Local dev fallback to local mirror seeded with DEFAULT_D1_UNIVERSITIES
    }
    const fallback = loadLocalD1Mirror().universities.map(normalizeUniversityRow);
    universitiesMemoryCache = {
      data: fallback,
      expiresAt: Date.now() + 15_000,
    };
    return fallback;
  })();

  universitiesInFlightPromise = p;
  try {
    return await p;
  } finally {
    if (universitiesInFlightPromise === p) {
      universitiesInFlightPromise = null;
    }
  }
}

export async function createUniversity(payload: {
  name: string;
  slug?: string;
  logo_url?: string;
  sort_order?: number;
}): Promise<D1UniversityRow> {
  invalidateUniversitiesCache();
  try {
    const res = await apiRequest<{ ok?: boolean; university?: D1UniversityRow }>('/api/universities', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.university) return res.university;
  } catch {
    // Fallback to local mirror
  }
  const mirror = loadLocalD1Mirror();
  const slug =
    (payload.slug || payload.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `uni-${Date.now()}`;
  const created: D1UniversityRow = {
    id: `uni_${slug}`,
    name: payload.name.trim(),
    slug,
    logo_url: payload.logo_url || '',
    sort_order: payload.sort_order ?? mirror.universities.length + 1,
    mcq_count: 0,
    is_live: 0,
    created_at: new Date().toISOString(),
  };
  mirror.universities.push(created);
  saveLocalD1Mirror(mirror);
  return created;
}

export async function updateUniversity(
  id: string,
  payload: Partial<{ name: string; slug: string; logo_url: string; sort_order: number }>
): Promise<D1UniversityRow> {
  invalidateUniversitiesCache();
  try {
    const res = await apiRequest<{ ok?: boolean; university?: D1UniversityRow }>(
      `/api/universities/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    if (res.university) return res.university;
  } catch {
    // Fallback to local mirror
  }
  const mirror = loadLocalD1Mirror();
  const idx = mirror.universities.findIndex((u) => u.id === id || u.slug === id);
  if (idx === -1) throw new Error('University not found');
  mirror.universities[idx] = {
    ...mirror.universities[idx],
    ...(payload.name !== undefined ? { name: payload.name } : {}),
    ...(payload.slug !== undefined ? { slug: payload.slug } : {}),
    ...(payload.logo_url !== undefined ? { logo_url: payload.logo_url } : {}),
    ...(payload.sort_order !== undefined ? { sort_order: payload.sort_order } : {}),
  };
  saveLocalD1Mirror(mirror);
  return mirror.universities[idx];
}

export async function reorderUniversities(orderedIds: string[]): Promise<D1UniversityRow[]> {
  invalidateUniversitiesCache();
  try {
    const res = await apiRequest<{ ok?: boolean; universities?: D1UniversityRow[] }>(
      '/api/universities/reorder',
      {
        method: 'POST',
        body: JSON.stringify({ orderedIds }),
      }
    );
    if (Array.isArray(res.universities)) return res.universities;
  } catch {
    // Fallback
  }
  const mirror = loadLocalD1Mirror();
  orderedIds.forEach((uid, i) => {
    const u = mirror.universities.find((x) => x.id === uid);
    if (u) u.sort_order = i + 1;
  });
  mirror.universities.sort((a, b) => a.sort_order - b.sort_order);
  saveLocalD1Mirror(mirror);
  return mirror.universities;
}

export async function deleteUniversity(id: string): Promise<void> {
  invalidateUniversitiesCache();
  try {
    await apiRequest<{ ok?: boolean }>(`/api/universities/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return;
  } catch {
    const mirror = loadLocalD1Mirror();
    mirror.universities = mirror.universities.filter((u) => u.id !== id && u.slug !== id);
    mirror.mcqs = mirror.mcqs.filter((m) => m.university_id !== id);
    saveLocalD1Mirror(mirror);
  }
}

export const UNIVERSITY_LOGO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const UNIVERSITY_LOGO_MAX_DIMENSION = 256; // 256x256
export const ALLOWED_UNIVERSITY_LOGO_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

export interface PreparedUniversityLogo {
  previewDataUrl: string;
  dataBase64: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
}

export function validateUniversityLogoFile(file: File): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: 'Please choose an image file.' };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Selected file is empty (0 bytes).' };
  }
  if (file.size > UNIVERSITY_LOGO_MAX_BYTES) {
    return {
      valid: false,
      error: `Logo file is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum size is 2 MB.`,
    };
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasAllowedExt = ['.png', '.jpg', '.jpeg', '.webp', '.svg'].some((ext) =>
    lowerName.endsWith(ext)
  );
  const cleanMime = (file.type || '').toLowerCase().trim();
  if (!ALLOWED_UNIVERSITY_LOGO_MIMES.has(cleanMime) && !hasAllowedExt) {
    return {
      valid: false,
      error: 'Unsupported format. Please upload a PNG, JPG, WEBP, or SVG image (max 2 MB).',
    };
  }
  return { valid: true };
}

export async function prepareUniversityLogoForUpload(
  file: File
): Promise<PreparedUniversityLogo> {
  const check = validateUniversityLogoFile(file);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid logo file.');
  }

  const lowerName = (file.name || 'logo.png').toLowerCase();
  const isSvg =
    file.type === 'image/svg+xml' || lowerName.endsWith('.svg');

  if (isSvg) {
    const rawSvg = await file.text();
    const cleanedSvg = rawSvg
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '');
    if (!cleanedSvg.includes('<svg')) {
      throw new Error('Invalid SVG file.');
    }
    const utf8Bytes = new TextEncoder().encode(cleanedSvg);
    let binary = '';
    for (let i = 0; i < utf8Bytes.length; i++) {
      binary += String.fromCharCode(utf8Bytes[i]);
    }
    const base64 = btoa(binary);
    const dataUrl = `data:image/svg+xml;base64,${base64}`;
    const safeBase =
      file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'logo';
    return {
      previewDataUrl: dataUrl,
      dataBase64: base64,
      fileName: `${safeBase}.svg`,
      mimeType: 'image/svg+xml',
      fileSize: utf8Bytes.byteLength,
      width: UNIVERSITY_LOGO_MAX_DIMENSION,
      height: UNIVERSITY_LOGO_MAX_DIMENSION,
    };
  }

  // Raster image (PNG, JPG, WEBP): resize/compress to max 256x256
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const srcW = Math.max(1, img.naturalWidth || img.width || UNIVERSITY_LOGO_MAX_DIMENSION);
    const srcH = Math.max(1, img.naturalHeight || img.height || UNIVERSITY_LOGO_MAX_DIMENSION);
    const scale = Math.min(1, UNIVERSITY_LOGO_MAX_DIMENSION / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable for image compression.');
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let outMime = 'image/webp';
    let dataUrl = canvas.toDataURL(outMime, 0.88);
    if (!dataUrl.startsWith('data:image/webp')) {
      outMime = 'image/png';
      dataUrl = canvas.toDataURL(outMime);
    }
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const byteLength = Math.ceil((base64.length * 3) / 4);
    const ext = outMime === 'image/webp' ? 'webp' : 'png';
    const safeBase =
      file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'logo';

    return {
      previewDataUrl: dataUrl,
      dataBase64: base64,
      fileName: `${safeBase}.${ext}`,
      mimeType: outMime,
      fileSize: byteLength,
      width: targetW,
      height: targetH,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadUniversityLogo(
  universityId: string,
  prepared: PreparedUniversityLogo
): Promise<D1UniversityRow> {
  invalidateUniversitiesCache();
  const res = await apiRequest<{
    ok?: boolean;
    success?: boolean;
    logo_url?: string;
    university?: D1UniversityRow;
  }>(`/api/universities/${encodeURIComponent(universityId)}/logo`, {
    method: 'POST',
    body: JSON.stringify({
      fileName: prepared.fileName,
      mimeType: prepared.mimeType,
      dataBase64: prepared.dataBase64,
      fileSize: prepared.fileSize,
    }),
  });
  if (!res.university) {
    throw new Error('Server did not return updated university record.');
  }
  const updatedUni = normalizeUniversityRow({
    ...res.university,
    logo_url: res.logo_url || res.university.logo_url,
  });
  const mirror = loadLocalD1Mirror();
  const idx = mirror.universities.findIndex(
    (u) => u.id === updatedUni.id || u.id === universityId || u.slug === universityId
  );
  if (idx >= 0) {
    mirror.universities[idx] = { ...mirror.universities[idx], ...updatedUni };
  } else {
    mirror.universities.push(updatedUni);
  }
  saveLocalD1Mirror(mirror);
  if (updatedUni.logo_url) {
    clearFailedUniversityLogoCache(updatedUni.logo_url);
    markUniversityLogoCached(updatedUni.logo_url);
    primeUniversityLogoCache(updatedUni.logo_url);
  }
  notifyUniversitiesUpdated();
  return updatedUni;
}

export async function removeUniversityLogo(universityId: string): Promise<D1UniversityRow> {
  invalidateUniversitiesCache();
  const res = await apiRequest<{ ok?: boolean; success?: boolean; university?: D1UniversityRow }>(
    `/api/universities/${encodeURIComponent(universityId)}/logo`,
    {
      method: 'DELETE',
    }
  );
  if (!res.university) {
    throw new Error('Server did not return updated university record.');
  }
  const updatedUni = normalizeUniversityRow({
    ...res.university,
    logo_url: '',
  });
  const mirror = loadLocalD1Mirror();
  const idx = mirror.universities.findIndex(
    (u) => u.id === updatedUni.id || u.id === universityId || u.slug === universityId
  );
  if (idx >= 0) {
    mirror.universities[idx] = { ...mirror.universities[idx], ...updatedUni };
  }
  saveLocalD1Mirror(mirror);
  clearFailedUniversityLogoCache();
  notifyUniversitiesUpdated();
  return updatedUni;
}

// ============================================================================
// MCQs API (D1)
// ============================================================================

export interface FetchMcqsParams {
  university_id?: string;
  university?: string;
  subject?: string;
  topic?: string;
  difficulty?: string;
  search?: string;
  limit?: number;
  offset?: number;
  sampling?: 'fresh';
  exact_chapter?: boolean;
  include_answers?: boolean;
}

export async function fetchMcqs(params: FetchMcqsParams = {}): Promise<{
  mcqs: D1McqRow[];
  total: number;
  storageComplete?: boolean;
}> {
  const isAllLike = (val?: string): boolean => {
    const v = String(val || '').trim().toLowerCase();
    return !v || v === 'all' || v === 'all subjects' || v === 'all topics' || v === 'any' || v === 'general' || v === 'mixed';
  };
  const freshSample = params.sampling === 'fresh';
  const isAllSelection = (val?: string): boolean => {
    const v = (val || '').trim().toLowerCase();
    return isAllLike(val) && (!freshSample || (v !== 'general' && v !== 'mixed'));
  };
  const qs = new URLSearchParams();
  if (freshSample) qs.set('sampling', 'fresh');
  if (freshSample && params.exact_chapter) qs.set('practice_exact', '1');
  if (params.university_id && !isAllLike(params.university_id)) qs.set('university_id', params.university_id);
  if (params.university && !isAllLike(params.university)) qs.set('university', params.university);
  if (params.subject && (params.exact_chapter || !isAllSelection(params.subject))) qs.set('subject', params.subject);
  if (params.topic && (params.exact_chapter || !isAllSelection(params.topic))) qs.set('topic', params.topic);
  if (params.difficulty && !isAllLike(params.difficulty)) qs.set('difficulty', params.difficulty);
  if (params.search) qs.set('search', params.search);
  if (typeof params.limit === 'number') qs.set('limit', String(params.limit));
  if (!freshSample && typeof params.offset === 'number') qs.set('offset', String(params.offset));
  if (params.include_answers) qs.set('include_answers', '1');

  try {
    const res = await apiRequest<{ ok?: boolean; mcqs?: D1McqRow[]; total?: number; storageComplete?: boolean }>(
      `/api/mcqs?${qs.toString()}`
    );
    const list = Array.isArray(res.mcqs) ? res.mcqs.map((m) => repairD1McqRow(m)) : [];
    return {
      mcqs: list,
      total: typeof res.total === 'number' ? res.total : list.length,
      storageComplete: res.storageComplete,
    };
  } catch (err) {
    if (!import.meta.env.DEV) {
      throw err instanceof Error
        ? err
        : new Error('Unable to load quiz questions right now. Please retry.');
    }
    const mirror = loadLocalD1Mirror();
    const uniParam = (params.university_id || params.university || '').trim();
    const matchedUni = uniParam
      ? mirror.universities.find(
          (u) =>
            u.id === uniParam ||
            u.slug.toLowerCase() === uniParam.toLowerCase() ||
            u.name.toLowerCase() === uniParam.toLowerCase()
        )
      : null;
    const filtered = mirror.mcqs.filter((m) => {
      if (!isAllLike(uniParam)) {
        const targetId = matchedUni ? matchedUni.id : uniParam;
        if (m.university_id !== targetId) return false;
      }
      if (params.subject && !isAllSelection(params.subject) && m.subject.toLowerCase() !== params.subject.toLowerCase()) {
        return false;
      }
      if (params.topic && !isAllSelection(params.topic) && m.topic.toLowerCase() !== params.topic.toLowerCase()) {
        return false;
      }
      if (
        params.difficulty &&
        !isAllLike(params.difficulty) &&
        m.difficulty.toLowerCase() !== params.difficulty.toLowerCase()
      ) {
        return false;
      }
      if (params.search) {
        const q = params.search.toLowerCase();
        const hay = `${m.question} ${m.option_a} ${m.option_b} ${m.option_c} ${m.option_d} ${m.subject} ${m.topic}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const offset = freshSample ? 0 : Math.max(0, params.offset || 0);
    const limit = Math.min(200, Math.max(1, params.limit || 50));
    if (freshSample) {
      // Partial Fisher–Yates: each eligible row is equally likely to be drawn.
      for (let i = 0; i < Math.min(limit, filtered.length); i++) {
        const j = i + Math.floor(Math.random() * (filtered.length - i));
        [filtered[i], filtered[j]] = [filtered[j], filtered[i]];
      }
    }
    return {
      mcqs: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
  }
}

// A chapter reader is a bounded, exact, live read, never a random draw or a local substitute.
export async function fetchChapterStudyPage(scope: ChapterStudyScope, offset: number, signal?: AbortSignal): Promise<ChapterStudyPageData> {
  const params = chapterStudyParams(scope, offset);
  const raw = await apiRequest<unknown>(`/api/mcqs?${params.toString()}`, { signal });
  const page = parseChapterStudyPage(raw, scope, offset);
  return { ...page, mcqs: page.mcqs.map(repairD1McqRow) };
}

export async function startTopicMasteryPractice(scope: ChapterStudyScope): Promise<ChapterStudyPageData> {
  const params = chapterStudyParams(scope, 0);
  const raw = await apiRequest<unknown>(`/api/mcqs/mastery-practice?${params.toString()}`, { method: 'POST' });
  const page = parseChapterStudyPage(raw, scope, 0);
  return { ...page, mcqs: page.mcqs.map(repairD1McqRow) };
}

export async function reportChapterStudyQuestion(question: D1McqRow): Promise<void> {
  const result = await apiRequest<{ ok?: boolean; success?: boolean; reportId?: string; report?: D1McqReportRow }>('/api/mcqs/reports', {
    method: 'POST',
    body: JSON.stringify({ mcq_id: question.id, university_id: question.university_id, reason: 'student_flag', comment: 'Flagged from Chapter Study Mode' }),
  });
  if (!(result.ok || result.success) || !(result.reportId || result.report?.id)) throw new Error('Report was not confirmed.');
}

export async function fetchUniversityTopics(
  universityIdOrSlug?: string, mastery = false
): Promise<{
  storageComplete?: boolean;
  subjects: Array<{
    subject: string;
    total: number;
    topics: Array<{ topic: string; count: number }>;
  }>;
  flat: Array<{ subject: string; topic: string; count: number }>;
}> {
  const cacheKey = (mastery ? 'mastery:' : '') + (universityIdOrSlug || '__all__').trim().toLowerCase();
  const existing = universityTopicsInFlight.get(cacheKey);
  if (existing) {
    return existing;
  }

  const p = (async () => {
    const qs = new URLSearchParams();
    if (universityIdOrSlug) qs.set('university_id', universityIdOrSlug);
    if (mastery) qs.set('mastery', '1');
    try {
      const res = await apiRequest<{
        ok?: boolean;
        subjects?: Array<{
          subject: string;
          total?: number;
          count?: number;
          topics?: Array<{ topic: string; count: number }>;
        }>;
        flat?: Array<{ subject: string; topic: string; count: number }>;
        storageComplete?: boolean;
      }>(`/api/mcqs/topics?${qs.toString()}`);

      if (mastery && res.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
      const rawSubjects = Array.isArray(res.subjects) ? res.subjects : [];
      const normalizedSubjects = rawSubjects.map((s) => {
        const topicsList = Array.isArray(s?.topics)
          ? s.topics.map((t) => ({
              topic: String(t?.topic || 'General'),
              count: Number(t?.count || 0),
            }))
          : [];
        const totalCount =
          typeof s?.total === 'number'
            ? s.total
            : typeof s?.count === 'number'
            ? s.count
            : topicsList.reduce((acc, t) => acc + t.count, 0);
        return {
          subject: String(s?.subject || 'General'),
          total: totalCount,
          topics: topicsList,
        };
      });

      const flatList: Array<{ subject: string; topic: string; count: number }> = Array.isArray(res.flat)
        ? res.flat
        : [];
      if (flatList.length === 0 && normalizedSubjects.length > 0) {
        for (const s of normalizedSubjects) {
          for (const t of s.topics) {
            flatList.push({ subject: s.subject, topic: t.topic, count: t.count });
          }
        }
      }

      return { subjects: normalizedSubjects, flat: flatList, storageComplete: res.storageComplete };
    } catch (err) {
      if (mastery || !import.meta.env.DEV) {
        throw err instanceof Error
          ? err
          : new Error('Could not load subject topics right now. Please retry.');
      }
      const mirror = loadLocalD1Mirror();
      const matchedUni = universityIdOrSlug
        ? mirror.universities.find(
            (u) => u.id === universityIdOrSlug || u.slug.toLowerCase() === universityIdOrSlug.toLowerCase()
          )
        : null;
      const mcqs = mirror.mcqs.filter((m) =>
        matchedUni ? m.university_id === matchedUni.id : !universityIdOrSlug
      );
      const subjMap = new Map<string, Map<string, number>>();
      for (const m of mcqs) {
        const s = m.subject || 'General';
        const t = m.topic || 'General';
        if (!subjMap.has(s)) subjMap.set(s, new Map());
        const tMap = subjMap.get(s)!;
        tMap.set(t, (tMap.get(t) || 0) + 1);
      }
      const subjects: Array<{
        subject: string;
        total: number;
        topics: Array<{ topic: string; count: number }>;
      }> = [];
      const flat: Array<{ subject: string; topic: string; count: number }> = [];
      for (const [subject, tMap] of subjMap.entries()) {
        const topics = Array.from(tMap.entries()).map(([topic, count]) => {
          flat.push({ subject, topic, count });
          return { topic, count };
        });
        const total = topics.reduce((acc, x) => acc + x.count, 0);
        subjects.push({ subject, total, topics });
      }
      return { subjects, flat };
    } finally {
      universityTopicsInFlight.delete(cacheKey);
    }
  })();

  universityTopicsInFlight.set(cacheKey, p);
  return p;
}

export async function createMcq(payload: {
  university_id: string;
  subject: string;
  topic: string;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
}): Promise<D1McqRow> {
  invalidateUniversitiesCache();
  try {
    const res = await apiRequest<{ ok?: boolean; mcq?: D1McqRow }>('/api/mcqs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.mcq) return res.mcq;
  } catch {
    // Fallback to local mirror
  }
  const mirror = loadLocalD1Mirror();
  const created: D1McqRow = {
    id: `mcq_${payload.university_id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...payload,
    created_at: new Date().toISOString(),
  };
  mirror.mcqs.unshift(created);
  saveLocalD1Mirror(mirror);
  return created;
}

export async function updateMcq(
  id: string,
  payload: Partial<{
    university_id: string;
    subject: string;
    topic: string;
    question: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    correct_answer: 'A' | 'B' | 'C' | 'D';
    explanation: string;
    difficulty: 'easy' | 'medium' | 'hard';
  }>
): Promise<D1McqRow> {
  invalidateLiveQuestionBankStatsCache();
  try {
    const res = await apiRequest<{ ok?: boolean; mcq?: D1McqRow }>(
      `/api/mcqs/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    if (res.mcq) return res.mcq;
  } catch {
    // Fallback
  }
  const mirror = loadLocalD1Mirror();
  const idx = mirror.mcqs.findIndex((m) => m.id === id);
  if (idx === -1) throw new Error('MCQ not found');
  mirror.mcqs[idx] = { ...mirror.mcqs[idx], ...payload };
  saveLocalD1Mirror(mirror);
  return mirror.mcqs[idx];
}

export async function deleteMcq(id: string): Promise<void> {
  invalidateLiveQuestionBankStatsCache();
  try {
    await apiRequest<{ ok?: boolean }>(`/api/mcqs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return;
  } catch {
    const mirror = loadLocalD1Mirror();
    mirror.mcqs = mirror.mcqs.filter((m) => m.id !== id);
    saveLocalD1Mirror(mirror);
  }
}

export async function bulkDeleteMcqs(ids: string[], universityId?: string): Promise<number> {
  invalidateLiveQuestionBankStatsCache();
  try {
    const res = await apiRequest<{ ok?: boolean; deleted?: number; deletedCount?: number }>(
      '/api/mcqs/bulk-delete',
      {
        method: 'POST',
        body: JSON.stringify({ ids, university_id: universityId }),
      }
    );
    return Number(res.deletedCount ?? res.deleted ?? 0);
  } catch {
    const mirror = loadLocalD1Mirror();
    const idSet = new Set(ids);
    const before = mirror.mcqs.length;
    mirror.mcqs = mirror.mcqs.filter((m) => !idSet.has(m.id));
    saveLocalD1Mirror(mirror);
    return before - mirror.mcqs.length;
  }
}


export async function verifyMcqAnswers(
  questionIds: string[]
): Promise<Record<string, { correctIndex: number; correctAnswer: string; explanation: string }>> {
  if (!Array.isArray(questionIds) || !questionIds.length) return {};
  try {
    // Keep each query below D1's parameter limit, including full-length tests.
    const ids = [...new Set(questionIds.map(String))];
    const normalized: Record<string, { correctIndex: number; correctAnswer: string; explanation: string }> =
      Object.create(null);
    const letters = 'ABCD';
    const batches = Array.from({ length: Math.ceil(ids.length / 90) }, (_, i) => ids.slice(i * 90, (i + 1) * 90));
    await Promise.all(batches.map(async (batch) => {
      const res = await apiRequest<{
        ok?: boolean;
        results?: Record<string, any>;
      }>('/api/mcqs/verify', {
        method: 'POST',
        body: JSON.stringify({ questionIds: batch }),
      });
      const results = res.results && typeof res.results === 'object' ? res.results : {};
      for (const id of batch) {
        if (!Object.prototype.hasOwnProperty.call(results, id)) continue;
        const val = results[id];
        if (!val || typeof val !== 'object') continue;
        const rawLetter = val.correctAnswer ?? val.correct_letter ??
          (typeof val.correct_answer === 'string' ? val.correct_answer : undefined);
        const rawIndex = val.correctIndex ?? val.correct_index ??
          (typeof val.correct_answer === 'number' ? val.correct_answer : undefined);
        const letter = typeof rawLetter === 'string' ? rawLetter.trim().toUpperCase() : '';
        if (rawLetter != null && !/^[A-D]$/.test(letter)) continue;
        if (rawIndex != null && !(Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < letters.length)) continue;
        const idx = rawIndex ?? letters.indexOf(letter);
        if ((rawIndex == null && !letter) || (letter && letters[idx] !== letter)) continue;
        normalized[id] = {
          correctIndex: idx,
          correctAnswer: letters[idx],
          explanation: String(val.explanation || ''),
        };
      }
    }));
    return normalized;
  } catch (error) {
    if (!import.meta.env.DEV) throw error;
    const mirror = loadLocalD1Mirror();
    const requested = new Set(questionIds);
    const out: Record<string, { correctIndex: number; correctAnswer: string; explanation: string }> =
      Object.create(null);
    for (const m of mirror.mcqs) {
      if (!requested.has(m.id)) continue;
      const letter = String(m.correct_answer || '').trim().toUpperCase();
      if (!/^[A-D]$/.test(letter)) continue;
      out[m.id] = {
        correctIndex: 'ABCD'.indexOf(letter),
        correctAnswer: letter,
        explanation: m.explanation || '',
      };
    }
    return out;
  }
}

// ============================================================================
// Health & Student Reports (D1) — Single Shared Live Question Bank Source
// ============================================================================

const LIVE_BANK_STATS_TTL_MS = 120_000;
const LIVE_BANK_STATS_SESSION_KEY = 'boardly_live_bank_stats_swr_v1';
let liveBankStatsMemoryCache: { data: BankHealthData; expiresAt: number } | null = null;
let liveBankStatsInFlight: Promise<BankHealthData> | null = null;
let liveBankStatsGeneration = 0;

const CANONICAL_SUBJECT_LABELS: Record<string, string> = {
  mathematics: 'Mathematics',
  math: 'Mathematics',
  physics: 'Physics',
  chemistry: 'Chemistry',
  'computer science': 'Computer Science',
  english: 'English',
  biology: 'Biology',
  'analytical reasoning': 'Analytical Reasoning',
  'quantitative reasoning': 'Quantitative Reasoning',
  'quantitative methods': 'Quantitative Methods',
  'verbal reasoning': 'Verbal Reasoning',
  'logical reasoning': 'Logical Reasoning',
  'financial accounting': 'Financial Accounting',
  'general knowledge': 'General Knowledge',
  iq: 'IQ',
  intelligence: 'Intelligence',
  general: 'General',
};

/**
 * Safely extracts a scalar timestamp string from heterogeneous API payloads
 * (string, number, Date, array of timestamps/import rows, or object like { overall, legacy, ... }).
 */
function extractLastImportTimestamp(raw: unknown): string | null {
  const candidates: string[] = [];

  const collect = (val: unknown, depth = 0): void => {
    if (val === null || val === undefined || depth > 3) return;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && trimmed.toLowerCase() !== 'null' && trimmed.toLowerCase() !== 'n/a') {
        candidates.push(trimmed);
      }
      return;
    }
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      const ms = val < 1e12 ? val * 1000 : val;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        candidates.push(d.toISOString());
      }
      return;
    }
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      candidates.push(val.toISOString());
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        collect(item, depth + 1);
      }
      return;
    }
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      const priorityKeys = ['overall', 'lastImportAt', 'created_at', 'imported_at', 'updated_at', 'timestamp'];
      for (const k of priorityKeys) {
        if (k in obj && obj[k] !== null && obj[k] !== undefined) {
          collect(obj[k], depth + 1);
        }
      }
      if (candidates.length === 0) {
        for (const v of Object.values(obj)) {
          collect(v, depth + 1);
        }
      }
    }
  };

  collect(raw);
  if (candidates.length === 0) return null;

  let bestStr: string | null = null;
  let bestMs = -Infinity;
  for (const ts of candidates) {
    const isoCandidate = ts.includes('T')
      ? ts
      : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(ts)
      ? ts.replace(' ', 'T') + (ts.endsWith('Z') ? '' : 'Z')
      : ts;
    const ms = Date.parse(isoCandidate);
    if (!Number.isNaN(ms)) {
      if (ms > bestMs) {
        bestMs = ms;
        bestStr = new Date(ms).toISOString();
      }
    } else if (!bestStr) {
      bestStr = ts;
    }
  }
  return bestStr;
}

/**
 * Formats any last-import value (string, ISO date, object, array, null/empty) safely
 * for UI display with no truncation or "[object Object]" artifacts.
 */
export function formatSafeLastImport(raw: unknown): string {
  const extracted = extractLastImportTimestamp(raw);
  if (!extracted) return 'None yet';
  const parsedMs = Date.parse(extracted);
  if (!Number.isNaN(parsedMs)) {
    const iso = new Date(parsedMs).toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  }
  return extracted;
}

/**
 * Normalizes raw `bySubject` counts from `/api/mcqs/health` without dropping any subject.
 * Trims whitespace, merges case-insensitive duplicates, and guarantees `sum` matches
 * the exact sum of all live bank subject counts.
 */
export function normalizeLiveSubjectCounts(
  rawBySubject: Record<string, number> | null | undefined
): {
  subjectCounts: Record<string, number>;
  entries: LiveSubjectCountEntry[];
  sum: number;
} {
  const merged = new Map<string, { label: string; count: number }>();

  if (rawBySubject && typeof rawBySubject === 'object') {
    for (const [rawKey, rawVal] of Object.entries(rawBySubject)) {
      const count = Number(rawVal || 0);
      if (!Number.isFinite(count) || count <= 0) continue;
      const rawStr = String(rawKey ?? '').trim();
      const trimmed =
        !rawStr || rawStr.toLowerCase() === 'null' || rawStr.toLowerCase() === 'undefined'
          ? 'General'
          : rawStr;
      const lower = trimmed.toLowerCase();
      const canonical = CANONICAL_SUBJECT_LABELS[lower] || trimmed;
      const key = canonical.toLowerCase();
      const existing = merged.get(key);
      if (existing) {
        existing.count += count;
      } else {
        merged.set(key, { label: canonical, count });
      }
    }
  }

  const entries: LiveSubjectCountEntry[] = Array.from(merged.values())
    .map((item) => ({ subject: item.label, count: item.count }))
    .sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject));

  const subjectCounts: Record<string, number> = {};
  let sum = 0;
  for (const entry of entries) {
    subjectCounts[entry.subject] = entry.count;
    sum += entry.count;
  }

  return { subjectCounts, entries, sum };
}

let lastKnownPositiveBankTotal = 0;

function extractUniMcqCount(u: any): number {
  const raw = u?.mcq_count ?? u?.mcqCount ?? u?.total_mcqs ?? 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function getCachedLiveQuestionBankStats(): BankHealthData | null {
  if (
    liveBankStatsMemoryCache?.data &&
    Date.now() < liveBankStatsMemoryCache.expiresAt &&
    (liveBankStatsMemoryCache.data.totalMcqs > 0 ||
      (liveBankStatsMemoryCache.data.totalUniversities > 0 &&
        liveBankStatsMemoryCache.data.liveUniversities === 0 &&
        lastKnownPositiveBankTotal === 0))
  ) {
    return liveBankStatsMemoryCache.data;
  }
  return null;
}

export function invalidateLiveQuestionBankStatsCache(): void {
  liveBankStatsGeneration++;
  liveBankStatsMemoryCache = null;
  liveBankStatsInFlight = null;
  lastKnownPositiveBankTotal = 0;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(LIVE_BANK_STATS_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

/**
 * Single shared source of truth for live question bank counts across:
 * - /admin Overview ('Questions in pool' & 'Questions by subject')
 * - /admin/questions header & health summary
 * - /admin/health D1 verification check
 *
 * Always queries GET /api/mcqs/health (Cloudflare D1 `mcqs` + `universities` tables).
 */
export async function fetchLiveQuestionBankStats(options?: {
  force?: boolean;
  strict?: boolean;
}): Promise<BankHealthData> {
  const force = Boolean(options?.force);
  const strict = Boolean(options?.strict);

  const cachedValid = getCachedLiveQuestionBankStats();
  if (!force && cachedValid) {
    return cachedValid;
  }
  if (liveBankStatsInFlight) {
    return liveBankStatsInFlight;
  }

  const fetchAndParseHealth = async (): Promise<{
    result: BankHealthData;
    hasRawTotal: boolean;
    subjectSum: number;
    uniSum: number;
  }> => {
    const endpoint = '/api/mcqs/health';
    const raw = await apiRequest<any>(endpoint, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!raw || raw.ok === false || raw.success === false) {
      throw new Error(raw?.error || raw?.message || 'GET /api/mcqs/health returned an error');
    }

    const uniList = Array.isArray(raw.byUniversity)
      ? raw.byUniversity
      : Array.isArray(raw.universities)
      ? raw.universities
      : [];
    const totalUniversities = Number(raw.totalUniversities ?? uniList.length);
    const computedLiveUnis = uniList.filter((u: any) => extractUniMcqCount(u) > 0).length;
    const rawLiveUnis =
      raw.liveUniversities !== undefined &&
      raw.liveUniversities !== null &&
      Number.isFinite(Number(raw.liveUniversities))
        ? Number(raw.liveUniversities)
        : computedLiveUnis;
    const liveUniversities = Math.max(rawLiveUnis, computedLiveUnis);
    const comingSoonUniversities = Number(
      raw.comingSoonUniversities ?? Math.max(0, totalUniversities - liveUniversities)
    );

    const normalizedSubjects = normalizeLiveSubjectCounts(
      raw.bySubject && typeof raw.bySubject === 'object' ? raw.bySubject : {}
    );
    const uniSum = uniList.reduce((acc: number, u: any) => acc + extractUniMcqCount(u), 0);
    const hasRawTotal =
      raw.totalMcqs !== undefined &&
      raw.totalMcqs !== null &&
      Number.isFinite(Number(raw.totalMcqs)) &&
      Number(raw.totalMcqs) >= 0;
    const rawTotal = hasRawTotal ? Number(raw.totalMcqs) : null;
    const totalMcqs =
      rawTotal !== null
        ? Math.max(rawTotal, normalizedSubjects.sum, uniSum)
        : Math.max(normalizedSubjects.sum, uniSum);

    const lastImportAt =
      extractLastImportTimestamp(raw.lastImportAt) ??
      extractLastImportTimestamp(raw.imports) ??
      null;

    const result: BankHealthData = {
      ok: true,
      totalUniversities,
      liveUniversities,
      comingSoonUniversities,
      totalMcqs,
      missingExplanations: Number(raw.missingExplanations ?? raw.missingExplanationCount ?? 0),
      openReports: Number(raw.openReports ?? raw.openReportsCount ?? 0),
      lastImportAt,
      databaseName:
        typeof raw.databaseName === 'string' && raw.databaseName.trim()
          ? raw.databaseName.trim()
          : 'boardly-posts-db',
      byUniversity: uniList.map((u: any) => {
        const count = extractUniMcqCount(u);
        return {
          id: String(u?.id || ''),
          name: String(u?.name || ''),
          slug: String(u?.slug || ''),
          mcq_count: count,
          is_live: count > 0 ? 1 : 0,
        };
      }),
      bySubject: normalizedSubjects.subjectCounts,
      byDifficulty: {
        easy: Number(raw.byDifficulty?.easy ?? 0),
        medium: Number(raw.byDifficulty?.medium ?? 0),
        hard: Number(raw.byDifficulty?.hard ?? 0),
      },
      integrity: raw.integrity || {
        isHealthy: true,
        missingOrInvalidUniversityIdCount: 0,
        slugMismatchCount: 0,
        duplicateSlugs: [],
        countMismatchUniversities: [],
      },
    };

    return { result, hasRawTotal, subjectSum: normalizedSubjects.sum, uniSum };
  };

  const generation = liveBankStatsGeneration;
  const run = (async (): Promise<BankHealthData> => {
    let parsed = await fetchAndParseHealth();
    // Retain one verification for suspicious zero data, but never create a timestamped
    // cache key or start duplicate requests when multiple admin cards load together.
    const suspiciousZero = parsed.result.totalMcqs === 0 &&
      (parsed.result.liveUniversities > 0 || lastKnownPositiveBankTotal > 0 ||
        (strict && parsed.result.totalUniversities > 0));
    if (suspiciousZero) {
      await new Promise(resolve => setTimeout(resolve, 250));
      try { parsed = await fetchAndParseHealth(); } catch { /* Validate the first payload below. */ }
    }

    const { result, hasRawTotal, subjectSum, uniSum } = parsed;

    if (strict && !hasRawTotal && subjectSum === 0 && uniSum === 0) {
      throw new Error('GET /api/mcqs/health returned an incomplete payload');
    }
    if (strict && result.totalMcqs === 0 && result.totalUniversities === 0) {
      throw new Error('GET /api/mcqs/health returned an empty bank response');
    }
    if (result.totalMcqs === 0 && result.liveUniversities > 0) {
      throw new Error('GET /api/mcqs/health returned contradictory zero total with live universities');
    }
    if (strict && result.totalMcqs === 0 && lastKnownPositiveBankTotal > 0) {
      throw new Error('GET /api/mcqs/health transiently returned 0 for an active question bank');
    }

    if (generation !== liveBankStatsGeneration) return result;
    if (result.totalMcqs > 0) {
      lastKnownPositiveBankTotal = result.totalMcqs;
      liveBankStatsMemoryCache = {
        data: result,
        expiresAt: Date.now() + LIVE_BANK_STATS_TTL_MS,
      };
    } else if (strict && result.totalUniversities > 0 && lastKnownPositiveBankTotal === 0) {
      liveBankStatsMemoryCache = {
        data: result,
        expiresAt: Date.now() + LIVE_BANK_STATS_TTL_MS,
      };
    }
    return result;
  })();

  liveBankStatsInFlight = run;

  try {
    return await run;
  } catch (err) {
    if (strict || !import.meta.env.DEV) {
      throw err instanceof Error
        ? err
        : new Error('Could not load question bank statistics right now. Please retry.');
    }
    const mirror = loadLocalD1Mirror();
    const uniList = mirror.universities;
    const liveCount = uniList.filter((u) => u.mcq_count > 0).length;
    const rawBySub: Record<string, number> = {};
    for (const m of mirror.mcqs) {
      const s = m.subject || 'General';
      rawBySub[s] = (rawBySub[s] || 0) + 1;
    }
    const normalizedFallback = normalizeLiveSubjectCounts(rawBySub);
    return {
      ok: true,
      totalUniversities: uniList.length,
      liveUniversities: liveCount,
      comingSoonUniversities: uniList.length - liveCount,
      totalMcqs: mirror.mcqs.length,
      missingExplanations: mirror.mcqs.filter((m) => !m.explanation?.trim()).length,
      openReports: mirror.reports.filter((r) => r.status === 'open').length,
      lastImportAt: null,
      databaseName: 'boardly-posts-db',
      byUniversity: uniList.map((u) => ({
        id: u.id,
        name: u.name,
        slug: u.slug,
        mcq_count: u.mcq_count,
        is_live: u.mcq_count > 0 ? 1 : 0,
      })),
      bySubject: normalizedFallback.subjectCounts,
      byDifficulty: { easy: 0, medium: 0, hard: 0 },
      integrity: {
        isHealthy: true,
        missingOrInvalidUniversityIdCount: 0,
        slugMismatchCount: 0,
        duplicateSlugs: [],
        countMismatchUniversities: [],
      },
    };
  } finally {
    if (liveBankStatsInFlight === run) {
      liveBankStatsInFlight = null;
    }
  }
}

export async function fetchBankHealth(options?: { force?: boolean }): Promise<BankHealthData> {
  return fetchLiveQuestionBankStats({ force: Boolean(options?.force), strict: false });
}

export async function fixBankHealthIntegrity(
  issueType: 'all' | 'slug_mismatch' | 'count_drift' | 'orphan_mcqs' = 'all',
  targetUniversityId?: string
): Promise<{ fixedCount: number; integrity?: D1BankHealthIntegrityReport }> {
  invalidateLiveQuestionBankStatsCache();
  try {
    const res = await apiRequest<{
      success?: boolean;
      fixedCount?: number;
      integrity?: D1BankHealthIntegrityReport;
    }>('/api/mcqs/health/fix', {
      method: 'POST',
      body: JSON.stringify({ issueType, targetUniversityId }),
    });
    return {
      fixedCount: Number(res.fixedCount ?? 1),
      integrity: res.integrity,
    };
  } catch {
    const mirror = loadLocalD1Mirror();
    saveLocalD1Mirror(mirror);
    return { fixedCount: 1 };
  }
}

export async function moveMcqsToUniversity(
  mcqIds: string[],
  toUniversityId: string,
  fromUniversityId?: string
): Promise<{ movedCount: number }> {
  invalidateLiveQuestionBankStatsCache();
  try {
    const res = await apiRequest<{
      success?: boolean;
      movedCount?: number;
    }>('/api/mcqs/move', {
      method: 'POST',
      body: JSON.stringify({
        mcq_ids: mcqIds,
        ids: mcqIds,
        to_university_id: toUniversityId,
        from_university_id: fromUniversityId,
      }),
    });
    return { movedCount: Number(res.movedCount ?? mcqIds.length) };
  } catch {
    const mirror = loadLocalD1Mirror();
    const idSet = new Set(mcqIds);
    const targetUni = mirror.universities.find(
      (u) => u.id === toUniversityId || u.slug === toUniversityId
    );
    let movedCount = 0;
    for (const m of mirror.mcqs) {
      if (idSet.has(m.id)) {
        m.university_id = targetUni ? targetUni.id : toUniversityId;
        if (targetUni) m.university_slug = targetUni.slug;
        movedCount++;
      }
    }
    saveLocalD1Mirror(mirror);
    return { movedCount };
  }
}

export function getUniversityMcqExportUrl(
  format: 'json' | 'csv' = 'json',
  universityId?: string
): string {
  const qs = new URLSearchParams();
  qs.set('format', format);
  if (universityId && universityId !== 'all') {
    qs.set('university_id', universityId);
  }
  return `/api/mcqs/export?${qs.toString()}`;
}

export async function fetchMcqReports(): Promise<D1McqReportRow[]> {
  try {
    const res = await apiRequest<{ ok?: boolean; reports?: D1McqReportRow[] }>('/api/mcqs/reports');
    if (Array.isArray(res.reports)) {
      return res.reports.map((r) => ({
        ...r,
        question: r.question || r.question_preview || '',
        details: r.details || r.comment || '',
      }));
    }
  } catch (err) {
    if (!import.meta.env.DEV) {
      throw err instanceof Error
        ? err
        : new Error('Could not load MCQ reports right now. Please retry.');
    }
  }
  return loadLocalD1Mirror().reports;
}

export async function submitMcqReport(payload: {
  mcq_id: string;
  university_id?: string;
  reason: string;
  details?: string;
  reported_by?: string;
}): Promise<D1McqReportRow> {
  try {
    const res = await apiRequest<{ ok?: boolean; report?: D1McqReportRow }>('/api/mcqs/reports', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        comment: payload.details || '',
      }),
    });
    if (res.report) return res.report;
  } catch {
    // Fallback
  }
  const mirror = loadLocalD1Mirror();
  const report: D1McqReportRow = {
    id: `rep_${Date.now()}`,
    mcq_id: payload.mcq_id,
    university_id: payload.university_id || '',
    subject: '',
    topic: '',
    question_preview: '',
    reason: payload.reason,
    comment: payload.details || '',
    details: payload.details || '',
    user_id: payload.reported_by || 'student',
    user_email: '',
    status: 'open',
    created_at: new Date().toISOString(),
  };
  mirror.reports.unshift(report);
  saveLocalD1Mirror(mirror);
  return report;
}

export async function updateMcqReportStatus(
  id: string,
  status: 'open' | 'resolved' | 'ignored'
): Promise<void> {
  try {
    await apiRequest<{ ok?: boolean }>(`/api/mcqs/reports/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  } catch {
    const mirror = loadLocalD1Mirror();
    const rep = mirror.reports.find((r) => r.id === id);
    if (rep) rep.status = status;
    saveLocalD1Mirror(mirror);
  }
}

// ============================================================================
// Unlimited Bulk Importer: CSV, Google Sheets, Pasted Text / JSON + Chunked Upload
// ============================================================================

export function convertGoogleSheetToCsvUrl(inputUrl: string): string {
  const trimmed = inputUrl.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) return trimmed;
  const sheetId = match[1];
  const gidMatch = trimmed.match(/[?&#]gid=([0-9]+)/);
  const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`;
}

/**
 * RFC-4180 compliant CSV parser that handles multiline quoted fields,
 * escaped quotes (""), and preserves LaTeX / \ce{} backslashes intact.
 */
export function parseCsvRecords(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let braceDepth = 0;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === '{') {
        braceDepth++;
        currentField += ch;
      } else if (ch === '}') {
        if (braceDepth > 0) braceDepth--;
        currentField += ch;
      } else if (ch === ',' && braceDepth === 0) {
        currentRow.push(currentField.trim());
        currentField = '';
      } else if (ch === '\r' && next === '\n') {
        braceDepth = 0;
        currentRow.push(currentField.trim());
        if (currentRow.some((cell) => cell.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentField = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        braceDepth = 0;
        currentRow.push(currentField.trim());
        if (currentRow.some((cell) => cell.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentField = '';
      } else {
        currentField += ch;
      }
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }
  return rows;
}

function normalizeDifficulty(raw: unknown): 'easy' | 'medium' | 'hard' {
  const val = String(raw ?? 'medium').trim().toLowerCase();
  if (val === 'easy' || val === 'e') return 'easy';
  if (val === 'hard' || val === 'h') return 'hard';
  return 'medium';
}

export function parseImportInput(
  rawInput: string,
  defaultSubject: string,
  defaultTopic: string
): { rows: ParsedImportMcqRow[]; parseErrors: ImportRowError[] } {
  const trimmed = rawInput.trim();
  const rows: ParsedImportMcqRow[] = [];
  const parseErrors: ImportRowError[] = [];

  if (!trimmed) {
    return { rows, parseErrors };
  }

  // 1. Check if JSON array or object with questions/mcqs array
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list: any[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.mcqs)
        ? parsed.mcqs
        : Array.isArray(parsed.questions)
        ? parsed.questions
        : [parsed];

      list.forEach((item, idx) => {
        const rowNum = idx + 1;
        if (!item || typeof item !== 'object') {
          parseErrors.push({ row: rowNum, message: 'Invalid JSON row object' });
          return;
        }
        const question = String(item.question || item.stem || item.text || '').trim();
        const optionsArr = Array.isArray(item.options) ? item.options : [];
        const option_a = String(item.option_a ?? item.optionA ?? item.a ?? optionsArr[0] ?? '').trim();
        const option_b = String(item.option_b ?? item.optionB ?? item.b ?? optionsArr[1] ?? '').trim();
        const option_c = String(item.option_c ?? item.optionC ?? item.c ?? optionsArr[2] ?? '').trim();
        const option_d = String(item.option_d ?? item.optionD ?? item.d ?? optionsArr[3] ?? '').trim();
        const correct = normalizeCorrectLetter(
          item.correct_answer ?? item.correctAnswer ?? item.answer ?? item.correctIndex,
          [option_a, option_b, option_c, option_d]
        );

        if (!question) {
          parseErrors.push({ row: rowNum, message: 'Missing question text' });
          return;
        }
        if (!option_a || !option_b || !option_c || !option_d) {
          parseErrors.push({ row: rowNum, message: 'All 4 options (A, B, C, D) are required' });
          return;
        }
        if (!correct) {
          parseErrors.push({
            row: rowNum,
            message: 'Invalid correct_answer (must be A, B, C, D or 0-3)',
          });
          return;
        }

        rows.push({
          rowIndex: rowNum,
          subject: String(item.subject || defaultSubject || 'General').trim(),
          topic: String(item.topic || item.chapter || defaultTopic || 'General').trim(),
          question: convertAsciiMathToLatex(question),
          option_a: convertAsciiMathToLatex(option_a),
          option_b: convertAsciiMathToLatex(option_b),
          option_c: convertAsciiMathToLatex(option_c),
          option_d: convertAsciiMathToLatex(option_d),
          correct_answer: correct,
          explanation: convertAsciiMathToLatex(String(item.explanation || item.solution || '').trim()),
          difficulty: normalizeDifficulty(item.difficulty),
        });
      });

      return { rows, parseErrors };
    } catch {
      // Fall through to text/CSV parsing if not valid JSON
    }
  }

  // 2. Check if structured pasted MCQ blocks (e.g. Q: ... A) ... B) ... C) ... D) ... Answer: ...)
  const looksLikeBlockFormat =
    /(?:^|\n)\s*(?:Q\d*[:.)]|Question\s*\d*[:.)])/i.test(trimmed) &&
    /(?:^|\n)\s*[A-D][).:-]\s+/i.test(trimmed);

  if (looksLikeBlockFormat) {
    const blocks = trimmed
      .split(/\n\s*\n+/)
      .map((b) => b.trim())
      .filter(Boolean);

    blocks.forEach((block, idx) => {
      const rowNum = idx + 1;
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      let question = '';
      let option_a = '';
      let option_b = '';
      let option_c = '';
      let option_d = '';
      let rawCorrect = '';
      let explanation = '';
      let difficulty: 'easy' | 'medium' | 'hard' = 'medium';
      let subject = defaultSubject || 'General';
      let topic = defaultTopic || 'General';

      for (const line of lines) {
        if (/^(?:Q\d*|Question\s*\d*)[:.)]\s*/i.test(line)) {
          question = line.replace(/^(?:Q\d*|Question\s*\d*)[:.)]\s*/i, '').trim();
        } else if (/^[Aa][).:-]\s*/.test(line)) {
          option_a = line.replace(/^[Aa][).:-]\s*/, '').trim();
        } else if (/^[Bb][).:-]\s*/.test(line)) {
          option_b = line.replace(/^[Bb][).:-]\s*/, '').trim();
        } else if (/^[Cc][).:-]\s*/.test(line)) {
          option_c = line.replace(/^[Cc][).:-]\s*/, '').trim();
        } else if (/^[Dd][).:-]\s*/.test(line)) {
          option_d = line.replace(/^[Dd][).:-]\s*/, '').trim();
        } else if (/^(?:Ans|Answer|Correct(?:\s*Answer)?)[:.\s-]+/i.test(line)) {
          rawCorrect = line.replace(/^(?:Ans|Answer|Correct(?:\s*Answer)?)[:.\s-]+/i, '').trim();
        } else if (/^(?:Exp|Explanation|Solution)[:.\s-]+/i.test(line)) {
          explanation = line.replace(/^(?:Exp|Explanation|Solution)[:.\s-]+/i, '').trim();
        } else if (/^(?:Difficulty)[:.\s-]+/i.test(line)) {
          difficulty = normalizeDifficulty(line.replace(/^(?:Difficulty)[:.\s-]+/i, ''));
        } else if (/^(?:Subject)[:.\s-]+/i.test(line)) {
          subject = line.replace(/^(?:Subject)[:.\s-]+/i, '').trim() || subject;
        } else if (/^(?:Topic|Chapter)[:.\s-]+/i.test(line)) {
          topic = line.replace(/^(?:Topic|Chapter)[:.\s-]+/i, '').trim() || topic;
        } else if (!option_a && !option_b) {
          question = question ? `${question} ${line}` : line;
        }
      }

      const correct = normalizeCorrectLetter(rawCorrect, [option_a, option_b, option_c, option_d]);
      if (!question) {
        parseErrors.push({ row: rowNum, message: 'Missing question text in pasted block' });
        return;
      }
      if (!option_a || !option_b || !option_c || !option_d) {
        parseErrors.push({ row: rowNum, message: 'Missing one or more options A/B/C/D in block' });
        return;
      }
      if (!correct) {
        parseErrors.push({
          row: rowNum,
          message: `Missing or invalid Answer line ("${rawCorrect || 'empty'}")`,
        });
        return;
      }

      rows.push({
        rowIndex: rowNum,
        subject,
        topic,
        question: convertAsciiMathToLatex(question),
        option_a: convertAsciiMathToLatex(option_a),
        option_b: convertAsciiMathToLatex(option_b),
        option_c: convertAsciiMathToLatex(option_c),
        option_d: convertAsciiMathToLatex(option_d),
        correct_answer: correct,
        explanation: convertAsciiMathToLatex(explanation),
        difficulty,
      });
    });

    return { rows, parseErrors };
  }

  // 3. Default: CSV / TSV table parsing
  const csvRows = parseCsvRecords(trimmed);
  if (csvRows.length === 0) {
    return { rows, parseErrors };
  }

  const firstRowLower = csvRows[0].map((h) =>
    h
      .toLowerCase()
      .replace(/[\s_-]+/g, '')
      .trim()
  );
  const hasHeader =
    firstRowLower.includes('question') ||
    firstRowLower.includes('optiona') ||
    firstRowLower.includes('correctanswer') ||
    firstRowLower.includes('subject');

  let colMap = {
    subject: -1,
    topic: -1,
    question: 0,
    option_a: 1,
    option_b: 2,
    option_c: 3,
    option_d: 4,
    correct_answer: 5,
    explanation: 6,
    difficulty: 7,
  };

  let startIndex = 0;
  if (hasHeader) {
    startIndex = 1;
    colMap = {
      subject: firstRowLower.findIndex((c) => c === 'subject' || c === 'course'),
      topic: firstRowLower.findIndex((c) => c === 'topic' || c === 'chapter' || c === 'unit'),
      question: firstRowLower.findIndex(
        (c) => c === 'question' || c === 'stem' || c === 'questiontext'
      ),
      option_a: firstRowLower.findIndex(
        (c) => c === 'optiona' || c === 'a' || c === 'choicea' || c === 'opt1'
      ),
      option_b: firstRowLower.findIndex(
        (c) => c === 'optionb' || c === 'b' || c === 'choiceb' || c === 'opt2'
      ),
      option_c: firstRowLower.findIndex(
        (c) => c === 'optionc' || c === 'c' || c === 'choicec' || c === 'opt3'
      ),
      option_d: firstRowLower.findIndex(
        (c) => c === 'optiond' || c === 'd' || c === 'choiced' || c === 'opt4'
      ),
      correct_answer: firstRowLower.findIndex(
        (c) =>
          c === 'correctanswer' ||
          c === 'correct' ||
          c === 'answer' ||
          c === 'ans' ||
          c === 'key'
      ),
      explanation: firstRowLower.findIndex(
        (c) => c === 'explanation' || c === 'solution' || c === 'rationale'
      ),
      difficulty: firstRowLower.findIndex((c) => c === 'difficulty' || c === 'level'),
    };
  } else if (csvRows[0].length >= 9) {
    // Standard 9 or 10 column row: subject, topic, question, option_a, option_b, option_c, option_d, correct_answer, explanation, difficulty
    colMap = {
      subject: 0,
      topic: 1,
      question: 2,
      option_a: 3,
      option_b: 4,
      option_c: 5,
      option_d: 6,
      correct_answer: 7,
      explanation: 8,
      difficulty: 9,
    };
  }

  for (let i = startIndex; i < csvRows.length; i++) {
    const cells = csvRows[i];
    const rowNum = i + 1;
    if (!cells || cells.every((c) => !c.trim())) continue;

    const getCell = (idx: number) => (idx >= 0 && idx < cells.length ? cells[idx].trim() : '');

    const subject = getCell(colMap.subject) || defaultSubject || 'General';
    const topic = getCell(colMap.topic) || defaultTopic || 'General';
    const question = getCell(colMap.question);
    const option_a = getCell(colMap.option_a);
    const option_b = getCell(colMap.option_b);
    const option_c = getCell(colMap.option_c);
    const option_d = getCell(colMap.option_d);
    const rawCorrect = getCell(colMap.correct_answer);
    const explanation = getCell(colMap.explanation);
    const difficulty = normalizeDifficulty(getCell(colMap.difficulty) || 'medium');

    const correct = normalizeCorrectLetter(rawCorrect, [option_a, option_b, option_c, option_d]);

    if (!question) {
      parseErrors.push({ row: rowNum, message: 'Missing question text' });
      continue;
    }
    if (!option_a || !option_b || !option_c || !option_d) {
      parseErrors.push({ row: rowNum, message: 'All 4 options (option_a..option_d) are required' });
      continue;
    }
    if (!correct) {
      parseErrors.push({
        row: rowNum,
        message: `Invalid correct_answer "${rawCorrect}" (expected A, B, C, or D)`,
      });
      continue;
    }

    const [repairedA, repairedB, repairedC, repairedD] = repairSplitOrGarbledMcqOptions(
      [option_a, option_b, option_c, option_d],
      explanation
    );

    rows.push({
      rowIndex: rowNum,
      subject,
      topic,
      question: convertAsciiMathToLatex(question),
      option_a: convertAsciiMathToLatex(repairedA),
      option_b: convertAsciiMathToLatex(repairedB),
      option_c: convertAsciiMathToLatex(repairedC),
      option_d: convertAsciiMathToLatex(repairedD),
      correct_answer: correct,
      explanation: convertAsciiMathToLatex(explanation),
      difficulty,
    });
  }

  return { rows, parseErrors };
}

/**
 * Uploads any number of rows in chunks (default 100 rows per chunk) with live progress
 * callbacks, per-row error reporting, and resumable state if a chunk encounters a network issue.
 */
export async function runChunkedMcqImport(options: {
  state: ResumableImportState;
  chunkSize?: number;
  onProgress?: (progress: ChunkImportProgress, updatedState: ResumableImportState) => void;
  signal?: AbortSignal;
}): Promise<{
  completed: boolean;
  error?: string;
  state: ResumableImportState;
}> {
  const chunkSize = options.chunkSize || 100;
  const newBatch = options.state.storageMode==='unified-v1'&&!options.state.batchId
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([options.state.universityId,options.state.rows]))))).map(x=>x.toString(16).padStart(2,'0')).join('')
    : null;
  const batchId = options.state.batchId ?? newBatch ?? crypto.randomUUID();
  const state: ResumableImportState = {
    ...options.state,
    batchId,
    rows: Array.isArray(options.state.rows) ? options.state.rows : [],
    errors: Array.isArray(options.state.errors) ? [...options.state.errors] : [],
  };

  const totalRows = state.rows.length;
  const totalChunks = Math.max(1, Math.ceil(totalRows / chunkSize));

  while (state.nextRowOffset < totalRows) {
    if (options.signal?.aborted) {
      return { completed: false, state };
    }

    const chunkStart = state.nextRowOffset;
    const chunkRows = state.rows.slice(chunkStart, chunkStart + chunkSize);
    const currentChunkIndex = Math.floor(chunkStart / chunkSize) + 1;

    try {
      const response = await apiRequest<{
        ok?: boolean;
        success?: boolean;
        universityId?: string;
        imported?: number;
        importedCount?: number;
        failed?: number;
        skippedCount?: number;
        errors?: Array<{ row?: number; rowNumber?: number; message?: string; reason?: string }>;
        rowErrors?: Array<{ row?: number; rowNumber?: number; message?: string; reason?: string }>;
        storage?: {d1:number;neon:number;supabase:number;turso?:number;aiven?:number;convex?:number;appwrite?:number;tidb?:number};
      }>('/api/mcqs/import-chunk', {
        method: 'POST',
        body: JSON.stringify({
          university_id: state.universityId,
          storage_mode: state.storageMode,
          batch_id: batchId,
          default_subject: state.defaultSubject,
          default_topic: state.defaultTopic,
          subject: state.defaultSubject,
          topic: state.defaultTopic,
          chunk_offset: chunkStart,
          chunkOffset: chunkStart,
          // Reusing a chunk after a lost response must not insert another copy.
          rows: chunkRows.map((row, i) => ({
            ...row,
            id: `mcq_import_${batchId}_${chunkStart + i}`,
          })),
        }),
        signal: options.signal,
      });

      const importedInChunk = response.imported ?? response.importedCount;
      const failedInChunk = response.failed ?? response.skippedCount;
      if (
        (response.ok !== true && response.success !== true) ||
        response.universityId !== state.universityId ||
        typeof importedInChunk !== 'number' || !Number.isSafeInteger(importedInChunk) || importedInChunk < 0 ||
        typeof failedInChunk !== 'number' || !Number.isSafeInteger(failedInChunk) || failedInChunk < 0 ||
        importedInChunk + failedInChunk !== chunkRows.length
      ) {
        return { completed: false, state, error: 'The server did not confirm this batch. Resume to retry it safely.' };
      }
      if(state.storageMode==='unified-v1'){
        const split=response.storage;
        if(!split||[split.d1,split.neon,split.supabase,split.turso??0,split.aiven??0,split.convex??0,split.appwrite??0,split.tidb??0].some(n=>!Number.isSafeInteger(n)||n<0)||split.d1+split.neon+split.supabase+(split.turso??0)+(split.aiven??0)+(split.convex??0)+(split.appwrite??0)+(split.tidb??0)!==importedInChunk)return {completed:false,state,error:'Combined import was not confirmed. Resume to retry safely.'};
        const old=state.storage||{d1:0,neon:0,supabase:0};
        state.storage={d1:old.d1+split.d1,neon:old.neon+split.neon,supabase:old.supabase+split.supabase,...(split.turso!==undefined||old.turso!==undefined?{turso:(old.turso??0)+(split.turso??0)}:{}),...(split.aiven!==undefined||old.aiven!==undefined?{aiven:(old.aiven??0)+(split.aiven??0)}:{}),...(split.convex!==undefined||old.convex!==undefined?{convex:(old.convex??0)+(split.convex??0)}:{}),...(split.appwrite!==undefined||old.appwrite!==undefined?{appwrite:(old.appwrite??0)+(split.appwrite??0)}:{}),...(split.tidb!==undefined||old.tidb!==undefined?{tidb:(old.tidb??0)+(split.tidb??0)}:{})};
      }
      state.importedCount += importedInChunk;
      state.failedCount += failedInChunk;

      const rawErrs = Array.isArray(response.errors)
        ? response.errors
        : Array.isArray(response.rowErrors)
        ? response.rowErrors
        : [];
      for (const e of rawErrs) {
        state.errors.push({
          row: Number(e?.row ?? e?.rowNumber ?? 0),
          message: String(e?.message ?? e?.reason ?? 'Validation error'),
        });
      }
    } catch (err) {
      if (options.signal?.aborted) return { completed: false, state };
      return { completed: false, state, error: (err instanceof Error ? err.message+' ' : '')+'Resume the same batch to retry safely.' };
    }

    state.nextRowOffset = chunkStart + chunkRows.length;

    if (options.onProgress) {
      options.onProgress(
        {
          importedCount: state.importedCount,
          failedCount: state.failedCount,
          processedRows: state.nextRowOffset,
          totalRows,
          currentChunkIndex,
          totalChunks,
          errors: state.errors,
        },
        { ...state, errors: [...state.errors] }
      );
    }

    // Yield to browser between chunks so UI counter & progress bar stay 60fps smooth
    await new Promise((resolve) => setTimeout(resolve, 15));
  }

  return { completed: true, state };
}

// ============================================================================
// University-Specific Test Specifications & D1 Cockpit Attempt Tracking
// (Strictly D1 — Zero Firebase reads or writes)
// ============================================================================

export interface D1UniversityTestSpec {
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  markingLabel: string;
  patternLabel: string;
}

const UNIVERSITY_SPEC_MAP: Record<string, D1UniversityTestSpec> = {
  'fast-nuces': {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0.25,
    markingLabel: '+1 / -0.25',
    patternLabel: 'Adv. Math · Basic Math · Physics · English · IQ',
  },
  'nust-net': {
    durationMinutes: 180,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (No Negative)',
    patternLabel: 'Mathematics (50%) · Physics (30%) · English (20%)',
  },
  'net-nust': {
    durationMinutes: 180,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (No Negative)',
    patternLabel: 'Mathematics (50%) · Physics (30%) · English (20%)',
  },
  ned: {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (No Negative)',
    patternLabel: 'Mathematics/Biology · Physics · Chemistry/CS · English',
  },
  giki: {
    durationMinutes: 120,
    positiveMarks: 3,
    negativeMarks: 1,
    markingLabel: '+3 / -1',
    patternLabel: 'Mathematics · Physics · English',
  },
  pieas: {
    durationMinutes: 180,
    positiveMarks: 3,
    negativeMarks: 1,
    markingLabel: '+3 / -1',
    patternLabel: 'Mathematics · Physics · Chemistry/CS · English',
  },
  comsats: {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (NTS NAT)',
    patternLabel: 'Verbal · Analytical · Quantitative · Subject',
  },
  'uet-ecat': {
    durationMinutes: 100,
    positiveMarks: UET_ECAT_SCORING.correctMarks,
    negativeMarks: UET_ECAT_SCORING.wrongPenalty,
    markingLabel: '+4 / 0',
    patternLabel: 'Mathematics/Biology · Physics · Chemistry/CS · English',
  },
  mdcat: {
    durationMinutes: 210,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (PMDC)',
    patternLabel: 'Biology · Chemistry · Physics · English · Logical Reasoning',
  },
  nums: {
    durationMinutes: 150,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0',
    patternLabel: 'Biology · Chemistry · Physics · English',
  },
  'aga-khan': {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0.25,
    markingLabel: '+1 / -0.25',
    patternLabel: 'Biology · Chemistry · Physics · Science & Math Reasoning',
  },
  etea: {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0',
    patternLabel: 'Mathematics/Biology · Physics · Chemistry · English',
  },
  itu: {
    durationMinutes: 90,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0',
    patternLabel: 'Analytical · Quantitative · Mathematics · Computer Science',
  },
  bahria: {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (CBT)',
    patternLabel: 'Verbal · Quantitative · Analytical · Physics · Mathematics',
  },
  'air-university': {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (CBT)',
    patternLabel: 'Verbal · Analytical · Quantitative · Physics · Mathematics',
  },
  lums: {
    durationMinutes: 150,
    positiveMarks: 1,
    negativeMarks: 0.25,
    markingLabel: '+1 / -0.25 (LCAT)',
    patternLabel: 'Verbal Reasoning · Quantitative Reasoning · Scientific Aptitude',
  },
  'iba-karachi': {
    durationMinutes: 120,
    positiveMarks: 4,
    negativeMarks: 1,
    markingLabel: '+4 / -1',
    patternLabel: 'Mathematics · English Grammar & Comprehension',
  },
  sat: {
    durationMinutes: 134,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (Digital SAT)',
    patternLabel: 'Reading & Writing · Math',
  },
  ca: {
    durationMinutes: 120,
    positiveMarks: 1,
    negativeMarks: 0,
    markingLabel: '+1 / 0 (ICAP PRC)',
    patternLabel: 'Quantitative Methods · Accounting · Economics · Business Writing',
  },
  acca: {
    durationMinutes: 120,
    positiveMarks: 2,
    negativeMarks: 0,
    markingLabel: '+2 / 0 (Applied Knowledge)',
    patternLabel: 'Business & Technology · Management Accounting · Financial Accounting',
  },
};

const UNIVERSITY_SPEC_ALIASES: Record<string, string> = {
  'ned-university': 'ned',
  'lums-lcat': 'lums',
  'bahria-university': 'bahria',
  aku: 'aga-khan',
  ecat: 'uet-ecat',
};

function resolveUniversitySpecKey(uni: D1UniversityRow): string {
  const raw = (uni.slug || uni.id.replace(/^uni_/, '').replace(/_/g, '-')).toLowerCase().trim();
  return UNIVERSITY_SPEC_ALIASES[raw] || raw;
}

export function hasOfficialUniversityTestSpec(uni: D1UniversityRow): boolean {
  const key = resolveUniversitySpecKey(uni);
  return Boolean(UNIVERSITY_SPEC_MAP[key]);
}

export function getUniversityTestSpec(uni: D1UniversityRow): D1UniversityTestSpec {
  const key = resolveUniversitySpecKey(uni);
  return (
    UNIVERSITY_SPEC_MAP[key] || {
      durationMinutes: 90,
      positiveMarks: 1,
      negativeMarks: 0,
      markingLabel: '+1 / 0',
      patternLabel: 'Core University Entry Test Pattern',
    }
  );
}

export interface D1AttemptTopicBreakdown {
  subject: string;
  topic: string;
  answered: number;
  correct: number;
}

interface D1UniversityAttemptBase {
  id: string;
  universityId: string;
  universityName: string;
  universitySlug: string;
  subject: string;
  topic: string;
  totalQuestions: number;
  createdAt: string;
  startedAt?: string;
  durationSeconds: number;
}

export interface D1CompletedUniversityAttempt extends D1UniversityAttemptBase {
  status?: 'completed'; // Older locally saved scores have no explicit status.
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  score: number;
  maxScore: number;
  accuracy: number;
  markingLabel: string;
  topicBreakdown: D1AttemptTopicBreakdown[];
}

export interface D1AbandonedUniversityAttempt extends D1UniversityAttemptBase {
  status: 'abandoned';
}

export type D1UniversityAttemptRecord = D1CompletedUniversityAttempt | D1AbandonedUniversityAttempt;

export interface D1WeakChapterItem {
  id: string;
  universityId: string;
  universityName: string;
  universitySlug: string;
  subject: string;
  topic: string;
  answered: number;
  correct: number;
  accuracy: number;
  isUniversityLive: boolean;
}

function getD1AttemptsStorageKey(uid?: string): string {
  return `boardly_d1_cockpit_attempts_v2_${uid || 'guest'}`;
}

export function loadD1UniversityAttempts(uid?: string): D1UniversityAttemptRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(getD1AttemptsStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveD1AbandonedUniversityAttempt(
  uid: string,
  attempt: D1AbandonedUniversityAttempt,
): void {
  const existing = loadD1UniversityAttempts(uid);
  const next = prependUniqueAttempt(existing, attempt);
  if (next === existing) return;
  window.localStorage.setItem(getD1AttemptsStorageKey(uid), JSON.stringify(next));
  window.dispatchEvent(new CustomEvent('boardly-d1-attempts-updated'));
}

export function saveD1UniversityAttempt(
  uid: string | undefined,
  attempt: Omit<D1CompletedUniversityAttempt, 'id' | 'createdAt'>,
  session?: { attemptId: string; answeredIds: string[]; startedAt?: number }
): D1CompletedUniversityAttempt {
  const record: D1CompletedUniversityAttempt = {
    ...attempt,
    id: session?.attemptId || `d1_att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    ...(session?.startedAt ? {startedAt:new Date(session.startedAt).toISOString()} : {}),
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const existing = loadD1UniversityAttempts(uid);
      const previous = existing.find((entry) => entry.id === record.id);
      if (previous && previous.status !== 'abandoned') return previous;
      const next = prependUniqueAttempt(existing, record);
      window.localStorage.setItem(getD1AttemptsStorageKey(uid), JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('boardly-d1-attempts-updated'));
    } catch {
      // Non-fatal
    }
  }
  recordCompletedPracticeForStreak(uid, {
    mcqsSolved: record.answeredCount,
    attemptId: record.id,
    completedAt: record.createdAt,
    source: 'd1',
  });

  // Track answered MCQs atomically in Boardly Streak (idempotent by question ID)
  try {
    const answeredIds = [...new Set(session?.answeredIds || [])].filter(Boolean);
    if (answeredIds.length > 0) void trackStreakBatch('mcq', answeredIds).catch(() => {});
  } catch {
    // Streak tracking must never break D1 test completion
  }
  if (typeof window !== 'undefined' && (!auth.currentUser || (uid && uid.startsWith('guest_')))) {
    const savedGuestToken =
      window.localStorage?.getItem('boardly_guest_session_token') ||
      window.localStorage?.getItem('boardly_guest_session_backup_v1') ||
      '';
    fetch('/api/auth/guest/attempts', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(savedGuestToken ? { 'X-Guest-Session': savedGuestToken } : {}),
      },
      body: JSON.stringify({
        action: 'submit',
        attempt: {
          ...record,
          uid: uid || 'guest',
          userId: uid || 'guest',
          status: 'completed',
          university: record.universityName,
          percentage: record.accuracy,
          correctAnswers: record.correctCount,
          wrongAnswers: record.wrongCount,
          unanswered: Math.max(0, record.totalQuestions - record.answeredCount),
          timeTakenSeconds: record.durationSeconds,
          submittedAt: record.createdAt,
        },
        questionsSolvedDelta: record.answeredCount,
      }),
    }).catch(() => {});
  }
  return record;
}

export function computeD1CockpitStats(
  uid: string | undefined,
  universities: D1UniversityRow[]
): {
  questionsSolved: number;
  todayTestsCount: number;
  todayCompletedTestsCount: number;
  weakChapters: D1WeakChapterItem[];
  recentAttempts: D1UniversityAttemptRecord[];
} {
  const attempts = loadD1UniversityAttempts(uid);
  const safeUnis = Array.isArray(universities) ? universities : [];
  const uniMap = new Map<string, D1UniversityRow>();
  for (const u of safeUnis) {
    uniMap.set(u.id, u);
    uniMap.set(u.slug.toLowerCase(), u);
  }

  let questionsSolved = 0;
  let todayTestsCount = 0;
  let todayCompletedTestsCount = 0;
  const todayStr = getPKTDateKey();

  const chapterMap = new Map<
    string,
    {
      universityId: string;
      universityName: string;
      universitySlug: string;
      subject: string;
      topic: string;
      answered: number;
      correct: number;
    }
  >();

  for (const att of attempts) {
    const isToday = typeof att.createdAt === 'string' && getPKTDateKey(Date.parse(att.createdAt)) === todayStr;
    const startDate = att.startedAt || att.createdAt;
    if (typeof startDate === 'string' && getPKTDateKey(Date.parse(startDate)) === todayStr) todayTestsCount += 1;
    if (att.status === 'abandoned') continue;
    if (isToday) todayCompletedTestsCount += 1;
    questionsSolved += Number(att.answeredCount || 0);

    const breakdown = Array.isArray(att.topicBreakdown) ? att.topicBreakdown : [];
    for (const item of breakdown) {
      if (!item || Number(item.answered || 0) <= 0) continue;
      const key = `${att.universityId}::${item.subject}::${item.topic}`;
      const prev = chapterMap.get(key);
      if (prev) {
        prev.answered += Number(item.answered || 0);
        prev.correct += Number(item.correct || 0);
      } else {
        chapterMap.set(key, {
          universityId: att.universityId,
          universityName: att.universityName,
          universitySlug: att.universitySlug,
          subject: item.subject || 'General',
          topic: item.topic || 'General',
          answered: Number(item.answered || 0),
          correct: Number(item.correct || 0),
        });
      }
    }
  }

  const weakChapters: D1WeakChapterItem[] = Array.from(chapterMap.entries())
    .map(([key, c]) => {
      const accuracy = c.answered > 0 ? Math.round((c.correct / c.answered) * 100) : 0;
      const uni =
        uniMap.get(c.universityId) || uniMap.get((c.universitySlug || '').toLowerCase());
      const isUniversityLive = Boolean(uni && Number(uni.mcq_count || 0) > 0);
      return {
        id: key,
        universityId: c.universityId,
        universityName: uni?.name || c.universityName,
        universitySlug: uni?.slug || c.universitySlug,
        subject: c.subject,
        topic: c.topic,
        answered: c.answered,
        correct: c.correct,
        accuracy,
        isUniversityLive,
      };
    })
    .filter((c) => c.answered > 0 && c.accuracy < 80)
    .sort((a, b) => a.accuracy - b.accuracy || b.answered - a.answered)
    .slice(0, 5);

  return {
    questionsSolved,
    todayTestsCount,
    todayCompletedTestsCount,
    weakChapters,
    recentAttempts: attempts.slice(0, 5),
  };
}

