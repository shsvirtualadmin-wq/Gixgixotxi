import { GRAND_LINE_NAME, formatMockCircuitDescription, formatMockCircuitTitle } from '../../src/constants/branding';
import type { Env } from '../../cloudflare/worker';
import {
  DEFAULT_OG_IMAGE,
  formatSeoTitle,
  isPublicHttpsImageUrl,
  resolveStaticOrPatternRouteMeta,
} from '../../src/utils/routeSeoMeta';
import { stripMarkdown } from '../../src/utils/stripMarkdown';

const CANONICAL_ORIGIN = 'https://boardly.cfd';
const DEFAULT_SITE_NAME = 'Boardly';
const DEFAULT_TITLE = 'Boardly — Smart Exam Prep & Student Community';
const DEFAULT_DESCRIPTION =
  'Practice MDCAT, NUST NET, UET ECAT, FAST, GIKI, and FSc MCQs with free study notes, formulas, and past papers on Boardly.';
const DEFAULT_PROJECT_ID = 'gen-lang-client-0365509316';
const DEFAULT_DATABASE_ID = 'ai-studio-gixgixotxi-25287ca6-33a1-49f8-8867-70061120a712';
const LOOKUP_TIMEOUT_MS = 2000;
const MAX_OG_IMAGE_BYTES = 300 * 1024; // 300 KB
const MAX_DESCRIPTION_CHARS = 150;

export const SOCIAL_CRAWLER_UA_PATTERN =
  /(WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot)/i;

export interface CrawlerPreviewMeta {
  title: string;
  description: string;
  ogImage: string;
  ogUrl: string;
  ogType: 'website' | 'article' | 'profile';
  siteName: string;
  isDefaultImage: boolean;
}

export function isSocialCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return SOCIAL_CRAWLER_UA_PATTERN.test(userAgent);
}

const STATIC_EXTENSION_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|pdf|json|xml|txt|webmanifest|wasm)$/i;

export function isStaticAssetPathname(pathname: string): boolean {
  if (!pathname) return false;
  if (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/og/') ||
    pathname.startsWith('/fonts/') ||
    pathname.startsWith('/.well-known/')
  ) {
    return true;
  }
  return STATIC_EXTENSION_RE.test(pathname);
}

const PRIVATE_ROUTE_PREFIXES = [
  '/dashboard',
  '/ai',
  '/ai-chat',
  '/ai-mentor',
  '/ai-tutor',
  '/ai-study',
  '/study-buddy',
  '/streak',
  '/streaks',
  '/boardly-streak',
  '/messages',
  '/chats',
  '/chat',
  '/settings',
  '/account',
  '/profile/edit',
  '/wallet',
  '/checkout',
  '/notifications',
  '/saved',
  '/bookmarks',
  '/practice',
  '/test',
  '/results',
  '/admin',
  '/superadmin',
  '/login',
  '/signup',
  '/forgot-password',
  '/verify-email',
  '/onboarding',
  '/commons/new',
  '/join',
];

export function isPrivatePreviewRoute(pathname: string): boolean {
  const clean = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (clean === '/profile') return true;
  if (/^\/(?:grand-line\/tests?|tests)\/[^/]+\/(?:run|result|redo|retake)(?:\/|$)/i.test(clean)) {
    return true;
  }
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function truncateDescription(raw: string, maxChars = MAX_DESCRIPTION_CHARS): string {
  const cleaned = stripMarkdown(String(raw || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return DEFAULT_DESCRIPTION.slice(0, maxChars);
  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, Math.max(1, maxChars - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice;
  return `${base.replace(/[\s\-–—|:;,./]+$/, '').trim()}…`;
}

export function buildGenericBoardlyPreview(canonicalUrl = `${CANONICAL_ORIGIN}/`): CrawlerPreviewMeta {
  return {
    title: DEFAULT_TITLE,
    description: truncateDescription(DEFAULT_DESCRIPTION, MAX_DESCRIPTION_CHARS),
    ogImage: DEFAULT_OG_IMAGE,
    ogUrl: canonicalUrl,
    ogType: 'website',
    siteName: DEFAULT_SITE_NAME,
    isDefaultImage: true,
  };
}

/**
 * Extracts the canonical post id from the start of `/commons/post/<id>-<slug>` or `/material/<id>-<slug>`.
 */
export function extractPostIdFromSlugParam(rawSlugParam: string): string {
  const decoded = decodeURIComponent(String(rawSlugParam || '').trim()).replace(/^\/+|\/+$/g, '');
  if (!decoded) return '';

  // Known Boardly post id formats: post_<ts>_<rand>, commons_anon_topic_<n>, etc.
  const knownPrefixMatch = decoded.match(
    /^((?:post|commons_anon_topic|material|note|doubt)_[a-zA-Z0-9_]+)(?:-|$)/i
  );
  if (knownPrefixMatch?.[1]) {
    return knownPrefixMatch[1];
  }

  // UUID format at the start
  const uuidMatch = decoded.match(
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-|$)/i
  );
  if (uuidMatch?.[1]) {
    return uuidMatch[1];
  }

  // Firestore auto-ID (20 alphanumeric chars) followed by `-slug`
  const firestoreIdMatch = decoded.match(/^([a-zA-Z0-9]{16,28})-/);
  if (firestoreIdMatch?.[1]) {
    return firestoreIdMatch[1];
  }

  // Generic leading id token before first hyphen
  const firstDash = decoded.indexOf('-');
  if (firstDash > 0) {
    return decoded.slice(0, firstDash);
  }
  return decoded;
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function decodeFirestoreDoc(docJson: any): Record<string, any> | null {
  if (!docJson || typeof docJson !== 'object' || !docJson.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(docJson.fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function fetchWithDeadline(
  url: string,
  init: RequestInit,
  deadlineMs: number
): Promise<Response | null> {
  const remaining = deadlineMs - Date.now();
  if (remaining <= 40) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remaining);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirestoreDocument(
  collectionPath: string,
  docId: string,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<Record<string, any> | null> {
  const cleanId = String(docId || '').trim();
  if (!cleanId) return null;
  const projectId =
    (env as any)?.FIREBASE_PROJECT_ID ||
    (env as any)?.VITE_FIREBASE_PROJECT_ID ||
    DEFAULT_PROJECT_ID;
  const dbId =
    (env as any)?.FIREBASE_DATABASE_ID ||
    (env as any)?.VITE_FIREBASE_DATABASE_ID ||
    DEFAULT_DATABASE_ID;
  const restUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/${encodeURIComponent(dbId)}/documents/${collectionPath}/${encodeURIComponent(cleanId)}`;

  const resp = await fetchWithDeadline(
    restUrl,
    { method: 'GET', headers: { Accept: 'application/json' } },
    deadlineMs
  );
  if (!resp || !resp.ok) return null;
  const json = await resp.json().catch(() => null);
  return decodeFirestoreDoc(json);
}

async function queryFirestorePublicProfileByUsername(
  usernameLower: string,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<Record<string, any> | null> {
  const clean = String(usernameLower || '').trim().toLowerCase().replace(/^@+/, '');
  if (!clean) return null;
  const projectId =
    (env as any)?.FIREBASE_PROJECT_ID ||
    (env as any)?.VITE_FIREBASE_PROJECT_ID ||
    DEFAULT_PROJECT_ID;
  const dbId =
    (env as any)?.FIREBASE_DATABASE_ID ||
    (env as any)?.VITE_FIREBASE_DATABASE_ID ||
    DEFAULT_DATABASE_ID;
  const queryUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

  const resp = await fetchWithDeadline(
    queryUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'publicProfiles' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'usernameLower' },
              op: 'EQUAL',
              value: { stringValue: clean },
            },
          },
          limit: 1,
        },
      }),
    },
    deadlineMs
  );
  if (!resp || !resp.ok) return null;
  const rows = (await resp.json().catch(() => null)) as Array<{ document?: any }> | null;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return decodeFirestoreDoc(rows[0]?.document);
}

function normalizeCandidateImageUrl(rawUrl: unknown, origin: string): string | null {
  const val = String(rawUrl || '').trim();
  if (!val) return null;
  if (/\.svg(\?|$)/i.test(val)) return null;
  if (val.startsWith('data:') || val.startsWith('blob:')) return null;

  if (val.startsWith('https://')) {
    return isPublicHttpsImageUrl(val) ? val : null;
  }

  // Convert public relative image paths (excluding /api/ private endpoints) to absolute HTTPS URL
  if (val.startsWith('/') && !val.startsWith('//') && !val.startsWith('/api/')) {
    const abs = `${origin.startsWith('https://') ? origin : CANONICAL_ORIGIN}${val}`;
    return isPublicHttpsImageUrl(abs) ? abs : null;
  }
  return null;
}

async function resolveSafeOgImage(
  candidateUrls: Array<string | null | undefined>,
  origin: string,
  deadlineMs: number
): Promise<{ url: string; isDefault: boolean }> {
  for (const raw of candidateUrls) {
    const normalized = normalizeCandidateImageUrl(raw, origin);
    if (!normalized) continue;
    // Verify image is reachable and under 300 KB if we still have time budget
    if (deadlineMs - Date.now() > 200) {
      const headResp = await fetchWithDeadline(normalized, { method: 'HEAD' }, deadlineMs);
      if (!headResp || !headResp.ok) continue;
      const ct = (headResp.headers.get('content-type') || '').toLowerCase();
      if (ct && (!ct.startsWith('image/') || ct.includes('svg'))) continue;
      const len = Number(headResp.headers.get('content-length') || '0');
      if (len > MAX_OG_IMAGE_BYTES) continue;
      return { url: normalized, isDefault: false };
    }
    return { url: normalized, isDefault: false };
  }
  return { url: DEFAULT_OG_IMAGE, isDefault: true };
}

function extractImageCandidatesFromFiles(files: any): string[] {
  if (!Array.isArray(files)) return [];
  const out: string[] = [];
  for (const f of files) {
    if (!f || typeof f !== 'object') continue;
    const url = String(f.url || f.downloadUrl || '').trim();
    if (!url) continue;
    const mime = String(f.type || '').toLowerCase();
    const nameOrUrl = String(f.name || url);
    const isRaster =
      (mime.startsWith('image/') && !mime.includes('svg')) ||
      /\.(png|jpe?g|webp|gif)(\?|$)/i.test(nameOrUrl);
    if (isRaster) {
      out.push(url);
    }
  }
  return out;
}

async function lookupPublicPost(
  slugPart: string,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<{
  id: string;
  slug: string;
  title: string;
  description: string;
  subject: string;
  imageCandidates: string[];
} | null> {
  const postId = extractPostIdFromSlugParam(slugPart);
  if (!postId && !slugPart) return null;

  // 1. Primary source used by the app today: Cloudflare D1 `posts` table
  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        `SELECT id, slug, title, description, subject, files_json, is_hidden, status
         FROM posts
         WHERE (id = ? OR slug = ?) AND COALESCE(is_hidden, 0) = 0
         LIMIT 1`
      )
        .bind(postId, slugPart)
        .first<Record<string, any>>();

      if (row && String(row.title || '').trim()) {
        let files: any[] = [];
        try {
          files = typeof row.files_json === 'string' ? JSON.parse(row.files_json) : [];
        } catch {
          files = [];
        }
        return {
          id: String(row.id || postId),
          slug: String(row.slug || slugPart || postId),
          title: String(row.title).trim(),
          description: String(row.description || ''),
          subject: String(row.subject || 'Boardly Commons'),
          imageCandidates: extractImageCandidatesFromFiles(files),
        };
      }
    } catch {
      // Fall through to Firestore REST lookup
    }
  }

  // 2. Fallback: Firestore REST `commonsPosts/{postId}` (only public/published posts)
  const fsDoc = await fetchFirestoreDocument('commonsPosts', postId, env, deadlineMs);
  if (fsDoc && String(fsDoc.title || '').trim()) {
    const status = String(fsDoc.status || 'published').toLowerCase();
    const isHidden = fsDoc.isHidden === true || fsDoc.is_hidden === true;
    if (!isHidden && (status === 'published' || status === '')) {
      const imageCandidates = [
        ...extractImageCandidatesFromFiles(fsDoc.files),
        typeof fsDoc.imageUrl === 'string' ? fsDoc.imageUrl : '',
      ].filter(Boolean);
      return {
        id: postId,
        slug: String(fsDoc.slug || slugPart || postId),
        title: String(fsDoc.title).trim(),
        description: String(fsDoc.description || fsDoc.body || fsDoc.content || ''),
        subject: String(fsDoc.subject || 'Boardly Commons'),
        imageCandidates,
      };
    }
  }

  return null;
}

async function lookupPublicGrandLineTest(
  testSlugOrId: string,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<{ title: string; description: string } | null> {
  const clean = decodeURIComponent(String(testSlugOrId || '').trim());
  if (!clean) return null;
  const idGuess = extractPostIdFromSlugParam(clean);

  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        `SELECT id, title, description, subject, question_count, status
         FROM captain_tests
         WHERE (id = ? OR id = ?) AND LOWER(COALESCE(status, '')) != 'draft'
         LIMIT 1`
      )
        .bind(clean, idGuess)
        .first<Record<string, any>>();
      if (row && String(row.title || '').trim()) {
        const displayTitle = formatMockCircuitTitle(String(row.title).trim(), String(row.id));
        const qCount = Number(row.question_count || 0);
        const subj = String(row.subject || '').trim();
        const fallbackDesc =
          `Take ${displayTitle}` +
          (subj ? ` (${subj})` : '') +
          (qCount > 0 ? ` — ${qCount} verified MCQs` : '') +
          ` on ${GRAND_LINE_NAME}.`;
        return {
          title: displayTitle,
          description: formatMockCircuitDescription(String(row.description || '').trim(), String(row.id)) || fallbackDesc,
        };
      }
    } catch {
      // Fall through to Firestore
    }
  }

  const fsDoc = await fetchFirestoreDocument('grandLineTests', clean, env, deadlineMs);
  if (fsDoc && String(fsDoc.title || '').trim() && String(fsDoc.status || '').toLowerCase() !== 'draft') {
    const displayTitle = formatMockCircuitTitle(String(fsDoc.title).trim(), idGuess);
    return {
      title: displayTitle,
      description:
        formatMockCircuitDescription(String(fsDoc.description || '').trim(), idGuess) ||
        `Take ${displayTitle} — a verified timed drill on ${GRAND_LINE_NAME}.`,
    };
  }

  return null;
}

async function lookupPublicFormula(
  subPath: string,
  env: Partial<Env> | undefined
): Promise<{ title: string; description: string } | null> {
  if (!env?.DB) return null;
  const parts = subPath.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts.length === 0) return null;
  const target = parts[parts.length - 1];

  try {
    const formula = await env.DB.prepare(
      `SELECT title, summary, description, subject, chapter
       FROM formulas
       WHERE (id = ? OR slug = ?) AND COALESCE(is_live, 1) = 1
       LIMIT 1`
    )
      .bind(target, target)
      .first<Record<string, any>>();
    if (formula && String(formula.title || '').trim()) {
      const desc =
        String(formula.summary || formula.description || '').trim() ||
        `${formula.title} formula, variables, and exam tips for ${formula.subject || 'FSc & entry tests'} on Boardly Formula Vault.`;
      return {
        title: `${String(formula.title).trim()} — Formula Vault`,
        description: desc,
      };
    }
  } catch {
    // Try category/chapter table
  }

  try {
    const cat = await env.DB.prepare(
      `SELECT name, description FROM categories WHERE id = ? OR slug = ? LIMIT 1`
    )
      .bind(parts[0], parts[0])
      .first<Record<string, any>>();
    if (cat && String(cat.name || '').trim()) {
      return {
        title: `${String(cat.name).trim()} Formulas — Boardly Formula Vault`,
        description:
          String(cat.description || '').trim() ||
          `Browse high-yield ${cat.name} formulas, equations, and quick revision sheets on Boardly.`,
      };
    }
  } catch {
    // Ignore D1 schema variance
  }

  return null;
}

async function lookupPublicProfile(
  handleOrUid: string,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<{ displayName: string; bio: string } | null> {
  const clean = decodeURIComponent(String(handleOrUid || '').trim()).replace(/^@+/, '');
  if (!clean) return null;

  // Resolve username -> uid via D1 if available, then read ONLY publicProfiles (never private users doc)
  let resolvedUid = clean;
  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        `SELECT uid FROM user_usernames WHERE LOWER(username) = ? LIMIT 1`
      )
        .bind(clean.toLowerCase())
        .first<{ uid?: string }>();
      if (row?.uid) {
        resolvedUid = String(row.uid).trim();
      }
    } catch {
      // Ignore
    }
  }

  const byId = await fetchFirestoreDocument('publicProfiles', resolvedUid, env, deadlineMs);
  const profileDoc =
    byId || (await queryFirestorePublicProfileByUsername(clean.toLowerCase(), env, deadlineMs));

  if (profileDoc) {
    const displayName = String(
      profileDoc.displayName || profileDoc.display_name || profileDoc.username || ''
    ).trim();
    if (displayName) {
      const bio =
        String(profileDoc.bio || '').trim() ||
        `View ${displayName}'s public study notes, shared resources, and community profile on Boardly.`;
      return { displayName, bio };
    }
  }
  return null;
}

async function resolvePreviewMetaInternal(
  url: URL,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<CrawlerPreviewMeta> {
  const origin = url.origin.startsWith('https://') ? url.origin : CANONICAL_ORIGIN;
  const cleanPath = (url.pathname || '/').replace(/\/+$/, '') || '/';
  const canonicalUrl = cleanPath === '/' ? `${CANONICAL_ORIGIN}/` : `${CANONICAL_ORIGIN}${cleanPath}`;

  // 1. Private pages -> generic Boardly branded preview ONLY, never any user data
  if (isPrivatePreviewRoute(cleanPath)) {
    return buildGenericBoardlyPreview(`${CANONICAL_ORIGIN}/`);
  }

  // 2. Public Commons Post or Study Material: /commons/post/<id>-<slug> or /material/<id>-<slug>
  if (
    cleanPath.startsWith('/commons/post/') ||
    (cleanPath.startsWith('/material/') && !cleanPath.startsWith('/material/subject/'))
  ) {
    const isMaterial = cleanPath.startsWith('/material/');
    const slugPart = cleanPath.slice(isMaterial ? '/material/'.length : '/commons/post/'.length);
    const post = await lookupPublicPost(slugPart, env, deadlineMs);
    if (post) {
      const img = await resolveSafeOgImage(post.imageCandidates, origin, deadlineMs);
      const descFallback = `Read "${post.title}" (${post.subject}) study notes and discussion on Boardly Commons.`;
      return {
        title: formatSeoTitle(post.title, 65),
        description: truncateDescription(post.description || descFallback, MAX_DESCRIPTION_CHARS),
        ogImage: img.url,
        ogUrl: isMaterial
          ? `${CANONICAL_ORIGIN}/material/${post.slug}`
          : `${CANONICAL_ORIGIN}/commons/post/${post.slug}`,
        ogType: 'article',
        siteName: DEFAULT_SITE_NAME,
        isDefaultImage: img.isDefault,
      };
    }
  }

  // 3. Public Grand Line Tests: /grand-line/test/<id>, /grand-line/tests/<id>, /tests/<id>
  const testMatch = cleanPath.match(/^\/(?:grand-line\/tests?|tests)\/([^/]+)$/i);
  if (testMatch?.[1]) {
    const test = await lookupPublicGrandLineTest(testMatch[1], env, deadlineMs);
    if (test) {
      return {
        title: formatSeoTitle(`${test.title} — ${GRAND_LINE_NAME}`, 65),
        description: truncateDescription(test.description, MAX_DESCRIPTION_CHARS),
        ogImage: DEFAULT_OG_IMAGE,
        ogUrl: canonicalUrl,
        ogType: 'website',
        siteName: DEFAULT_SITE_NAME,
        isDefaultImage: true,
      };
    }
  }

  // 4. Public Formula Vault: /formulas or /formulas/<...>
  if (cleanPath === '/formulas') {
    return {
      title: 'Formula Vault — Physics, Chemistry & Math Formulas | Boardly',
      description: truncateDescription(
        'High-yield FSc, MDCAT, NUST NET, and ECAT formulas organized by subject and chapter with quick revision cards on Boardly.',
        MAX_DESCRIPTION_CHARS
      ),
      ogImage: DEFAULT_OG_IMAGE,
      ogUrl: canonicalUrl,
      ogType: 'website',
      siteName: DEFAULT_SITE_NAME,
      isDefaultImage: true,
    };
  }
  if (cleanPath.startsWith('/formulas/')) {
    const subPath = cleanPath.slice('/formulas/'.length);
    const formula = await lookupPublicFormula(subPath, env);
    if (formula) {
      return {
        title: formatSeoTitle(formula.title, 65),
        description: truncateDescription(formula.description, MAX_DESCRIPTION_CHARS),
        ogImage: DEFAULT_OG_IMAGE,
        ogUrl: canonicalUrl,
        ogType: 'website',
        siteName: DEFAULT_SITE_NAME,
        isDefaultImage: true,
      };
    }
  }

  // 5. Public Profiles: /u/<username>, /profile/<uidOrUsername>, /examiners/<uidOrUsername>
  const profileMatch = cleanPath.match(/^\/(?:u|profile|examiners)\/([^/]+)$/i);
  if (
    profileMatch?.[1] &&
    profileMatch[1].toLowerCase() !== 'leaderboard' &&
    profileMatch[1].toLowerCase() !== 'apply'
  ) {
    const prof = await lookupPublicProfile(profileMatch[1], env, deadlineMs);
    if (prof) {
      return {
        title: formatSeoTitle(`${prof.displayName} — Student Profile`, 65),
        description: truncateDescription(prof.bio, MAX_DESCRIPTION_CHARS),
        ogImage: DEFAULT_OG_IMAGE,
        ogUrl: canonicalUrl,
        ogType: 'profile',
        siteName: DEFAULT_SITE_NAME,
        isDefaultImage: true,
      };
    }
  }

  // 6. All other public static/pattern routes (MCQs, subjects, commons, grand-line, about, pricing, etc.)
  const routeMeta = resolveStaticOrPatternRouteMeta(cleanPath, url.search);
  return {
    title: formatSeoTitle(routeMeta.title, 65),
    description: truncateDescription(routeMeta.description, MAX_DESCRIPTION_CHARS),
    ogImage: isPublicHttpsImageUrl(routeMeta.ogImage) ? routeMeta.ogImage : DEFAULT_OG_IMAGE,
    ogUrl: routeMeta.canonicalUrl || canonicalUrl,
    ogType: routeMeta.ogType || 'website',
    siteName: DEFAULT_SITE_NAME,
    isDefaultImage: routeMeta.ogImage === DEFAULT_OG_IMAGE,
  };
}

export async function resolveCrawlerPreviewMeta(
  url: URL,
  env: Partial<Env> | undefined
): Promise<CrawlerPreviewMeta> {
  const deadlineMs = Date.now() + LOOKUP_TIMEOUT_MS;
  const fallback = buildGenericBoardlyPreview(`${CANONICAL_ORIGIN}/`);

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<CrawlerPreviewMeta>((resolve) => {
    timeoutHandle = setTimeout(() => resolve(fallback), LOOKUP_TIMEOUT_MS);
  });

  try {
    const resolved = await Promise.race([
      resolvePreviewMetaInternal(url, env, deadlineMs).catch(() => fallback),
      timeoutPromise,
    ]);
    return resolved || fallback;
  } catch {
    return fallback;
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }
}

function buildInjectedMetaHtml(meta: CrawlerPreviewMeta): string {
  const title = escapeHtmlAttr(meta.title);
  const desc = escapeHtmlAttr(meta.description);
  const url = escapeHtmlAttr(meta.ogUrl);
  const img = escapeHtmlAttr(meta.ogImage);
  const type = escapeHtmlAttr(meta.ogType);
  const siteName = escapeHtmlAttr(meta.siteName || DEFAULT_SITE_NAME);

  const dimensionTags = meta.isDefaultImage
    ? `\n    <meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />`
    : '';

  return [
    `    <title>${title}</title>`,
    `    <meta name="description" content="${desc}" />`,
    `    <link rel="canonical" href="${url}" />`,
    `    <meta property="og:site_name" content="${siteName}" />`,
    `    <meta property="og:type" content="${type}" />`,
    `    <meta property="og:url" content="${url}" />`,
    `    <meta property="og:title" content="${title}" />`,
    `    <meta property="og:description" content="${desc}" />`,
    `    <meta property="og:image" content="${img}" />${dimensionTags}`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${title}" />`,
    `    <meta name="twitter:description" content="${desc}" />`,
    `    <meta name="twitter:image" content="${img}" />`,
  ].join('\n');
}

function buildEmergencyFallbackHtml(meta: CrawlerPreviewMeta): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
${buildInjectedMetaHtml(meta)}
  </head>
  <body></body>
</html>`;
}

export function rewriteResponseWithCrawlerMeta(
  baseResponse: Response,
  meta: CrawlerPreviewMeta
): Response {
  const headers = new Headers(baseResponse.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=300, s-maxage=600');
  headers.set('Vary', 'User-Agent');
  headers.delete('Content-Length');
  headers.delete('Pragma');
  headers.delete('Expires');

  const okBase = new Response(baseResponse.body, {
    status: 200,
    statusText: 'OK',
    headers,
  });

  const injectedTags = buildInjectedMetaHtml(meta);
  const RewriterCtor = (globalThis as any).HTMLRewriter;
  if (typeof RewriterCtor === 'function') {
    return new RewriterCtor()
      .on('head title', {
        element(el: any) {
          el.remove();
        },
      })
      .on('head meta[name="description"]', {
        element(el: any) {
          el.remove();
        },
      })
      .on('head link[rel="canonical"]', {
        element(el: any) {
          el.remove();
        },
      })
      .on('head meta[property^="og:"]', {
        element(el: any) {
          el.remove();
        },
      })
      .on('head meta[name^="twitter:"]', {
        element(el: any) {
          el.remove();
        },
      })
      .on('head', {
        element(el: any) {
          el.append(`\n${injectedTags}\n`, { html: true });
        },
      })
      .transform(okBase);
  }

  // Fallback for non-Workers environments (e.g. unit tests)
  return okBase;
}

export async function handleCrawlerPreviewRequest(context: {
  request: Request;
  env: Env & { ASSETS?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> } };
  next: () => Promise<Response>;
}): Promise<Response> {
  const url = new URL(context.request.url);
  const meta = await resolveCrawlerPreviewMeta(url, context.env);

  try {
    let indexResp: Response | null = null;

    if (context.env?.ASSETS && typeof context.env.ASSETS.fetch === 'function') {
      const indexUrl = new URL('/index.html', url.origin);
      const assetRes = await context.env.ASSETS.fetch(
        new Request(indexUrl.toString(), {
          method: 'GET',
          headers: { Accept: 'text/html' },
        })
      ).catch(() => null);
      if (assetRes && assetRes.ok) {
        indexResp = assetRes;
      }
    }

    if (!indexResp) {
      const nextRes = await context.next().catch(() => null);
      if (nextRes && (nextRes.headers.get('content-type') || '').includes('text/html')) {
        indexResp = nextRes;
      }
    }

    if (indexResp) {
      return rewriteResponseWithCrawlerMeta(indexResp, meta);
    }
  } catch {
    // Fall through to safe 200 HTML preview
  }

  return new Response(buildEmergencyFallbackHtml(meta), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=600',
      Vary: 'User-Agent',
    },
  });
}
