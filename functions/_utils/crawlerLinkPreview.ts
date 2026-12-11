import { GRAND_LINE_NAME, formatMockCircuitDescription, formatMockCircuitTitle } from '../../src/constants/branding';
import { SYLLABUS_MAP } from '../../src/constants/syllabusMap';
import { publicChapterPosition, publicChapterSlug } from '../../src/pages/mcqs/publicChapters';
import type { Env } from '../../cloudflare/worker';
import {
  DEFAULT_OG_IMAGE,
  UNIVERSITY_META,
  formatSeoTitle,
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
const MAX_DESCRIPTION_CHARS = 150;

export const SOCIAL_CRAWLER_UA_PATTERN =
  /(WhatsApp|facebookexternalhit|meta-externalagent|meta-externalfetcher|Facebot|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot)/i;

export interface CrawlerPreviewMeta {
  title: string;
  description: string;
  ogImage: string;
  ogUrl: string;
  ogType: 'website' | 'article' | 'profile';
  siteName: string;
  noindex?: boolean;
  dynamic?: boolean;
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
  '/profile/layout',
  '/profile-layout',
  '/plan',
  '/plans',
  '/menu',
  '/examiner/dashboard',
  '/captain/dashboard',
  '/commons/following',
  '/wallet',
  '/checkout',
  '/notifications',
  '/saved',
  '/bookmarks',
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
  if (clean === '/profile' || clean === '/practice') return true;
  if (/^\/(?:grand-line\/tests?|tests)\/[^/]+\/(?:run|result|redo|retake)(?:\/|$)/i.test(clean)) {
    return true;
  }
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export const PUBLIC_POST_PREVIEW_FILTER = "is_hidden = 0 AND status = 'published' AND visibility = 'public'";

function maskContactDetails(raw: string): string {
  return raw
    .replace(/(?:https?:\/\/)?(?:chat\.whatsapp\.com|wa\.me|api\.whatsapp\.com)\/[^\s)]+/gi, '[link hidden]')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email hidden]')
    .replace(/(?:\+92|0092|0)[\s.-]?3\d{2}[\s.-]?\d{7}\b/g, '[phone hidden]');
}

export function escapeHtmlAttr(str: string): string {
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

export function buildGenericBoardlyPreview(): CrawlerPreviewMeta {
  return {
    title: DEFAULT_TITLE,
    description: truncateDescription(DEFAULT_DESCRIPTION, MAX_DESCRIPTION_CHARS),
    ogImage: DEFAULT_OG_IMAGE,
    ogUrl: `${CANONICAL_ORIGIN}/`,
    ogType: 'website',
    siteName: DEFAULT_SITE_NAME,
    noindex: true,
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

async function lookupPublicPost(
  slugPart: string,
  env: Partial<Env> | undefined
): Promise<{ slug: string; title: string; description: string; subject: string } | null> {
  if (!env?.DB) return null;
  // D1 is authoritative. Never fall back to a stale copy after a post is hidden.
  const row = await env.DB.prepare(
    `SELECT slug, title, description, subject
       FROM posts
      WHERE (id = ? OR slug = ? OR id = ?) AND ${PUBLIC_POST_PREVIEW_FILTER}
      LIMIT 1`
  )
    .bind(extractPostIdFromSlugParam(slugPart), slugPart, slugPart)
    .first<Record<string, unknown>>();
  const slug = String(row?.slug || '');
  if (!row?.title || !/^[a-zA-Z0-9_-]{1,200}$/.test(slug)) return null;
  return { slug, title: String(row.title).trim(), description: String(row.description || ''), subject: String(row.subject || 'Boardly Commons') };
}

async function lookupPublicGrandLineTest(
  slug: string,
  env: Partial<Env> | undefined
): Promise<{ id: string; title: string; description: string } | null> {
  if (!env?.DB) return null;
  const idGuess = slug.match(/^(gl-[a-z0-9]+-\d+)(?:-|$)/i)?.[1] || extractPostIdFromSlugParam(slug);
  const row = await env.DB.prepare(
    `SELECT id, title, description, subject, question_count
       FROM captain_tests
      WHERE (id = ? OR id = ?) AND status = 'published' AND visibility = 'public'
      LIMIT 1`
  ).bind(slug, idGuess).first<Record<string, unknown>>();
  const id = String(row?.id || '');
  if (!row?.title || !/^[a-zA-Z0-9_-]+$/.test(id)) return null;
  const title = formatMockCircuitTitle(String(row.title).trim(), id);
  const count = Number(row.question_count || 0);
  const subject = String(row.subject || '');
  return {
    id,
    title,
    description: formatMockCircuitDescription(String(row.description || '').trim(), id) ||
      `Take ${title}${subject ? ` (${subject})` : ''}${count > 0 ? ` — ${count} MCQs` : ''} on ${GRAND_LINE_NAME}.`,
  };
}

async function lookupPublicFormula(
  id: string,
  env: Partial<Env> | undefined
): Promise<{ title: string; description: string } | null> {
  if (!env?.DB) return null;
  // Formula IDs are route identifiers, not slugs. All parent entities must
  // also be live and the category must allow guests.
  const row = await env.DB.prepare(
    `SELECT f.title, c.name AS subject
       FROM formulas f
       JOIN categories c ON c.id = f.category_id
       JOIN chapters ch ON ch.id = f.chapter_id AND ch.category_id = c.id
      WHERE f.id = ? AND f.status = 'live'
        AND c.status = 'live' AND c.guest_access = 1 AND ch.status = 'live'
      LIMIT 1`
  ).bind(id).first<Record<string, unknown>>();
  if (!row?.title) return null;
  return {
    title: `${row.title} — Formula Vault`,
    description: `Review ${row.title} and related ${row.subject || 'entry test'} formulas on Boardly.`,
  };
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

  if (profileDoc && !profileDoc.isHidden && !profileDoc.isPrivate && !profileDoc.deleted &&
      !profileDoc.isDeleted && (!profileDoc.visibility || profileDoc.visibility === 'public')) {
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

// Only known, public UI routes may reflect URL-derived labels. Unknown paths
// and unverified resource IDs get a branded noindex card, with no URL metadata.
const STATIC_ALIASES = new Map<string, string>([
  ['/formula-vault', '/formulas'], ['/study-material', '/material'],
  ['/commons/guidelines', '/guidelines'], ['/about-commons', '/commons/about'],
  ['/commons/contact', '/contact'], ['/about-kobans', '/kobans'],
  ['/captains', '/examiners'], ['/nakama-captains', '/examiners'], ['/ambassador', '/examiners'],
  ['/captain/leaderboard', '/examiners/leaderboard'], ['/captains/leaderboard', '/examiners/leaderboard'],
  ['/examiner/apply', '/examiners/apply'], ['/captain/apply', '/examiners/apply'],
  ['/captains/apply', '/examiners/apply'], ['/tests', '/grand-line'],
  ['/mdcat', '/mcqs/mdcat'], ['/events/arena', '/arena'],
  ['/leaderboard', '/grand-line/leaderboard'], ['/subjects', '/mcqs'],
]);
const PUBLIC_STATIC = new Set([
  '/', '/about', '/features', '/how-it-works', '/pricing', '/faq', '/contact', '/privacy', '/terms',
  '/guidelines', '/search', '/mcqs', '/subjects', '/commons', '/commons/about', '/commons/trending',
  '/material', '/formulas', '/leaderboard', '/grand-line', '/grand-line/about', '/grand-line/leaderboard',
  '/arena', '/examiners', '/examiners/leaderboard', '/examiners/apply', '/kobans', '/rewards',
]);
const SUBJECT_ALIASES = new Map([
  ['phy', 'physics'], ['chem', 'chemistry'], ['bio', 'biology'],
  ['math', 'mathematics'], ['maths', 'mathematics'], ['eng', 'english'],
  ['computer', 'computer-science'], ['cs', 'computer-science'], ['ics', 'computer-science'],
]);
const MCQ_SUBJECTS = new Set(['physics', 'chemistry', 'biology', 'mathematics', 'computer-science', 'english']);
function canonicalMcqPath(path: string): string | null {
  const match = /^\/(?:subjects|practice|mcqs)\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?$/i.exec(path);
  if (!match) return null;
  const [, first, second, third] = match.map((value) => value?.toLowerCase());
  const isUniversity = Object.hasOwn(UNIVERSITY_META, first);
  if (isUniversity && !second) return `/mcqs/${first}`;
  if (!isUniversity && third) return null;
  const rawSubject = isUniversity ? second : first;
  if (rawSubject === 'general' || rawSubject === 'all') return isUniversity ? `/mcqs/${first}` : '/mcqs';
  const subject = SUBJECT_ALIASES.get(rawSubject) || rawSubject;
  if (!MCQ_SUBJECTS.has(subject)) return null;
  const prefix = isUniversity ? `/mcqs/${first}/${subject}` : `/mcqs/${subject}`;
  const chapter = isUniversity ? third : second;
  if (!chapter || chapter === 'all' || chapter === 'general') return prefix;
  const syllabus = SYLLABUS_MAP[subject];
  if (!syllabus) return null;
  const chapters = [...syllabus.chaptersClass11, ...syllabus.chaptersClass12].map(({ name }) => name);
  const position = publicChapterPosition(chapters, chapter);
  return position >= 0 ? `${prefix}/${publicChapterSlug(chapters[position])}` : null;
}
const PUBLIC_INFO: Record<string, [string, string]> = {
  '/commons/about': ['About Boardly Commons', 'Discover Boardly’s student community for study notes, exam discussions, and help with tough questions.'],
  '/formulas': ['Formula Vault — Physics, Chemistry & Math Formulas', 'Browse the Boardly Formula Vault for high-yield equations and quick revision by subject and chapter.'],
  '/examiners': ['Boardly Examiners Program', 'Meet the Boardly Examiners and learn how they create and run Boardly Arena mock exams.'],
  '/examiners/leaderboard': ['Boardly Examiners Leaderboard', 'Explore the latest Boardly Examiner rankings.'],
  '/examiners/apply': ['Apply to Become a Boardly Examiner', 'See how to apply to create and lead Boardly Arena drills.'],
};

function cardImage(path: string): string {
  if (/^\/(?:mcqs|subjects)(?:\/|$)/.test(path)) return `${CANONICAL_ORIGIN}/og/boardly-mcqs.jpg`;
  if (/^\/material(?:\/|$)/.test(path)) return `${CANONICAL_ORIGIN}/og/boardly-material.jpg`;
  if (/^\/commons(?:\/|$)/.test(path)) return `${CANONICAL_ORIGIN}/og/boardly-commons.jpg`;
  if (/^\/formulas(?:\/|$)/.test(path)) return `${CANONICAL_ORIGIN}/og/boardly-formulas.jpg`;
  if (/^\/(?:grand-line|leaderboard|arena)(?:\/|$)/.test(path)) return `${CANONICAL_ORIGIN}/og/boardly-arena.jpg`;
  return DEFAULT_OG_IMAGE;
}

function publicPreview(
  path: string, title: string, description: string,
  ogType: CrawlerPreviewMeta['ogType'] = 'website', dynamic = false
): CrawlerPreviewMeta {
  return {
    title: formatSeoTitle(dynamic ? maskContactDetails(title) : title, 65),
    description: truncateDescription(dynamic ? maskContactDetails(description) : description),
    ogUrl: `${CANONICAL_ORIGIN}${path}`,
    ogImage: cardImage(path),
    ogType,
    siteName: DEFAULT_SITE_NAME,
    dynamic,
  };
}

async function resolvePreviewMetaInternal(
  url: URL,
  env: Partial<Env> | undefined,
  deadlineMs: number
): Promise<CrawlerPreviewMeta> {
  const fallback = buildGenericBoardlyPreview();
  let path = (url.pathname || '/').replace(/\/+$/, '') || '/';
  if (isPrivatePreviewRoute(path)) return fallback;
  path = STATIC_ALIASES.get(path) || path
    .replace(/^\/study-material(?=\/)/, '/material')
    .replace(/^\/formula-vault(?=\/)/, '/formulas');
  if (PUBLIC_STATIC.has(path)) {
    if (PUBLIC_INFO[path]) return publicPreview(path, ...PUBLIC_INFO[path]);
    const tab = path === '/commons' ? url.searchParams.get('tab') : null;
    if (tab === 'saved' || tab === 'following') return fallback;
    const canonicalPath = tab === 'trending' ? '/commons/trending' : path;
    const routeMeta = resolveStaticOrPatternRouteMeta(canonicalPath);
    return publicPreview(canonicalPath, routeMeta.title, routeMeta.description, routeMeta.ogType);
  }
  const mcqPath = canonicalMcqPath(path);
  if (mcqPath) {
    const meta = resolveStaticOrPatternRouteMeta(mcqPath);
    return publicPreview(mcqPath, meta.title, meta.description, meta.ogType);
  }

  const subjectRef = /^(\/(?:commons|material)\/subject)\/([a-z0-9-]+)$/i.exec(path);
  if (subjectRef) {
    const key = subjectRef[2].toLowerCase();
    const slug = SUBJECT_ALIASES.get(key) || key;
    if (!Object.hasOwn(SYLLABUS_MAP, slug)) return fallback;
    const subjectPath = `${subjectRef[1]}/${slug}`;
    const meta = resolveStaticOrPatternRouteMeta(subjectPath);
    return publicPreview(subjectPath, meta.title, meta.description, meta.ogType);
  }

  const postRef = path.match(/^\/(commons\/(?:post\/)?|material\/)([a-zA-Z0-9_-]{1,200})$/);
  if (postRef) {
    const post = await lookupPublicPost(postRef[2], env);
    if (!post) return fallback;
    const prefix = postRef[1] === 'material/' ? 'material' : 'commons/post';
    return publicPreview(`/${prefix}/${post.slug}`, post.title,
      post.description || `Read ${post.title} and explore ${post.subject} resources on Boardly.`, 'article', true);
  }

  const testRef = path.match(/^\/(?:grand-line\/tests?|tests)\/([a-zA-Z0-9_-]{1,200})$/);
  if (testRef) {
    const test = await lookupPublicGrandLineTest(testRef[1], env);
    return test
      ? publicPreview(`/grand-line/test/${test.id}`, `${test.title} — ${GRAND_LINE_NAME}`, test.description, 'website', true)
      : fallback;
  }

  const formulaRef = path.match(/^\/formulas\/([a-zA-Z0-9_-]{1,200})$/);
  if (formulaRef) {
    const formula = await lookupPublicFormula(formulaRef[1], env);
    return formula ? publicPreview(path, formula.title, formula.description, 'website', true) : fallback;
  }

  const profileRef = path.match(/^\/(?:u|profile|users?|examiners|captains)\/(@?[a-zA-Z0-9_.-]{1,120})$/);
  if (profileRef) {
    const profile = await lookupPublicProfile(profileRef[1], env, deadlineMs);
    return profile ? publicPreview(path, `${profile.displayName} — Student Profile`, profile.bio, 'profile', true) : fallback;
  }

  return fallback;
}

export async function resolveCrawlerPreviewMeta(
  url: URL,
  env: Partial<Env> | undefined
): Promise<CrawlerPreviewMeta> {
  const deadlineMs = Date.now() + LOOKUP_TIMEOUT_MS;
  const fallback = buildGenericBoardlyPreview();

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

function buildCrawlerHtml(meta: CrawlerPreviewMeta): string {
  const title = escapeHtmlAttr(meta.title);
  const desc = escapeHtmlAttr(meta.description);
  const url = escapeHtmlAttr(meta.ogUrl);
  const img = escapeHtmlAttr(meta.ogImage);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  ${meta.noindex ? '<meta name="robots" content="noindex, nofollow" />' : `<link rel="canonical" href="${url}" />
  <meta property="og:url" content="${url}" />`}
  <meta property="og:site_name" content="${escapeHtmlAttr(meta.siteName)}" />
  <meta property="og:type" content="${escapeHtmlAttr(meta.ogType)}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${desc}" />
  <meta property="og:image" content="${img}" />
  <meta property="og:image:secure_url" content="${img}" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Boardly exam prep" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${desc}" />
  <meta name="twitter:image" content="${img}" />
</head>
<body><main><h1>${title}</h1><p>${desc}</p><a href="${url}">Open Boardly</a></main></body>
</html>`;
}

export async function handleCrawlerPreviewRequest(context: {
  request: Request;
  env?: Partial<Env>;
}): Promise<Response> {
  const meta = await resolveCrawlerPreviewMeta(new URL(context.request.url), context.env);
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': meta.noindex || meta.dynamic ? 'no-store' : 'public, max-age=300',
    Vary: 'User-Agent',
  });
  if (meta.noindex) headers.set('X-Robots-Tag', 'noindex, nofollow');
  // Serve a self-contained, early-head card. SPA/prerender source and its
  // cookies/canonical/JS never enter this response, including for private URLs.
  return new Response(context.request.method === 'HEAD' ? null : buildCrawlerHtml(meta), { headers });
}
