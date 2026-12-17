/**
 * Boardly Build-Time Prerender & Clean Sitemap Generator
 *
 * Runs right after `vite build`:
 * 1. Keeps Cloudflare Pages SPA fallback enabled by omitting a static 404 page.
 * 2. Prerenders full, authentic initial HTML (header, real page body, footer with trust links
 *    and support@boardly.cfd), unique <title>, <meta name="description">, single canonical URL,
 *    and proper robots meta for all public routes.
 * 3. Generates clean, validated XML sitemaps (`sitemap.xml`, `sitemap-index.xml`,
 *    `sitemap-static.xml`, `sitemap-posts.xml`) into both `dist/` and `public/`, listing ONLY
 *    indexable, 200-status, canonical URLs with <lastmod>.
 *
 * Strictly READ-ONLY on all data files. Never mutates user, post, or MCQ data.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_POSTS_PATH = path.join(ROOT, 'data', 'cloudflare_d1_posts.json');
const SYLLABUS_TS_PATH = path.join(ROOT, 'src', 'constants', 'syllabusMap.ts');
const PLAN_TIER_TS_PATH = path.join(ROOT, 'src', 'lib', 'planTier.ts');

const OFFICIAL_EXAM_GUIDANCE = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src', 'pages', 'mcqs', 'officialExamGuidance.json'), 'utf8')
);

const SITE_ORIGIN = 'https://boardly.cfd';
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og/boardly-default.jpg`;
const MIN_INDEXABLE_POST_WORDS = 150;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function publicChapterSlug(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function buildEntitySlug(id, title) {
  const cleanId = String(id || '').trim();
  if (!title) return cleanId;
  const cleanTitle = String(title).trim();
  if (cleanTitle.toLowerCase().startsWith(`${cleanId.toLowerCase()}-`)) {
    return cleanTitle;
  }
  const s = slugify(cleanTitle).slice(0, 60);
  return s ? `${cleanId}-${s}` : cleanId;
}

function stripMarkdown(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text) {
  const cleaned = stripMarkdown(text);
  if (!cleaned) return 0;
  return cleaned.split(' ').filter((w) => w.length > 0).length;
}

function normalizeCanonicalUrl(routePath) {
  let clean = String(routePath || '/').trim().split(/[?#]/)[0] || '/';
  if (!clean.startsWith('/')) clean = `/${clean}`;
  if (clean.length > 1) clean = clean.replace(/\/+$/, '');
  return `${SITE_ORIGIN}${clean}`;
}

function isPublicHttpsImageUrl(rawUrl) {
  const val = String(rawUrl || '').trim();
  if (!val.startsWith('https://')) return false;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    if (parsed.pathname.startsWith('/api/')) return false;
    if (/\.svg(\?|$)/i.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

function extractPostOgImage(post) {
  try {
    const files = Array.isArray(post?.files)
      ? post.files
      : JSON.parse(post?.files_json || '[]');
    if (Array.isArray(files)) {
      for (const f of files) {
        if (!f || !f.url) continue;
        const mime = String(f.type || '').toLowerCase();
        const nameOrUrl = String(f.name || f.url || '');
        const isRasterImg =
          (mime.startsWith('image/') && !mime.includes('svg')) ||
          /\.(png|jpe?g|webp|gif)(\?|$)/i.test(nameOrUrl);
        if (isRasterImg && isPublicHttpsImageUrl(f.url)) {
          return String(f.url).trim();
        }
      }
    }
  } catch {
    // fall back to default OG image
  }
  return DEFAULT_OG_IMAGE;
}

function trimWordsClean(text, maxLen) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.5) ? sliced.slice(0, lastSpace) : sliced;
  return base.replace(/[\s\-–—|:;,/]+$/, '').trim();
}

function formatOgTitle(rawTitle, maxLen = 60) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Free MDCAT, NUST NET, FAST & ECAT MCQs | Boardly';
  const hasBrand = /\bboardly\b/i.test(clean);
  const candidate = hasBrand ? clean : `${clean} | Boardly`;
  if (candidate.length <= maxLen) return candidate;

  if (hasBrand) {
    // Strip trailing brand suffix, trim core cleanly, and re-append "| Boardly"
    const core = clean.replace(/\s*[—–|-]\s*Boardly(?:\s+Commons)?$/i, '').trim();
    const suffix = ' | Boardly';
    const budget = maxLen - suffix.length;
    if (core && core !== clean && budget >= 15) {
      return `${trimWordsClean(core, budget)}${suffix}`;
    }
    return trimWordsClean(clean, maxLen);
  }

  const suffix = ' | Boardly';
  const budget = maxLen - suffix.length;
  return `${trimWordsClean(clean, budget)}${suffix}`;
}

function ensureSentencePunctuation(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (/[.!?]$/.test(clean)) return clean;
  return `${clean.replace(/[,;:\-–—]+$/, '').trim()}.`;
}

function formatOgDescription(rawText, fallback, maxLen = 155) {
  const cleanFallback = ensureSentencePunctuation(fallback || 'Practice exam MCQs, review formula sheets, and explore study notes on Boardly.');
  const clean = stripMarkdown(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) {
    return cleanFallback.length <= maxLen ? cleanFallback : ensureSentencePunctuation(trimWordsClean(cleanFallback, maxLen - 1));
  }

  if (clean.length <= maxLen) {
    const punctuated = ensureSentencePunctuation(clean);
    if (punctuated.length <= maxLen) return punctuated;
    return clean;
  }

  // Extract complete sentences that fit inside maxLen (never chop mid-sentence)
  const sentences = clean.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [];
  let acc = '';
  for (const s of sentences) {
    const trimmed = s.trim();
    const next = acc ? `${acc} ${trimmed}` : trimmed;
    if (next.length <= maxLen) {
      acc = next;
    } else {
      break;
    }
  }
  if (acc.length >= 45) {
    return acc;
  }

  if (cleanFallback.length <= maxLen) {
    return cleanFallback;
  }
  return ensureSentencePunctuation(trimWordsClean(cleanFallback, maxLen - 1));
}

function parseSyllabusChapters() {
  const fallback = {
    mathematics: { name: 'Mathematics', class11: [], class12: [] },
    physics: { name: 'Physics', class11: [], class12: [] },
    chemistry: { name: 'Chemistry', class11: [], class12: [] },
    biology: { name: 'Biology', class11: [], class12: [] },
    'computer-science': { name: 'Computer Science', class11: [], class12: [] },
    english: { name: 'English', class11: [], class12: [] },
  };
  try {
    const src = fs.readFileSync(SYLLABUS_TS_PATH, 'utf8');
    const subjectKeys = [
      ['mathematics', 'Mathematics'],
      ['physics', 'Physics'],
      ['chemistry', 'Chemistry'],
      ['biology', 'Biology'],
      ['computer-science', 'Computer Science'],
      ['english', 'English'],
    ];
    for (let i = 0; i < subjectKeys.length; i++) {
      const [key, name] = subjectKeys[i];
      const nextKey = subjectKeys[i + 1]?.[0];
      const startRegex = new RegExp(`(?:'${key}'|\\b${key}):\\s*\\{`);
      const startMatch = src.match(startRegex);
      if (!startMatch || startMatch.index === undefined) continue;
      let block = src.slice(startMatch.index);
      if (nextKey) {
        const nextMatch = block.match(new RegExp(`(?:'${nextKey}'|\\b${nextKey}):\\s*\\{`));
        if (nextMatch && nextMatch.index !== undefined) {
          block = block.slice(0, nextMatch.index);
        }
      }
      const c11Match = block.match(/chaptersClass11:\s*\[([\s\S]*?)\]/);
      const c12Match = block.match(/chaptersClass12:\s*\[([\s\S]*?)\]/);
      const extractNames = (arrText) => {
        if (!arrText) return [];
        const names = [];
        const re = /name:\s*'([^']+)'/g;
        let m;
        while ((m = re.exec(arrText)) !== null) {
          names.push(m[1]);
        }
        return names;
      };
      fallback[key] = {
        name,
        class11: extractNames(c11Match?.[1]),
        class12: extractNames(c12Match?.[1]),
      };
    }
  } catch (err) {
    console.warn('[prerender] Could not parse syllabusMap.ts:', err?.message);
  }
  return fallback;
}

function parsePricingFromPlanTierTs() {
  const fallback = {
    free: { monthlyPkr: 0, annualPkr: 0, aiCreditsPerMonth: 30, testsPerDay: 10, pdfDownloadsPerHour: 0, historyLabel: '7 days' },
    pro: { monthlyPkr: 999, annualPkr: 9999, aiCreditsPerMonth: 300, testsPerDay: 30, pdfDownloadsPerHour: 2, historyLabel: '30 days' },
    plus: { monthlyPkr: 1499, annualPkr: 14999, aiCreditsPerMonth: 800, testsPerDay: 60, pdfDownloadsPerHour: 5, historyLabel: '90 days' },
    max: { monthlyPkr: 1999, annualPkr: 19999, aiCreditsPerMonth: 2000, testsPerDay: 120, pdfDownloadsPerHour: 10, historyLabel: '12 months' },
  };
  try {
    const src = fs.readFileSync(PLAN_TIER_TS_PATH, 'utf8');
    const tierKeys = ['free', 'pro', 'plus', 'max'];
    for (let i = 0; i < tierKeys.length; i++) {
      const key = tierKeys[i];
      const nextKey = tierKeys[i + 1];
      const startIdx = src.search(new RegExp(`\\b${key}:\\s*\\{\\s*tier:\\s*'${key}'`));
      if (startIdx === -1) continue;
      let block = src.slice(startIdx);
      if (nextKey) {
        const nextIdx = block.search(new RegExp(`\\b${nextKey}:\\s*\\{\\s*tier:\\s*'${nextKey}'`));
        if (nextIdx !== -1) block = block.slice(0, nextIdx);
      }
      const extractNum = (field, fb) => {
        const m = block.match(new RegExp(`${field}:\\s*(\\d+)`));
        return m ? Number(m[1]) : fb;
      };
      const extractStr = (field, fb) => {
        const m = block.match(new RegExp(`${field}:\\s*'([^']+)'`));
        return m ? m[1] : fb;
      };
      fallback[key] = {
        monthlyPkr: extractNum('pricePkrMonthly', fallback[key].monthlyPkr),
        annualPkr: extractNum('pricePkrAnnual', fallback[key].annualPkr),
        aiCreditsPerMonth: extractNum('aiCreditsPerMonth', fallback[key].aiCreditsPerMonth),
        testsPerDay: extractNum('testsPerDay', fallback[key].testsPerDay),
        pdfDownloadsPerHour: extractNum('pdfDownloadsPerHour', fallback[key].pdfDownloadsPerHour),
        historyLabel: extractStr('historyLabel', fallback[key].historyLabel),
      };
    }
  } catch (err) {
    console.warn('[prerender] Could not parse planTier.ts:', err?.message);
  }
  return fallback;
}

function loadPublicPosts() {
  if (!fs.existsSync(DATA_POSTS_PATH)) return { posts: [], comments: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_POSTS_PATH, 'utf8'));
    const allPosts = Array.isArray(raw?.posts) ? raw.posts : [];
    const allComments = Array.isArray(raw?.comments) ? raw.comments : [];
    const publicPosts = allPosts.filter((p) => {
      if (!p || !p.id || !p.title) return false;
      if (p.is_hidden || p.deleted || p.is_deleted) return false;
      return p.status === 'published' && p.visibility === 'public';
    });
    return { posts: publicPosts, comments: allComments };
  } catch (err) {
    console.warn('[prerender] Could not read cloudflare_d1_posts.json:', err?.message);
    return { posts: [], comments: [] };
  }
}

function normalizeSubjectSlug(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('phys')) return 'physics';
  if (s.includes('chem')) return 'chemistry';
  if (s.includes('bio')) return 'biology';
  if (s.includes('math')) return 'mathematics';
  if (s.includes('comp') || s === 'cs' || s === 'ics') return 'computer-science';
  if (s.includes('eng')) return 'english';
  if (s.includes('urdu')) return 'urdu';
  if (s.includes('islam')) return 'islamiat';
  if (s.includes('pak')) return 'pakistan-studies';
  return 'general';
}

function renderSharedShell({ heading, bodyHtml, breadcrumbs = [] }) {
  const crumbHtml = breadcrumbs.length
    ? `<nav aria-label="Breadcrumb" style="font-size:13px;margin-bottom:16px;opacity:0.85;">${breadcrumbs
        .map((c, i) =>
          c.href && i < breadcrumbs.length - 1
            ? `<a href="${escapeHtml(c.href)}" style="color:inherit;text-decoration:underline;">${escapeHtml(c.label)}</a>`
            : `<span>${escapeHtml(c.label)}</span>`
        )
        .join(' / ')}</nav>`
    : '';

  return `<style>
    .boardly-prerender-header{display:flex;flex-direction:column;gap:14px;padding:18px 0 16px;margin-bottom:24px;border-bottom:1px solid rgba(128,128,128,.2)}
    .boardly-prerender-brand{font-weight:800;font-size:22px;line-height:1.2;color:inherit;text-decoration:none}
    .boardly-prerender-nav{display:flex;align-items:center;gap:9px;min-width:0;max-width:100%;overflow-x:auto;overflow-y:hidden;white-space:nowrap;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:2px 0 6px}
    .boardly-prerender-nav::-webkit-scrollbar{display:none}
    .boardly-prerender-nav a{flex:0 0 auto;display:inline-flex;align-items:center;min-height:36px;padding:0 13px;border:1px solid rgba(128,128,128,.22);border-radius:999px;color:inherit;text-decoration:none;font-size:13px;font-weight:600;background:rgba(128,128,128,.07)}
    @media(min-width:900px){.boardly-prerender-header{flex-direction:row;align-items:center;justify-content:space-between;gap:20px}.boardly-prerender-nav{justify-content:flex-end;flex-wrap:wrap;overflow:visible}.boardly-prerender-nav a{min-height:34px}}
  </style>
  <div class="boardly-prerender-shell" style="max-width:960px;margin:0 auto;padding:24px 16px 48px;line-height:1.65;">
  <header class="boardly-prerender-header">
    <a href="/" class="boardly-prerender-brand">Boardly</a>
    <nav aria-label="Primary navigation" class="boardly-prerender-nav">
      <a href="/guides">Guides</a>
      <a href="/mcqs">Subject MCQs</a>
      <a href="/material">Study Material</a>
      <a href="/commons">Commons</a>
      <a href="/formulas">Formula Vault</a>
      <a href="/grand-line">Boardly Arena</a>
      <a href="/features">Features</a>
      <a href="/pricing">Pricing</a>
    </nav>
  </header>
  <main>
    ${crumbHtml}
    ${heading ? `<h1 style="font-size:32px;line-height:1.2;margin:0 0 16px;">${escapeHtml(heading)}</h1>` : ''}
    ${bodyHtml}
  </main>
  <footer style="margin-top:48px;padding-top:24px;border-top:1px solid rgba(128,128,128,0.25);font-size:13px;">
    <nav aria-label="Footer navigation" style="display:flex;flex-wrap:wrap;gap:16px;margin-bottom:14px;">
      <a href="/mcqs" style="color:inherit;">Subject MCQs</a>
      <a href="/material" style="color:inherit;">Study Material Library</a>
      <a href="/commons" style="color:inherit;">Boardly Commons</a>
      <a href="/guides" style="color:inherit;">Guides</a>
      <a href="/about" style="color:inherit;">About Boardly</a>
      <a href="/contact" style="color:inherit;">Contact Support</a>
      <a href="/faq" style="color:inherit;">FAQ</a>
      <a href="/guidelines" style="color:inherit;">Community Guidelines</a>
      <a href="/privacy" style="color:inherit;">Privacy Policy</a>
      <a href="/terms" style="color:inherit;">Terms of Service</a>
      <a href="https://www.instagram.com/boardlyofficial/" target="_blank" rel="noopener noreferrer" style="color:inherit;">Instagram</a>
      <a href="https://www.reddit.com/user/BoardlyOfficial/" target="_blank" rel="noopener noreferrer" style="color:inherit;">Reddit</a>
      <a href="https://discord.gg/crgfsucar" target="_blank" rel="noopener noreferrer" style="color:inherit;">Discord</a>
      <a href="https://chat.whatsapp.com/L3EYfjDXFNOGTzZjAjRuvg" target="_blank" rel="noopener noreferrer" style="color:inherit;">WhatsApp Community</a>
    </nav>
    <p style="margin:0 0 6px;">Boardly by SHS Virtual Academy — Built for Pakistani HSSC, MDCAT, NUST NET, UET ECAT, FAST-NUCES &amp; GIKI students. Not affiliated with any official university testing body or BISE board.</p>
    <p style="margin:0;">Student Helpdesk: <a href="mailto:support@boardly.cfd" style="color:inherit;">support@boardly.cfd</a> &middot; WhatsApp: 0305 8969050 &middot; Asia/Karachi (PKT)</p>
  </footer>
</div>`;
}

function buildPageHtml(
  templateHtml,
  {
    title,
    description,
    canonicalPath,
    noindex = false,
    ogType = 'website',
    ogImage = DEFAULT_OG_IMAGE,
    jsonLd = null,
    bodyHtml,
  }
) {
  const fullTitle = canonicalPath?.startsWith('/guides') ? title + ' — Boardly' : formatOgTitle(title, 60);
  const safeDesc = formatOgDescription(
    description,
    'Practice MDCAT, NUST NET, UET ECAT, FAST, GIKI, and FSc MCQs with free study notes on Boardly.',
    155
  );
  const canonicalUrl = canonicalPath ? normalizeCanonicalUrl(canonicalPath) : '';
  const robotsContent = noindex ? 'noindex, follow' : 'index, follow';
  const resolvedOgImage = isPublicHttpsImageUrl(ogImage) ? ogImage : DEFAULT_OG_IMAGE;

  let html = templateHtml;

  // Replace <title>
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(fullTitle)}</title>`);

  // Replace meta description
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(safeDesc)}" />`
  );

  // Replace meta robots
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${robotsContent}" />`
  );

  // Replace or remove canonical link
  if (canonicalUrl) {
    html = html.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
    );
  } else {
    html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>\s*/i, '');
  }

  // Update OG & Twitter tags
  html = html.replace(
    /<meta\s+property="og:site_name"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:site_name" content="Boardly" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(fullTitle)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(safeDesc)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl || `${SITE_ORIGIN}/`)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtml(resolvedOgImage)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:width"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:width" content="1200" />`
  );
  html = html.replace(
    /<meta\s+property="og:image:height"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:height" content="630" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:card"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:card" content="summary_large_image" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(fullTitle)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(safeDesc)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtml(resolvedOgImage)}" />`
  );

  if (jsonLd) {
    const safeJsonLd = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
    html = html.replace(
      /<\/head>/i,
      `  <script type="application/ld+json">${safeJsonLd}</script>\n</head>`
    );
  }

  // Render normally inside the React mount so the app replaces the same article on startup.
  {
    const marker = '<div id="root"></div>';
    if (!html.includes(marker)) throw new Error('Missing guide mount');
    return html.replace(marker, () => '<div id="root"><style>.boardly-prerender-shell h2,.boardly-prerender-shell h3{font-weight:bold;font-size:1.35rem;margin:1.6rem 0 .5rem}.boardly-prerender-shell p{margin:1rem 0}.boardly-prerender-shell a{text-decoration:underline}</style>' + bodyHtml + '</div>');
  }

}

function writeHtmlForRoute(routePath, html) {
  const clean = String(routePath || '/').trim().replace(/\/+$/, '') || '/';
  let outFile;
  if (clean === '/') {
    outFile = path.join(DIST_DIR, 'index.html');
    // Pages also serves index.html for deep links. Suppress only the home
    // article before first paint, leaving React's mount and public pages intact.
    const guard = `<script data-cfasync="false">if(location.pathname!=="/"&&location.pathname!=="/index.html"){document.documentElement.setAttribute("data-boardly-fallback","")}</script>
<style>html[data-boardly-fallback] #root > .boardly-prerender-shell{display:none}</style>`;
    html = html.replace(/<\/head>/i, () => guard + '</head>');
  } else {
    const rel = clean.replace(/^\/+/, '');
    outFile = path.join(DIST_DIR, `${rel}.html`);
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, html, 'utf8');
  return outFile;
}

const worked = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/pages/mcqs/workedChapters.json'), 'utf8'));
const SUBJECT_OVERVIEWS = {
  physics:
    'Physics across Class 11 (HSSC-I) and Class 12 (HSSC-II) forms a decisive portion of FBISE, Punjab, Sindh, and KPK board exams as well as PMDC MDCAT, NUST NET, UET ECAT, FAST-NUCES, and GIKI admission tests. Strong performance depends on mastering unit conversions, vector resolution, kinematics graphs, energy conservation, simple harmonic motion, thermodynamics, electrostatics, DC and AC circuits, electromagnetic induction, and modern nuclear physics. Use the chapter index below to focus your preparation on one syllabus unit at a time, review key formulas, and build speed under realistic exam timing.',
  chemistry:
    'Chemistry in FSc Pre-Medical and Pre-Engineering bridges quantitative physical principles, periodic trends in inorganic elements, and reaction mechanisms across organic families. Students preparing for FBISE, provincial BISE boards, PMDC MDCAT, NUMS, and UET ECAT are regularly tested on stoichiometry, atomic orbitals, chemical bonding, equilibrium constants, electrochemistry, s/p/d-block properties, hydrocarbons, carbonyl compounds, and macromolecules. Navigating chapter by chapter helps you connect textbook definitions directly to numerical calculations and multi-step synthesis problems.',
  biology:
    'Biology carries the highest single-subject weightage in PMDC MDCAT, NUMS, and Aga Khan University (AKU) medical entrance exams, alongside Class 11 and Class 12 Pre-Medical board examinations across Pakistan. High-scoring preparation requires precise recall of cell organelles, enzyme kinetics, bioenergetics, kingdom diversity, human organ systems, homeostasis, neural and hormonal coordination, Mendelian and molecular genetics, evolution, and biotechnology. Use the structured HSSC-I and HSSC-II chapter roadmap below to target high-yield textbook lines and diagram-based concepts systematically.',
  mathematics:
    'Mathematics is the core pillar of FSc Pre-Engineering, ICS, and Pakistan’s top engineering and computing admission tests including NUST NET, UET ECAT, FAST-NUCES, GIKI, and PIEAS. Exam papers emphasize rapid algebraic manipulation, trigonometric identities, matrices and determinants, sequences and series, analytical geometry, conic sections, limits, differentiation, integration, and vector calculus. Practicing by chapter allows you to isolate weak theorem areas, rehearse algebraic shortcuts, and gain confidence solving time-pressured multiple-choice derivations.',
  'computer-science':
    'Computer Science for ICS Part I and Part II prepares students for board examinations as well as foundational computing study. Key syllabus domains cover number systems, Boolean algebra, digital logic gates, computer architecture, operating systems, computer networks and OSI layers, relational database design and SQL normalization, structured C and C++ programming, arrays, pointers, functions, and file handling. Work through each chapter module below to reinforce both conceptual theory and code-tracing accuracy.',
  english:
    'English proficiency is tested across almost every Pakistani board exam and university admission test, including PMDC MDCAT, NUST NET, FAST-NUCES, GIKI, UET ECAT, and NTS NAT. High-yield questions focus on contextual vocabulary, synonyms and antonyms, subject-verb agreement, tense consistency, prepositions, sentence correction, active and passive voice, direct and indirect narration, and reading comprehension. Systematic topic-wise drills help eliminate common grammar traps and raise overall aggregate scores quickly.',
};

const UNIVERSITY_TRACKS = [
  {
    slug: 'mdcat',
    name: 'PMDC MDCAT',
    fullName: 'National Medical & Dental College Admission Test',
    subjects: ['biology', 'chemistry', 'physics', 'english'],
    overview: OFFICIAL_EXAM_GUIDANCE.mdcat.overview,
    source: OFFICIAL_EXAM_GUIDANCE.mdcat.source,
  },
  {
    slug: 'nust',
    name: 'NUST NET',
    fullName: 'NUST Entrance Test (Engineering & Computing)',
    subjects: ['mathematics', 'physics', 'english'],
    overview: OFFICIAL_EXAM_GUIDANCE.nust.overview,
    source: OFFICIAL_EXAM_GUIDANCE.nust.source,
  },
  {
    slug: 'ecat',
    name: 'UET ECAT',
    fullName: 'Combined Engineering Entrance Test',
    subjects: ['mathematics', 'physics', 'chemistry', 'computer-science', 'english'],
    overview:
      'The UET ECAT (Combined Engineering Entrance Test) is the gateway exam for public engineering universities across Punjab, featuring negative marking that rewards precision over guesswork. Candidates are assessed on FSc Mathematics, Physics, English, and either Chemistry or Computer Science depending on their HSSC stream. Explore the chapter breakdown below to focus on calculation-heavy topics and build accuracy before sitting full-length timed practice sessions.',
  },
  {
    slug: 'fast',
    name: 'FAST-NUCES',
    fullName: 'FAST National University CS & Engineering Test',
    subjects: ['mathematics', 'physics', 'computer-science', 'english'],
    overview:
      'The FAST-NUCES Undergraduate Admission Test emphasizes Advanced Mathematics, Basic Quantitative Reasoning, Physics or Computer Science, and English for BS Computer Science, AI, Cyber Security, Data Science, and Engineering degrees across Islamabad, Lahore, Karachi, Peshawar, and Chiniot-Faisalabad campuses. Negative marking makes conceptual mastery in calculus, algebra, and logical problem-solving critical. Browse the subject tracks below to plan structured chapter revision.',
  },
  {
    slug: 'giki',
    name: 'GIKI',
    fullName: 'GIKI Undergraduate Admission Test',
    subjects: ['mathematics', 'physics', 'english'],
    overview:
      'The GIKI Undergraduate Admission Test selects applicants for Engineering and Computing degrees at Ghulam Ishaq Khan Institute with a concentrated 80-MCQ paper focused heavily on Mathematics, Physics, and English. Questions frequently blend multiple HSSC concepts into analytical problems that test deep understanding rather than rote memorization. Use the subject directories below to target high-weightage mechanics, electromagnetism, calculus, and analytical geometry chapters.',
  },
  {
    slug: 'nums',
    name: 'NUMS MDCAT',
    fullName: 'National University of Medical Sciences Test',
    subjects: ['biology', 'chemistry', 'physics', 'english'],
    overview:
      'The NUMS Entry Test is required for admission to Army Medical College (AMC) and NUMS-affiliated medical and dental colleges across Pakistan. Covering Biology, Chemistry, Physics, and English alongside psychological assessment, NUMS closely follows Federal and provincial HSSC textbooks with particular focus on conceptual clarity and textbook accuracy. Select any subject card below to jump directly into chapter-wise syllabus review.',
  },
  {
    slug: 'pieas',
    name: 'PIEAS',
    fullName: 'PIEAS Undergraduate Admission Test',
    subjects: ['mathematics', 'physics', 'chemistry', 'english'],
    overview: 'Explore chapter-based practice and use the official PIEAS admission materials to confirm the current test format.',
  },
  {
    slug: 'aku',
    name: 'AKU',
    fullName: 'Aga Khan University MBBS Aptitude Test',
    subjects: ['biology', 'chemistry', 'physics', 'mathematics'],
    overview: 'Explore chapter-based practice and use the official Aga Khan University admissions materials to confirm the current test format.',
  },
];

const readStudyData = file => JSON.parse(fs.readFileSync(path.join(ROOT, 'src', file + '.json'), 'utf8'));
const guideData = readStudyData('studyGuides');
const intro = readStudyData('studyIntro');

function studySections(sections) {
  return sections.map(({ heading, paragraphs }) =>
    '<h2>' + escapeHtml(heading) + '</h2>' + paragraphs.map(p => '<p>' + escapeHtml(p) + '</p>').join('')
  ).join('');
}

function publicGuides() {
  const { guides, author, date, title, description } = guideData;
  const link = (href, label) => '<a href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>';
  const guideLink = item => link('/guides/' + item.slug, item.title);
  const index = {
    path: '/guides', title, description,
    bodyHtml: renderSharedShell({ heading: title, bodyHtml: '<p>' + escapeHtml(description) + '</p>' +
      guides.map(g => '<h2>' + guideLink(g) + '</h2><p>' + escapeHtml(g.description) + '</p>').join('') })
  };
  return [index, ...guides.map(g => {
    const path = '/guides/' + g.slug;
    const bodyHtml = [
      '<p>' + escapeHtml(author) + ' · Published <time datetime="' + date + '">' + date + '</time></p>',
      studySections(g.sections),
      '<h2>Frequently asked questions</h2>',
      ...g.faq.map(({q,a}) => '<h3>' + escapeHtml(q) + '</h3><p>' + escapeHtml(a) + '</p>'),
      '<h2>Practice by subject</h2>',
      g.subjects.map(name => link('/mcqs/' + name.toLowerCase(), name + ' MCQs')).join(' · '),
      '<h2>Related guides</h2>',
      guides.filter(item => g.related.includes(item.slug)).map(guideLink).join(' · '),
      '<h2>Official references</h2>',
      g.sources.map(s => link(s.url, s.label)).join(' · ')
    ].join('');
    return {
      path, title: g.title, description: g.description, ogType: 'article',
      jsonLd: { '@context': 'https://schema.org', '@type': 'Article', headline: g.title,
        datePublished: date, author: { '@type': 'Organization', name: author }, url: SITE_ORIGIN + path },
      bodyHtml: renderSharedShell({ heading: g.title, bodyHtml })
    };
  })];
}

function buildStaticPages(syllabus, posts, pricing) {
  const subjectList = Object.entries(syllabus);
  const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');

  const pages = [
    {
      path: '/',
      title: 'Free MDCAT, NUST NET, FAST & ECAT MCQs | Boardly',
      description:
        'Practice MDCAT, NUST NET, UET ECAT, FAST, GIKI, and FSc board MCQs with free study notes, formula sheets, and solved past papers on Boardly.',
      priority: '1.0',
      changefreq: 'daily',
      bodyHtml: renderSharedShell({
        heading: 'Education For Everyone. Practice MCQs. Learn Together.',
        bodyHtml: `
          <p>Boardly is Pakistan's accessible MCQ practice and collaborative learning platform built and run by <a href="https://shsvirtualacademy.pro" rel="noopener noreferrer">SHS Virtual Academy</a>. Master Class 11 (HSSC-I) and Class 12 (HSSC-II) board exams across FBISE, Punjab, Sindh, KPK, and Balochistan alongside university entrance tests including PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, and GIKI.</p>
          <p><a href="/mcqs"><strong>Browse Subject MCQs</strong></a> &middot; <a href="/material"><strong>Study Material Library</strong></a> &middot; <a href="/commons"><strong>Boardly Commons</strong></a> &middot; <a href="/formulas"><strong>Formula Vault</strong></a></p>
          <a href="/guides">Explore all eight exam guides</a>
          ${studySections(intro)}
          <h2>Explore Subject MCQ Banks</h2>
          <ul>
            ${subjectList
              .map(
                ([slug, info]) =>
                  `<li><a href="/mcqs/${slug}">${escapeHtml(info.name)} MCQs</a> (${info.class11.length + info.class12.length} Class 11 &amp; 12 chapters) — <a href="/material/subject/${slug}">${escapeHtml(info.name)} Study Notes &amp; PDFs</a></li>`
              )
              .join('')}
          </ul>
          <h2>University Entrance Test Tracks</h2>
          <ul>
            ${UNIVERSITY_TRACKS.map(
              (u) => `<li><a href="/mcqs/${u.slug}">${escapeHtml(u.name)} — ${escapeHtml(u.fullName)}</a></li>`
            ).join('')}
          </ul>
          <h2>Built Around Pakistani Student Schedules</h2>
          <p>Daily practice targets and study streaks refresh automatically at 12:00 AM Pakistan Standard Time (PKT, Asia/Karachi). Students can browse syllabus chapters, formula sheets, and Boardly Commons study notes openly without a login wall, or sign in for free to save progress, and run timed mock tests. PDF downloads require a paid plan.</p>
        `,
      }),
    },
    {
      path: '/about',
      title: 'About Boardly — Mission & SHS Virtual Academy',
      description:
        'Learn how Founder Muhammad Hashir and SHS Virtual Academy built Boardly to make FSc, MDCAT, NET, and ECAT exam preparation accessible across Pakistan.',
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'Built for Student Excellence Across Pakistan.',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'About Boardly' }],
        bodyHtml: `
          <p>Boardly was founded with a single conviction: high-rigor preparation for Class 11 and Class 12 board exams (FBISE, Punjab, Sindh, KPK, Balochistan) and competitive university entrance tests (PMDC MDCAT, NUMS, UET ECAT, NUST NET, FAST-NUCES, and GIKI) should never depend on expensive coaching academies.</p>
          <h2>Founder — Muhammad Hashir</h2>
          <p>Muhammad Hashir, Founder and Lead Architect of Boardly, designed the platform to replace scattered WhatsApp PDFs and outdated keybooks with a precision study cockpit featuring step-by-step KaTeX derivations, authentic negative-marking test simulations, and peer-driven learning in Boardly Commons.</p>
          <h2>Academic Institution — SHS Virtual Academy</h2>
          <p>Backed by SHS Virtual Academy, Boardly’s syllabus taxonomy, chapter weightages, and community moderation standards ensure every question, formula sheet, and public Boardly Arena test aligns with official Pakistani board and university standards.</p>
          <h2>Core Pillars of Boardly</h2>
          <ul>
            <li><strong>Authentic Exam Patterns:</strong> Timed practice sessions with university-accurate marking schemes, chapter-by-chapter syllabus tracking, and clear mathematical derivations rendered cleanly across mobile and desktop screens.</li>
            <li><strong>Open Student Commons:</strong> Open peer sharing of handwritten notes, solved past papers, formula sheets, and academic doubt resolution—freely readable by every student without paywalls or login walls for browsing.</li>
            <li><strong>Boardly Examiners &amp; Boardly Arena:</strong> Verified student educators and subject specialists publish public mock exams on Boardly Arena with live standings to keep peers sharp, disciplined, and accountable before test day.</li>
          </ul>
          <h2>How Boardly Supports Pakistani Exam Candidates</h2>
          <p>Preparing for HSSC Part I and Part II board examinations across FBISE, Punjab (BISE Lahore, Rawalpindi, Multan, Faisalabad, Gujranwala), Sindh, KPK, and Balochistan boards—while simultaneously targeting PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, and GIKI—often forces students to juggle fragmented PDFs, unverified answer keys, and rigid coaching schedules. Boardly brings syllabus-aligned chapter banks, formula vaults, study notes, and peer Q&amp;A into one distraction-free study workspace built specifically for Pakistan’s academic calendar and PKT (Asia/Karachi) midnight study resets.</p>
          <p>Every public subject directory and chapter index is organized directly around official Class 11 and Class 12 curricula in Physics, Chemistry, Biology, Mathematics, Computer Science, and English. Community contributions in Boardly Commons and the Study Material Library are moderated against our Community Guidelines so students can verify definitions, download concise revision sheets, and report errors directly to our review desk.</p>
          <h2>Editorial Independence &amp; Transparency</h2>
          <p>Boardly Technologies operates as an independent educational technology platform under SHS Virtual Academy. We are not officially affiliated with, endorsed by, or operated by PMDC, NUMS, NUST, UET, FAST-NUCES, GIKI, FBISE, or any provincial Board of Intermediate and Secondary Education. All exam names and syllabus references are used strictly to help students identify relevant study topics. For academic corrections, copyright notices, or institutional inquiries, contact our team at <a href="mailto:support@boardly.cfd">support@boardly.cfd</a>.</p>
        `,
      }),
    },
    {
      path: '/contact',
      title: 'Contact Student Support — Boardly',
      description:
        'Get in touch with Boardly Technologies support team in Pakistan. Reach us via WhatsApp at 0305 8969050 or email at support@boardly.cfd.',
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'Contact Boardly Support',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Contact Support' }],
        bodyHtml: `
          <p>Need assistance with your account, plan activation, syllabus question, or reporting a formula error? Every message submitted through our contact form or sent directly to <a href="mailto:support@boardly.cfd">support@boardly.cfd</a> is reviewed directly by the Boardly Technologies and SHS Virtual Academy support desk in Pakistan.</p>
          <h2>Direct Contact Channels</h2>
          <ul>
            <li><strong>Official Support Email:</strong> <a href="mailto:support@boardly.cfd">support@boardly.cfd</a> — for account support, academic corrections, Boardly Examiner applications, institutional partnerships, privacy requests, and copyright notices.</li>
            <li><strong>Phone &amp; WhatsApp Helpdesk:</strong> <a href="tel:+923058969050">0305 8969050</a> (<a href="https://wa.me/923058969050" rel="noopener noreferrer">Open WhatsApp</a>) — fastest channel for urgent test session questions and local payment receipt confirmations.</li>
            <li><strong>Desk Operating Hours:</strong> Monday to Saturday, 10:00 AM – 10:00 PM PKT (Asia/Karachi). Inquiries sent overnight are answered the following morning within 24 hours.</li>
          </ul>
          <h2>How Our Student Helpdesk Can Assist You</h2>
          <h3>Account Access &amp; Local Plan Activation</h3>
          <p>Need help signing in, switching your exam track, or verifying a JazzCash, Opay, SadaPay, NayaPay, or bank transfer receipt? Include your registered account email address and payment slip reference so our billing desk can verify and activate your plan promptly.</p>
          <h3>MCQ, Answer Key &amp; Formula Corrections</h3>
          <p>Accuracy matters for high-stakes exams like PMDC MDCAT, NUST NET, UET ECAT, FAST, and HSSC board papers. If you spot a typo, KaTeX formatting issue, or textbook discrepancy in any question or formula sheet, send us the chapter URL and details for academic review.</p>
          <h3>Boardly Examiners &amp; Institutional Partnerships</h3>
          <p>Educators, academies, and verified top-performing students interested in authoring Boardly Arena mock exams or collaborating with SHS Virtual Academy can email <a href="mailto:support@boardly.cfd">support@boardly.cfd</a> with their subject specialization and background.</p>
          <h3>Content Removal, Copyright &amp; Privacy Requests</h3>
          <p>To report inappropriate posts in Boardly Commons, submit a copyright/DMCA takedown notice, or request account deletion under our <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms of Service</a>, write to <a href="mailto:support@boardly.cfd">support@boardly.cfd</a> with the exact page link. You can also review quick answers on our <a href="/faq">FAQ</a> page.</p>
        `,
      }),
    },
    {
      path: '/faq',
      title: 'Frequently Asked Questions (FAQ) — Boardly',
      description:
        'Get answers about Boardly MCQ banks, timed MDCAT, NET, and ECAT mock tests, Free, Plus, Pro, and Max plans, PKT resets, and Pakistani payment methods.',
      priority: '0.8',
      changefreq: 'weekly',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'What are the Boardly plans and how much do they cost in PKR?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: `Boardly offers four plans in ascending order: Free (PKR 0), Plus (PKR ${fmtNum(pricing.pro.monthlyPkr)}/month or PKR ${fmtNum(pricing.pro.annualPkr)}/year), Pro (PKR ${fmtNum(pricing.plus.monthlyPkr)}/month or PKR ${fmtNum(pricing.plus.annualPkr)}/year), and Max (PKR ${fmtNum(pricing.max.monthlyPkr)}/month or PKR ${fmtNum(pricing.max.annualPkr)}/year). Choosing yearly billing saves 2 months compared to monthly billing.`,
            },
          },
          {
            '@type': 'Question',
            name: 'How do I pay for a paid plan if I do not have an international credit card?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Boardly supports 100% local payment methods in Pakistan including JazzCash, Opay, SadaPay, NayaPay, and direct local bank transfer.',
            },
          },
          {
            '@type': 'Question',
            name: 'When do daily practice limits and study streaks refresh?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Daily practice counters and study streaks reset automatically every night at 12:00 AM Pakistan Standard Time (PKT, Asia/Karachi, UTC+5).',
            },
          },
        ],
      },
      bodyHtml: renderSharedShell({
        heading: 'Frequently Asked Questions',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'FAQ' }],
        bodyHtml: `
          <p>Everything you need to know about practicing subject MCQs on Boardly, browsing study notes in Commons, taking timed Boardly Arena mocks published by Boardly Examiners, choosing between Free, Plus, Pro, and Max plans, and upgrading with local Pakistani payment methods.</p>
          <h2>What are the Boardly plans and how much do they cost in PKR?</h2>
          <p>Boardly offers four plans in ascending order: <strong>Free</strong> (PKR 0), <strong>Plus</strong> (PKR ${fmtNum(pricing.pro.monthlyPkr)}/month or PKR ${fmtNum(pricing.pro.annualPkr)}/year), <strong>Pro</strong> (PKR ${fmtNum(pricing.plus.monthlyPkr)}/month or PKR ${fmtNum(pricing.plus.annualPkr)}/year), and <strong>Max</strong> (PKR ${fmtNum(pricing.max.monthlyPkr)}/month or PKR ${fmtNum(pricing.max.annualPkr)}/year). Yearly plans include a <strong>Save about 2 months</strong> discount compared to paying monthly. Pro includes everything in Plus, and Max includes everything in Pro.</p>
          <h2>Can I practice with timed conditions and negative marking?</h2>
          <p>Yes. Boardly offers untimed chapter practice and timed mock tests. For mocks with a configurable penalty, leave it off when simulating PMDC MDCAT or NUST NET, as neither official exam deducts marks for incorrect answers. For other exams, follow the testing authority’s current rules.</p>
          <h2>When do daily practice limits and study streaks refresh?</h2>
          <p>Daily practice counters, free attempt quotas, and daily study streaks reset automatically every night at 12:00 AM Pakistan Standard Time (PKT, Asia/Karachi, UTC+5). This ensures your daily targets always align with Pakistan’s study schedule rather than foreign server timezones.</p>
          <h2>Which Pakistani boards, subjects, and university entry tests are covered?</h2>
          <p>Boardly covers Class 11 (HSSC-I) and Class 12 (HSSC-II) Physics, Chemistry, Biology, Mathematics, Computer Science, and English across FBISE, Punjab (BISE Lahore, Rawalpindi, Multan, Faisalabad, Gujranwala), Sindh, KPK, and Balochistan curricula, alongside dedicated tracks for PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, and GIKI.</p>
          <h2>Do I need an account to browse study material and syllabus chapters?</h2>
          <p>No. Visitors can freely explore our public Subject MCQs directory, chapter syllabi, Formula Vault, Study Material Library, and Boardly Commons discussions without creating an account. Signing in for free unlocks saved attempt history, personalized weak-topic analytics, posting in Commons, and full timed mock sessions. Free members can read notes online. PDF downloads require Plus, Pro, or Max.</p>
          <h2>What is Boardly Commons and how does peer note sharing work?</h2>
          <p>Boardly Commons is our open student academic community where students and educators share handwritten notes, solved past papers, concise formula sheets, and conceptual doubts. Every public post can be read by visitors, while signed-in students can upload study resources, upvote helpful guides, comment with step-by-step solutions, and report inaccurate material for moderator review.</p>
          <h2>What are Boardly Arena public mocks and who are Boardly Examiners?</h2>
          <p>Boardly Examiners are verified student mentors, subject specialists, and educators approved by our academic team to author and publish structured mock exams on Boardly Arena. Students can inspect test syllabi and live standings publicly, and sign in to take full timed exams and compare their performance nationwide.</p>
          <h2>How do I pay for a paid plan if I do not have an international credit card?</h2>
          <p>Boardly is built for Pakistani students and supports 100% local payment methods including JazzCash, Opay, SadaPay, NayaPay, and direct local bank transfer. After submitting your payment slip reference, our support team verifies the transaction quickly so you can continue preparing without needing a Visa or Mastercard.</p>
          <h2>Can I study effectively on a smartphone or low-bandwidth connection?</h2>
          <p>Yes. Every test runner, mathematical equation rendered with KaTeX, Commons post, and Study Material page is designed to load quickly and stay legible on standard Android phones, iPhones, tablets, and desktop laptops without heavy downloads.</p>
          <h2>How do I report a wrong MCQ answer key or broken study material link?</h2>
          <p>If you notice a typographical error, textbook mismatch, or broken PDF attachment anywhere on Boardly, you can use the in-page Report button or email the page URL and correction details directly to <a href="mailto:support@boardly.cfd">support@boardly.cfd</a>. Our academic quality team reviews every report against standard HSSC textbooks.</p>
          <h2>Is Boardly affiliated with PMDC, NUST, UET, FAST, or any official board?</h2>
          <p>No. Boardly is an independent educational preparation platform built and operated by SHS Virtual Academy and Boardly Technologies. Official registration dates, roll number slips, and merit lists are published solely by the respective universities and Boards of Intermediate and Secondary Education.</p>
        `,
      }),
    },
    {
      path: '/privacy',
      title: 'Privacy Policy — Boardly',
      description:
        'Read Boardly Technologies Privacy Policy covering student account information, study analytics, Google AdSense cookies, Firebase storage, and your data rights.',
      priority: '0.7',
      changefreq: 'monthly',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Privacy Policy',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Privacy Policy' }],
        bodyHtml: `
          <p>Boardly Technologies and SHS Virtual Academy (“Boardly”, “we”, “our”) are committed to safeguarding the personal privacy of students, educators, and visitors using <strong>https://boardly.cfd</strong>. This Privacy Policy explains what information we collect, how it is used to deliver exam preparation services, how advertising and analytics cookies work, and how you can exercise your data rights.</p>
          <h2>1. Information We Collect</h2>
          <p>You may browse public Boardly pages—including our Subject MCQs hub, Study Material Library, Formula Vault, and Boardly Commons posts—without creating an account. When you register for an account, we collect your name, email address, chosen exam track, and optional profile preferences via Firebase Authentication. As you practice MCQs, complete timed mocks, or participate in Boardly Commons, we store your test attempts, subject accuracy summaries, bookmarked resources, and community posts so your study progress stays synchronized across devices.</p>
          <h2>2. Local Payments &amp; Billing Records</h2>
          <p>When students upgrade a plan using JazzCash, Opay, SadaPay, NayaPay, or local bank transfer, we retain only the payment slip reference, verification status, and subscription period necessary to activate and support your plan. Boardly never stores raw credit card numbers or banking PINs.</p>
          <h2>3. How We Use Information</h2>
          <p>We use collected information strictly to authenticate your account, calculate chapter mastery analytics, reset daily study streaks at midnight Pakistan Standard Time (PKT), deliver community notifications, prevent abuse or spam in Boardly Commons, respond to support tickets, and maintain platform reliability. We never sell student personal information to third-party data brokers.</p>
          <h2>4. Cookies, Analytics &amp; Advertising (Google AdSense)</h2>
          <p>Boardly uses essential browser storage to remember your theme preference (light/dark mode), language selection, and signed-in session state. On eligible free-tier public pages, third-party advertising partners such as Google AdSense may use cookies or similar technologies to display relevant advertisements and measure ad performance. Visitors may manage or opt out of personalized advertising through Google Ads Settings or browser cookie controls. Eligible paid-plan subscribers with ad-free preferences enabled do not load advertising scripts.</p>
          <h2>5. Public Community Content &amp; Student Safety</h2>
          <p>Study notes, doubts, comments, and files you choose to publish in Boardly Commons are publicly viewable to assist fellow students. Please avoid sharing private phone numbers, home addresses, CNIC details, or roll number slips in public posts or uploaded attachments. You may edit or delete your own posts or contact our moderation desk for prompt removal.</p>
          <h2>6. Data Retention, Security &amp; Your Rights</h2>
          <p>All account authentication and database communication is encrypted in transit over HTTPS/TLS. You have the right to request access to your account data, correct inaccurate profile details, or permanently delete your account and associated personal records. To submit any privacy inquiry or deletion request, email <a href="mailto:support@boardly.cfd">support@boardly.cfd</a> from your registered email address.</p>
        `,
      }),
    },
    {
      path: '/terms',
      title: 'Terms of Service — Boardly',
      description:
        'Boardly Technologies Terms of Service governing student accounts, Boardly Commons uploads, local subscriptions, intellectual property, and acceptable use.',
      priority: '0.7',
      changefreq: 'monthly',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Terms of Service',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Terms of Service' }],
        bodyHtml: `
          <p>Welcome to Boardly (<strong>https://boardly.cfd</strong>), operated by Boardly Technologies and SHS Virtual Academy. By accessing our public study resources or creating a student account, you agree to these Terms of Service and our <a href="/privacy">Privacy Policy</a> and <a href="/guidelines">Community Guidelines</a>.</p>
          <h2>1. Educational Purpose &amp; Non-Affiliation</h2>
          <p>Boardly provides independent MCQ practice tools, syllabus directories, formula sheets, peer study material sharing, and timed mock exams designed for Pakistani HSSC (Class 11 and Class 12) and university entrance test candidates (PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, and GIKI). Boardly is not officially affiliated with, endorsed by, or operated by any university, PMDC, NUMS, FBISE, or provincial Board of Intermediate and Secondary Education. Always verify official admission deadlines, syllabus updates, and merit criteria directly with the relevant testing authority.</p>
          <h2>2. Accounts &amp; Acceptable Use</h2>
          <p>You are responsible for maintaining the confidentiality of your account credentials and for all activity conducted under your account. Automated scraping, brute-force attacks, bypassing access quotas, impersonating Boardly Examiners or staff, or distributing malware are strictly prohibited and may result in immediate account suspension.</p>
          <h2>3. Boardly Commons &amp; User-Contributed Material</h2>
          <p>Students and educators retain ownership of original notes and explanations they upload to Boardly Commons, while granting Boardly a non-exclusive license to host, display, and format that educational material for community learning. You represent that any PDF, image, or text you upload does not infringe third-party copyrights, leak confidential live exam papers, or violate our Community Guidelines. Boardly reserves the right to remove reported or infringing content promptly upon notice to <a href="mailto:support@boardly.cfd">support@boardly.cfd</a>.</p>
          <h2>4. Paid Plans, Local Payments &amp; Virtual Rewards</h2>
          <p>Paid study plans purchased via JazzCash, Opay, SadaPay, NayaPay, or bank transfer grant access to additional study features for the duration specified on our <a href="/pricing">Pricing</a> page. Virtual community credits such as Kobans have no cash value, cannot be exchanged for real currency, and are governed by fair-use anti-abuse rules. For billing questions or disputed payments, contact <a href="mailto:support@boardly.cfd">support@boardly.cfd</a> or WhatsApp 0305 8969050.</p>
          <h2>5. Disclaimers &amp; Limitation of Liability</h2>
          <p>While our academic team and Boardly Examiners strive to maintain high textbook accuracy across all study material and mock exams, Boardly is provided on an “as-is” and “as-available” basis without guarantees of specific admission outcomes or exam scores. To the fullest extent permitted by applicable law, Boardly Technologies and SHS Virtual Academy shall not be liable for indirect or consequential damages arising from service interruptions or study decisions.</p>
          <h2>6. Contact &amp; Updates</h2>
          <p>We may update these Terms periodically as Boardly evolves; continued use of the platform following updates indicates acceptance of the revised Terms. Questions regarding these Terms may be directed to <a href="mailto:support@boardly.cfd">support@boardly.cfd</a>.</p>
        `,
      }),
    },
    {
      path: '/features',
      title: 'Platform Features — Timed Mocks & Commons | Boardly',
      description:
        'Explore Boardly features: syllabus-aligned MCQs, timed negative-marking mocks, KaTeX derivations, Formula Vault, and Boardly Commons.',
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'Everything Built for Serious Pakistani Exam Prep',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Platform Features' }],
        bodyHtml: `
          <p>Boardly combines structured syllabus MCQ banks, realistic timed testing, peer-shared study material, and chapter-level analytics into one focused web application engineered for Class 11, Class 12, MDCAT, NUST NET, UET ECAT, FAST-NUCES, and GIKI candidates.</p>
          <ul>
            <li><strong>Chapter-Wise Subject MCQs:</strong> Practice Physics, Chemistry, Biology, Mathematics, Computer Science, and English aligned directly with FBISE and provincial HSSC textbooks.</li>
            <li><strong>Timed Exam Simulations &amp; Negative Marking:</strong> Practice with countdown clocks and enable penalties only when your target exam uses them.</li>
            <li><strong>Formula Vault:</strong> Quick-reference mathematical, physical, and chemical equations cleanly formatted with KaTeX for rapid pre-exam revision.</li>
            <li><strong>Boardly Commons &amp; Study Material Library:</strong> Browse handwritten notes, solved past papers, and subject discussions shared by students across Pakistan.</li>
            <li><strong>Boardly Arena Public Mocks:</strong> Compete in structured mock exams authored by verified Boardly Examiners and benchmark your score against peers nationwide.</li>
          </ul>
          <p><a href="/mcqs">Explore Subject MCQs</a> &middot; <a href="/material">Browse Study Material</a> &middot; <a href="/pricing">Compare Plans</a></p>
        `,
      }),
    },
    {
      path: '/how-it-works',
      title: 'How Boardly Works — Study Workflow for Exams',
      description:
        'See how Pakistani students use Boardly to pick their exam track, practice weak chapters, review explanations, and boost board and entry test scores.',
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'How Boardly Works',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'How Boardly Works' }],
        bodyHtml: `
          <p>Boardly turns chaotic exam preparation into a simple, repeatable daily study loop designed for HSSC Part I, HSSC Part II, MDCAT, NUST NET, UET ECAT, FAST-NUCES, and GIKI candidates.</p>
          <ol>
            <li><strong>Pick Your Subject or University Track:</strong> Open the <a href="/mcqs">Subject MCQs</a> hub and choose either your Class 11/12 subject or your target admission exam track.</li>
            <li><strong>Review Notes &amp; Formulas First:</strong> Use the <a href="/material">Study Material Library</a> and <a href="/formulas">Formula Vault</a> to refresh core equations, definitions, and solved board questions.</li>
            <li><strong>Run Focused Chapter Drills:</strong> Practice chapter-by-chapter MCQs to pinpoint conceptual gaps before attempting full-length timed papers.</li>
            <li><strong>Test Yourself on Boardly Arena:</strong> Take timed public mock exams published by verified <a href="/examiners">Boardly Examiners</a> to build stamina under exam pressure.</li>
            <li><strong>Ask Doubts &amp; Share Notes in Commons:</strong> Join <a href="/commons">Boardly Commons</a> to discuss tricky derivations and download peer-reviewed revision sheets.</li>
          </ol>
        `,
      }),
    },
    {
      path: '/pricing',
      title: 'Pricing & Local Plans — Boardly',
      description:
        `Compare Boardly plans: Free (PKR 0), Plus (PKR ${fmtNum(pricing.pro.monthlyPkr)}/mo), Pro (PKR ${fmtNum(pricing.plus.monthlyPkr)}/mo), and Max (PKR ${fmtNum(pricing.max.monthlyPkr)}/mo). Save about 2 months on yearly plans.`,
      priority: '0.8',
      changefreq: 'weekly',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Boardly Exam Prep Memberships',
        description:
          'Student-friendly exam preparation plans in ascending order: Free, Plus, Pro, and Max with local Pakistani payments.',
        brand: { '@type': 'Brand', name: 'Boardly' },
        offers: [
          { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
          { '@type': 'Offer', name: 'Boardly Plus Monthly', price: String(pricing.pro.monthlyPkr), priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
          { '@type': 'Offer', name: 'Boardly Plus Yearly (Save about 2 months)', price: String(pricing.pro.annualPkr), priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
          { '@type': 'Offer', name: 'Boardly Pro Monthly', price: String(pricing.plus.monthlyPkr), priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
          { '@type': 'Offer', name: 'Boardly Pro Yearly (Save about 2 months)', price: String(pricing.plus.annualPkr), priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
          { '@type': 'Offer', name: 'Boardly Max Monthly', price: String(pricing.max.monthlyPkr), priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
          { '@type': 'Offer', name: 'Boardly Max Yearly (Save about 2 months)', price: String(pricing.max.annualPkr), priceCurrency: 'PKR', url: `${SITE_ORIGIN}/pricing` },
        ],
      },
      bodyHtml: renderSharedShell({
        heading: 'Honest Local Pricing for Pakistani Students',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Pricing & Plans' }],
        bodyHtml: `
          <p>Boardly offers a generous free tier so every student across Pakistan can browse Subject MCQs, Formula Vault sheets, and Boardly Commons without paying a rupee. Paid tiers scale cleanly in order from <strong>Plus</strong> to <strong>Pro</strong> to <strong>Max</strong>, and yearly plans include a <strong>Save about 2 months</strong> discount.</p>
          <h2>Boardly Plans in PKR (Monthly &amp; Yearly — Save about 2 months)</h2>
          <ul>
            <li><strong>Free (PKR 0):</strong> ${pricing.free.aiCreditsPerMonth} AI credits/month, ${pricing.free.testsPerDay} tests/day, core chapters, ${pricing.free.historyLabel} history, online formula sheets.</li>
            <li><strong>Plus (PKR ${fmtNum(pricing.pro.monthlyPkr)}/month &middot; PKR ${fmtNum(pricing.pro.annualPkr)}/year — Save about 2 months):</strong> ${pricing.pro.aiCreditsPerMonth} AI credits/month, ${pricing.pro.testsPerDay} tests/day, all chapters unlocked, ${pricing.pro.pdfDownloadsPerHour} PDF downloads/hour, ${pricing.pro.historyLabel} history, ad-free studying.</li>
            <li><strong>Pro (PKR ${fmtNum(pricing.plus.monthlyPkr)}/month &middot; PKR ${fmtNum(pricing.plus.annualPkr)}/year — Save about 2 months):</strong> Everything in Plus plus ${fmtNum(pricing.plus.aiCreditsPerMonth)} AI credits/month, ${pricing.plus.testsPerDay} tests/day, ${pricing.plus.pdfDownloadsPerHour} PDF downloads/hour, ${pricing.plus.historyLabel} history, mistake review &amp; downloadable formula sheets.</li>
            <li><strong>Max (PKR ${fmtNum(pricing.max.monthlyPkr)}/month &middot; PKR ${fmtNum(pricing.max.annualPkr)}/year — Save about 2 months):</strong> Everything in Pro plus monthly AI credits as shown on the live pricing page, ${pricing.max.testsPerDay} tests/day, ${pricing.max.pdfDownloadsPerHour} PDF downloads/hour, ${pricing.max.historyLabel} history, dynamic post-test study plan &amp; fastest priority support.</li>
          </ul>
          <h2>Local Payment Methods Supported</h2>
          <p>No international credit card is required. Students can activate plans using JazzCash, Opay, SadaPay, NayaPay, or direct Pakistani bank transfers with rapid verification by our student helpdesk (<a href="mailto:support@boardly.cfd">support@boardly.cfd</a> or WhatsApp 0305 8969050).</p>
          <p>All daily practice quotas refresh at midnight Pakistan Standard Time (PKT). Visit our <a href="/faq">FAQ</a> or <a href="/contact">Contact Support</a> page if you have billing questions.</p>
        `,
      }),
    },
    {
      path: '/guidelines',
      title: 'Community Guidelines — Boardly Commons',
      description:
        'Boardly Commons academic integrity, respectful discussion, copyright compliance, and moderation standards for Pakistani students and educators.',
      priority: '0.7',
      changefreq: 'monthly',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Community Guidelines',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Community Guidelines' }],
        bodyHtml: `
          <p>Boardly Commons exists to help Pakistani students learn faster through accurate notes, constructive doubt resolution, and respectful academic collaboration. Every member posting, commenting, or uploading study material agrees to follow these standards:</p>
          <ul>
            <li><strong>Keep Content Academic &amp; Accurate:</strong> Share genuine study notes, solved past papers, formula sheets, and exam strategies. Clearly label the board, class level, and subject.</li>
            <li><strong>Respect Copyright &amp; Exam Integrity:</strong> Do not upload pirated commercial textbooks, leaked ongoing examination papers, or content you do not have permission to share.</li>
            <li><strong>Stay Constructive &amp; Civil:</strong> Harassment, hate speech, spam, self-promotion, or misleading answer keys are removed promptly by moderators.</li>
            <li><strong>Protect Student Privacy:</strong> Never post personal phone numbers, home addresses, roll numbers, or private contact details in public threads.</li>
          </ul>
          <p>To report violations or request content removal, use the Report option on any post or email <a href="mailto:support@boardly.cfd">support@boardly.cfd</a>.</p>
        `,
      }),
    },
    {
      path: '/commons/about',
      title: 'About Boardly Commons — Open Student Study Network',
      description:
        'Discover how Boardly Commons lets Pakistani Class 11, Class 12, MDCAT, NET, and ECAT students share handwritten notes, past papers, and solve doubts together.',
      priority: '0.7',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'About Boardly Commons',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Commons', href: '/commons' },
          { label: 'About Commons' },
        ],
        bodyHtml: `
          <p>Boardly Commons is an open academic study community created so Pakistani students no longer have to hunt through broken links and unorganized group chats to find quality revision material. Students and educators upload chapter summaries, handwritten notes, solved past papers, formula sheets, and conceptual doubts organized cleanly by subject and exam target.</p>
          <p>Anyone can read Commons posts openly without signing in. Creating a free account allows you to publish study guides, upvote accurate explanations, ask follow-up questions in comments and read notes online. Please review our <a href="/guidelines">Community Guidelines</a> before posting.</p>
          <p><a href="/commons">Open Boardly Commons Feed</a> &middot; <a href="/material">Browse Study Material Library</a></p>
        `,
      }),
    },
    {
      path: '/grand-line',
      title: 'Boardly Arena — Public Timed Mock Exams',
      description:
        'Explore public timed mock exams on Boardly Arena authored by verified Boardly Examiners for MDCAT, NUST NET, UET ECAT, FAST, GIKI, and HSSC board prep.',
      priority: '0.8',
      changefreq: 'daily',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Arena — Public Mock Exams',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Boardly Arena' }],
        bodyHtml: `
          <p>Boardly Arena is Boardly’s public timed mock exam arena where verified <a href="/examiners">Boardly Examiners</a> publish structured full-length and chapter mock tests for Pakistani HSSC and university entrance candidates.</p>
          <p>Browse published exam syllabi, question counts, and marking criteria openly, then sign in to sit realistic timed tests and benchmark your readiness across Physics, Chemistry, Biology, Mathematics, Computer Science, and English.</p>
          <p><a href="/grand-line/about">How Boardly Arena Works</a> &middot; <a href="/mcqs">Practice Subject MCQs</a></p>
        `,
      }),
    },
    {
      path: '/grand-line/about',
      title: 'About Boardly Arena — Competitive Mock Exam System | Boardly',
      description:
        'Learn how Boardly Arena timed mock exams, Examiner-authored tests, scoring rules, and fair-play verification help students prepare for exam day.',
      priority: '0.7',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'About Boardly Arena',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Boardly Arena', href: '/grand-line' },
          { label: 'About Boardly Arena' },
        ],
        bodyHtml: `
          <p>Boardly Arena bridges the gap between casual chapter practice and high-pressure admission exam halls. Every mock published on Boardly Arena follows transparent timing rules, subject distributions, and clear post-test score breakdowns authored by approved <a href="/examiners">Boardly Examiners</a>.</p>
          <p>Whether you are preparing for PMDC MDCAT, NUST NET, UET ECAT, FAST-NUCES, GIKI, or FBISE/BISE board finals, sitting timed Boardly Arena tests builds pacing discipline and exposes weak topics early enough to fix them.</p>
        `,
      }),
    },
    {
      path: '/examiners',
      title: 'Boardly Examiners — Verified Educators & Mock Test Authors',
      description:
        'Meet Boardly Examiners—verified Pakistani educators and top-performing student mentors who author public mock exams and academic guides on Boardly.',
      priority: '0.7',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Examiners Program',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Boardly Examiners' }],
        bodyHtml: `
          <p>Boardly Examiners are verified educators, subject specialists, and high-achieving university students approved by Boardly Technologies and SHS Virtual Academy to author structured mock exams on <a href="/grand-line">Boardly Arena</a> and contribute high-accuracy study material in <a href="/commons">Boardly Commons</a>.</p>
          <p>Every Examiner applicant is vetted for subject mastery across HSSC and university entry test curricula so students can trust the rigor, clarity, and syllabus alignment of Examiner-published assessments. Interested educators can contact <a href="mailto:support@boardly.cfd">support@boardly.cfd</a>.</p>
        `,
      }),
    },
    {
      path: '/kobans',
      title: 'About Kobans — Student Study Rewards | Boardly',
      description:
        'Understand how Boardly Kobans reward consistent daily study streaks, verified community contributions, and mock test milestones.',
      priority: '0.7',
      changefreq: 'monthly',
      bodyHtml: renderSharedShell({
        heading: 'About Kobans on Boardly',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'About Kobans' }],
        bodyHtml: `
          <p>Kobans are Boardly’s non-monetary student engagement credits earned through consistent daily MCQ practice, PKT study streaks, helpful peer contributions in <a href="/commons">Boardly Commons</a>, and verified academic milestones.</p>
          <p>Designed strictly to motivate steady study habits rather than cramming, Kobans unlock cosmetic profile perks and student rewards inside Boardly. Kobans hold no monetary value and cannot be exchanged for cash. Learn more on our <a href="/rewards">Rewards</a> page.</p>
        `,
      }),
    },
    {
      path: '/rewards',
      title: 'Student Study Rewards & Milestones — Boardly',
      description:
        'Explore how Boardly rewards disciplined daily practice streaks, mock test consistency, and helpful peer note sharing for Pakistani students.',
      priority: '0.7',
      changefreq: 'monthly',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Student Rewards',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Rewards' }],
        bodyHtml: `
          <p>Consistency wins competitive exams. Boardly’s Rewards system celebrates students who show up every day—tracking PKT midnight study streaks, chapter completion milestones, and peer-upvoted study resources in Boardly Commons.</p>
          <p>Earn <a href="/kobans">Kobans</a> and profile milestones simply by sticking to your daily board and entry test preparation schedule. Start browsing <a href="/mcqs">Subject MCQs</a> or <a href="/material">Study Material</a> today.</p>
        `,
      }),
    },
    {
      path: '/formulas',
      title: 'Formula Vault — Physics, Chemistry & Math | Boardly',
      description:
        'Review Class 11 and 12 Physics, Chemistry, and Mathematics equations in the Boardly Formula Vault for FBISE, MDCAT, NUST NET, ECAT, and GIKI.',
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'Boardly Formula Vault',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Formula Vault' }],
        bodyHtml: `
          <p>The Boardly Formula Vault organizes essential equations, physical constants, trigonometric identities, calculus differentiation and integration rules, thermodynamics laws, electrostatics formulas, and chemical equilibrium expressions into one fast-loading revision sheet for Pakistani HSSC and entry test students.</p>
          <p>Pair rapid formula review with chapter practice in our <a href="/mcqs">Subject MCQs</a> bank or download chapter-wise formula PDFs from the <a href="/material">Study Material Library</a>.</p>
        `,
      }),
    },
    {
      path: '/mcqs',
      title: 'Subject-Wise MCQs Bank — MDCAT, NET & FSc | Boardly',
      description:
        'Practice chapter-wise Class 11 and 12 board exam and MDCAT, NUST NET, UET ECAT, FAST, and GIKI entrance test MCQs on Boardly.',
      priority: '0.9',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: 'Practice MCQs by Subject, University & Chapter',
        breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Subject MCQs' }],
        bodyHtml: `
          <p>Explore Boardly’s structured question bank for Pakistani Class 11 (HSSC-I) and Class 12 (HSSC-II) board exams alongside PMDC MDCAT, NUMS, NUST NET, FAST-NUCES, UET ECAT, and GIKI admission tests.</p>
          <h2>University Entrance Test Tracks</h2>
          <ul>
            ${UNIVERSITY_TRACKS.map(
              (u) =>
                `<li><a href="/mcqs/${u.slug}"><strong>${escapeHtml(u.name)}</strong></a> — ${escapeHtml(u.fullName)}</li>`
            ).join('')}
          </ul>
          <h2>All Subjects &amp; Syllabus Chapters</h2>
          ${subjectList
            .map(
              ([slug, info]) => `
            <section style="margin-bottom:20px;">
              <h3><a href="/mcqs/${slug}">${escapeHtml(info.name)} MCQs (${info.class11.length + info.class12.length} Chapters)</a></h3>
              <p>${escapeHtml(SUBJECT_OVERVIEWS[slug] || '')}</p>
              <p><a href="/mcqs/${slug}">Browse all ${escapeHtml(info.name)} chapters</a> &middot; <a href="/material/subject/${slug}">${escapeHtml(info.name)} Study Notes &amp; PDFs</a></p>
            </section>`
            )
            .join('')}
        `,
      }),
    },
  ];

  // 6 Subject MCQ Hubs
  for (const [slug, info] of subjectList) {
    pages.push({
      path: `/mcqs/${slug}`,
      title: `${info.name} MCQs — Class 11 & 12 Chapters | Boardly`,
      description: `Browse all Class 11 and Class 12 ${info.name} chapters on Boardly and practice topic-wise MCQs for FBISE, MDCAT, NUST NET, and ECAT.`,
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: `${info.name} Chapters & MCQs`,
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Subject MCQs', href: '/mcqs' },
          { label: info.name },
        ],
        bodyHtml: `
          <p>${escapeHtml(SUBJECT_OVERVIEWS[slug] || '')}</p>
          <h2>Class 11 (HSSC-I) ${escapeHtml(info.name)} Chapters</h2>
          <ol>
            ${info.class11
              .map((ch) => `<li><a href="/mcqs/${slug}/${publicChapterSlug(ch)}">${escapeHtml(ch)}</a></li>`)
              .join('')}
          </ol>
          <h2>Class 12 (HSSC-II) ${escapeHtml(info.name)} Chapters</h2>
          <ol>
            ${info.class12
              .map((ch) => `<li><a href="/mcqs/${slug}/${publicChapterSlug(ch)}">${escapeHtml(ch)}</a></li>`)
              .join('')}
          </ol>
          <p><a href="/material/subject/${slug}">${escapeHtml(info.name)} Notes &amp; Past Papers</a> &middot; <a href="/commons/subject/${slug}">${escapeHtml(info.name)} Community Discussions</a></p>
        `,
      }),
    });
  }

  // University MCQ Tracks
  for (const uni of UNIVERSITY_TRACKS) {
    pages.push({
      path: `/mcqs/${uni.slug}`,
      title: `${uni.name} MCQs & Practice Test Bank | Boardly`,
      description: `Practice structured ${uni.name} chapters and entrance exam MCQs covering ${uni.subjects.join(', ')} on Boardly.`,
      priority: '0.8',
      changefreq: 'weekly',
      bodyHtml: renderSharedShell({
        heading: `${uni.name} MCQs & Subject Bank`,
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Subject MCQs', href: '/mcqs' },
          { label: uni.name },
        ],
        bodyHtml: `
          <p>${escapeHtml(uni.overview)}</p>
          ${uni.source ? `<p><a href="${escapeHtml(uni.source)}">Official ${escapeHtml(uni.name)} test format</a></p>` : ''}
          <h2>${escapeHtml(uni.name)} Syllabus Subjects</h2>
          ${uni.subjects
            .map((sSlug) => {
              const info = syllabus[sSlug];
              if (!info) return '';
              const topChapters = [...info.class11, ...info.class12].slice(0, 8);
              return `<section style="margin-bottom:18px;">
                <h3><a href="/mcqs/${uni.slug}/${sSlug}">${escapeHtml(uni.name)} ${escapeHtml(info.name)}</a></h3>
                <ul>${topChapters
                  .map((ch) => `<li><a href="/mcqs/${uni.slug}/${sSlug}/${publicChapterSlug(ch)}">${escapeHtml(ch)}</a></li>`)
                  .join('')}</ul>
              </section>`;
            })
            .join('')}
        `,
      }),
    });
  }

  // Material Hub & Commons Hub (populated with real public posts)
  const recentPostsHtml = posts
    .slice(0, 24)
    .map((p) => {
      const slug = buildEntitySlug(p.id, p.title);
      const excerpt = stripMarkdown(p.description || '').slice(0, 180);
      return `<article style="margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid rgba(128,128,128,0.18);">
        <h3 style="margin:0 0 4px;"><a href="/commons/post/${escapeHtml(slug)}">${escapeHtml(p.title)}</a></h3>
        <p style="margin:0 0 4px;font-size:13px;opacity:0.8;">${escapeHtml(p.subject || 'General')} &middot; ${escapeHtml(p.target || 'HSSC / Entry Test')}</p>
        ${excerpt ? `<p style="margin:0;">${escapeHtml(excerpt)}</p>` : ''}
      </article>`;
    })
    .join('');

  pages.push({
    path: '/material',
    title: 'Free Study Material, Notes & Past Papers | Boardly',
    description:
      'Download free FSc board and university entry test notes, formula sheets, and solved past papers shared by Pakistani students on Boardly.',
    priority: '0.9',
    changefreq: 'daily',
    bodyHtml: renderSharedShell({
      heading: 'Study Material Library',
      breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Study Material Library' }],
      bodyHtml: `
        <p>Browse free Pakistani HSSC (Class 11 &amp; Class 12) and university entry test study notes, formula sheets, solved past papers, and revision PDFs contributed by students and educators across Pakistan.</p>
        <h2>Browse by Subject</h2>
        <p>${subjectList
          .map(([sSlug, info]) => `<a href="/material/subject/${sSlug}">${escapeHtml(info.name)}</a>`)
          .join(' &middot; ')}</p>
        <h2>Recent Public Study Resources</h2>
        ${recentPostsHtml}
      `,
    }),
  });

  pages.push({
    path: '/commons',
    title: 'Boardly Commons — Student Notes, Past Papers & Doubts',
    description:
      'Explore Boardly Commons, Pakistan’s open student community for handwritten notes, solved past papers, formula sheets, and study discussions.',
    priority: '0.9',
    changefreq: 'daily',
    bodyHtml: renderSharedShell({
      heading: 'Boardly Commons',
      breadcrumbs: [{ label: 'Home', href: '/' }, { label: 'Boardly Commons' }],
      bodyHtml: `
        <p>Boardly Commons connects Pakistani Class 11, Class 12, MDCAT, NUST NET, UET ECAT, FAST, and GIKI students sharing handwritten notes, formula sheets, solved past papers, and subject discussions.</p>
        <h2>Explore Subjects in Commons</h2>
        <p>${subjectList
          .map(([sSlug, info]) => `<a href="/commons/subject/${sSlug}">${escapeHtml(info.name)}</a>`)
          .join(' &middot; ')}</p>
        <h2>Latest Public Discussions &amp; Notes</h2>
        ${recentPostsHtml}
      `,
    }),
  });

  // Populated Subject Pages for Material & Commons (only subjects that actually have public posts)
  const populatedSlugs = ['physics', 'chemistry', 'biology', 'mathematics', 'computer-science', 'english'];
  for (const sSlug of populatedSlugs) {
    const info = syllabus[sSlug];
    if (!info) continue;
    const matchingPosts = posts.filter((p) => normalizeSubjectSlug(p.subject) === sSlug);
    const itemsHtml = matchingPosts
      .slice(0, 20)
      .map((p) => {
        const slug = buildEntitySlug(p.id, p.title);
        const excerpt = stripMarkdown(p.description || '').slice(0, 180);
        return `<article style="margin-bottom:14px;">
          <h3 style="margin:0 0 4px;"><a href="/commons/post/${escapeHtml(slug)}">${escapeHtml(p.title)}</a></h3>
          ${excerpt ? `<p style="margin:0;">${escapeHtml(excerpt)}</p>` : ''}
        </article>`;
      })
      .join('');

    const hasItems = matchingPosts.length > 0;

    pages.push({
      path: `/material/subject/${sSlug}`,
      title: `${info.name} Study Material, Notes & Past Papers — Boardly`,
      description: `Browse free Class 11 & 12 ${info.name} handwritten notes, formula sheets, and solved board past papers on Boardly.`,
      priority: '0.8',
      changefreq: 'weekly',
      noindex: !hasItems,
      bodyHtml: renderSharedShell({
        heading: `${info.name} Study Material & Notes`,
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Study Material', href: '/material' },
          { label: info.name },
        ],
        bodyHtml: `
          <p>${escapeHtml(SUBJECT_OVERVIEWS[sSlug] || '')}</p>
          <p><a href="/mcqs/${sSlug}">Practice ${escapeHtml(info.name)} Chapter MCQs</a> &middot; <a href="/commons/subject/${sSlug}">View ${escapeHtml(info.name)} Commons Discussions</a></p>
          <h2>${escapeHtml(info.name)} Shared Resources (${matchingPosts.length})</h2>
          ${itemsHtml || `<p>No ${escapeHtml(info.name)} study materials uploaded yet.</p>`}
        `,
      }),
    });

    pages.push({
      path: `/commons/subject/${sSlug}`,
      title: `${info.name} Notes, Doubts & Past Papers — Boardly Commons`,
      description: `Explore student-shared ${info.name} study notes, solved board past papers, and Q&A discussions on Boardly Commons.`,
      priority: '0.8',
      changefreq: 'weekly',
      noindex: !hasItems,
      bodyHtml: renderSharedShell({
        heading: `${info.name} — Boardly Commons`,
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Commons', href: '/commons' },
          { label: info.name },
        ],
        bodyHtml: `
          <p>${escapeHtml(SUBJECT_OVERVIEWS[sSlug] || '')}</p>
          <p><a href="/mcqs/${sSlug}">Practice ${escapeHtml(info.name)} MCQs</a> &middot; <a href="/material/subject/${sSlug}">Browse ${escapeHtml(info.name)} Study Material</a></p>
          <h2>${escapeHtml(info.name)} Community Posts (${matchingPosts.length})</h2>
          ${itemsHtml || `<p>No ${escapeHtml(info.name)} posts yet.</p>`}
        `,
      }),
    });
  }

  return pages;
}

function buildDirectoryPages(syllabus) {
  const pages = [];
  // Only expose full exam directories and canonical chapters with worked examples.
  for (const [subjectSlug, info] of Object.entries(syllabus)) {
    const chapters = [...info.class11, ...info.class12];
    const tracks = [null, ...UNIVERSITY_TRACKS.filter((uni) => uni.subjects.includes(subjectSlug))];
    for (const uni of tracks) {
      const parent = uni ? `/mcqs/${uni.slug}/${subjectSlug}` : `/mcqs/${subjectSlug}`;
      const subjectName = uni ? `${uni.name} ${info.name}` : info.name;
      const breadcrumbs = [
        { label: 'Home', href: '/' },
        { label: 'Subject MCQs', href: '/mcqs' },
        ...(uni ? [{ label: uni.name, href: `/mcqs/${uni.slug}` }] : []),
        { label: info.name, href: parent },
      ];
      if (uni) {
        pages.push({
          path: parent, indexable: chapters.length > 0,
          title: `${subjectName} MCQs | Boardly`,
          description: `Browse ${subjectName} chapters and public practice on Boardly.`,
          bodyHtml: renderSharedShell({
            heading: `${subjectName} Chapters & MCQs`,
            breadcrumbs,
            bodyHtml: `<p>${escapeHtml(uni.overview)}</p><p>${escapeHtml(SUBJECT_OVERVIEWS[subjectSlug] || "")}</p><ul>${chapters.map((name) =>
              `<li><a href="${parent}/${publicChapterSlug(name)}">${escapeHtml(name)}</a></li>`
            ).join('')}</ul>`,
          }),
        });
      }
      for (const [position, name] of chapters.entries()) {
        const next = chapters[position + 1];
        const prefix = { mathematics:'math', physics:'phy' }[subjectSlug];
        const samples = prefix && position < info.class11.length ? worked[prefix+'11-'+String(position+1).padStart(2,'0')] : null;
        const description = `Explore ${name} in the ${subjectName} practice directory on Boardly.`;
        pages.push({
          path: `${parent}/${publicChapterSlug(name)}`,
          indexable: !uni && samples?.length >= 3,
          title: `${name} MCQs — ${subjectName} | Boardly`,
          description,
          bodyHtml: renderSharedShell({
            heading: `${name} — ${subjectName} MCQs`,
            breadcrumbs: [...breadcrumbs, { label: name }],
            bodyHtml: `<p>${escapeHtml(description)}</p>
              ${(samples || []).map(q => '<h2>'+escapeHtml(q.question)+'</h2><ol>'+q.options.map(o=>'<li>'+escapeHtml(o)+'</li>').join('')+'</ol><details><summary>Show answer</summary>'+escapeHtml(q.options[q.correctIndex])+' — '+escapeHtml(q.explanation)+'</details>').join('')}
              <p>Open this page with JavaScript for an interactive preview, or browse the <a href="${parent}">${escapeHtml(subjectName)} chapter list</a>.</p>
              ${next ? `<p><a href="${parent}/${publicChapterSlug(next)}">Next chapter: ${escapeHtml(next)}</a></p>` : ''}`,
          }),
        });
      }
    }
  }

  const emptySubjects = [
    ['urdu', 'Urdu'],
    ['islamiat', 'Islamiat'],
    ['pakistan-studies', 'Pakistan Studies'],
  ];

  // Empty subjects -> noindex, follow (prevents Soft 404 indexing while staying accessible)
  for (const [slug, name] of emptySubjects) {
    pages.push({
      path: `/material/subject/${slug}`,
      canonicalPath: `/material/subject/${slug}`,
      title: `${name} Study Material — Boardly`,
      description: `${name} study material directory on Boardly.`,
      noindex: true,
      bodyHtml: renderSharedShell({
        heading: `${name} Study Material`,
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Study Material', href: '/material' },
          { label: name },
        ],
        bodyHtml: `<p>No ${escapeHtml(name)} study materials have been uploaded yet. Explore all available study resources in our <a href="/material">Study Material Library</a> or practice <a href="/mcqs">Subject MCQs</a>.</p>`,
      }),
    });

    pages.push({
      path: `/commons/subject/${slug}`,
      canonicalPath: `/commons/subject/${slug}`,
      title: `${name} — Boardly Commons`,
      description: `${name} student discussions on Boardly Commons.`,
      noindex: true,
      bodyHtml: renderSharedShell({
        heading: `${name} — Boardly Commons`,
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Commons', href: '/commons' },
          { label: name },
        ],
        bodyHtml: `<p>No ${escapeHtml(name)} posts have been shared yet. Browse all active subject discussions in <a href="/commons">Boardly Commons</a>.</p>`,
      }),
    });
  }

  // Redundant /material/:subject aliases -> canonical to /material/subject/:subject + noindex, follow
  const allSubjectSlugs = [
    ...Object.keys(syllabus),
    'urdu',
    'islamiat',
    'pakistan-studies',
  ];
  for (const slug of allSubjectSlugs) {
    pages.push({
      path: `/material/${slug}`,
      canonicalPath: `/material/subject/${slug}`,
      title: `${slug} Study Material — Boardly`,
      description: `Browse ${slug} study material on Boardly.`,
      noindex: true,
      bodyHtml: renderSharedShell({
        heading: 'Study Material Subject Library',
        bodyHtml: `<p>View the canonical subject library at <a href="/material/subject/${escapeHtml(slug)}">/material/subject/${escapeHtml(slug)}</a> or browse all resources in the <a href="/material">Study Material Library</a>.</p>`,
      }),
    });
  }

  // Duplicate Commons feed views -> canonical /commons + noindex, follow
  for (const tab of ['trending', 'following']) {
    pages.push({
      path: `/commons/${tab}`,
      canonicalPath: '/commons',
      title: `Boardly Commons (${tab}) — Student Notes & Discussions`,
      description: 'Browse Boardly Commons student study notes and discussions.',
      noindex: true,
      bodyHtml: renderSharedShell({
        heading: 'Boardly Commons',
        bodyHtml: `<p>Browse the main student feed on <a href="/commons">Boardly Commons</a>.</p>`,
      }),
    });
  }

  // Thin/dynamic utility pages -> noindex, follow
  const thinUtilityRoutes = [
    {
      path: '/arena',
      title: 'Boardly Arena — Live Student Challenges',
      description: 'Timed live student challenges and practice competitions on Boardly.',
      heading: 'Boardly Arena',
      text: 'Join live timed battles in Boardly Arena. For full-length practice, browse examiner-led mock exams or practice Subject MCQs anytime.',
    },
    {
      path: '/grand-line/leaderboard',
      title: 'Boardly Arena Mock Exam Leaderboard',
      description: 'Live Boardly Arena mock exam standings on Boardly.',
      heading: 'Boardly Arena Mock Exam Leaderboard',
      text: 'Live standings for published Boardly Arena mock exams load dynamically for participants.',
    },
    {
      path: '/examiners/leaderboard',
      title: 'Boardly Examiners Leaderboard — Boardly',
      description: 'Live rankings of active Boardly Examiners.',
      heading: 'Boardly Examiners Leaderboard',
      text: 'Live Boardly Examiners standings load dynamically in the app.',
    },
    {
      path: '/examiner/apply',
      title: 'Apply to Become a Boardly Examiner — Boardly',
      description: 'Submit an application to join the Boardly Examiners program.',
      heading: 'Apply to Become a Boardly Examiner',
      text: 'Verified educators and top-performing students can sign in to apply for the Boardly Examiners program.',
    },
    {
      path: '/search',
      title: 'Search Boardly — Notes, Posts & MCQs',
      description: 'Search public notes, subjects, and discussions across Boardly.',
      heading: 'Search Boardly',
      text: 'Use the search bar to find notes, formula sheets, and subject discussions across Boardly.',
    },
  ];

  for (const util of thinUtilityRoutes) {
    pages.push({
      path: util.path,
      canonicalPath: util.path,
      title: util.title,
      description: util.description,
      noindex: true,
      bodyHtml: renderSharedShell({
        heading: util.heading,
        bodyHtml: `<p>${escapeHtml(util.text)}</p><p><a href="/mcqs">Subject MCQs</a> &middot; <a href="/material">Study Material</a> &middot; <a href="/commons">Boardly Commons</a></p>`,
      }),
    });
  }

  return pages;
}

function renderUrlsetXml(entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(
    (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>
`;
}

function renderSitemapIndexXml(sitemaps) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemaps
  .map(
    (s) => `  <sitemap>
    <loc>${escapeXml(s.loc)}</loc>
    <lastmod>${escapeXml(s.lastmod)}</lastmod>
  </sitemap>`
  )
  .join('\n')}
</sitemapindex>
`;
}

function main() {
  const builtIndexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(builtIndexPath)) {
    throw new Error(`Expected Vite build output at ${builtIndexPath}`);
  }

  const templateHtml = fs.readFileSync(builtIndexPath, 'utf8');
  const buildIso = new Date().toISOString();
  const syllabus = parseSyllabusChapters();
  const pricing = parsePricingFromPlanTierTs();
  const { posts, comments } = loadPublicPosts();

  // 1. Dynamic SPA routes now serve /index.html directly (avoiding Cloudflare Pages Pretty URL /_spa redirects).
  // Remove any leftover dist/_spa.html from previous builds if present.
  const legacySpaPath = path.join(DIST_DIR, '_spa.html');
  if (fs.existsSync(legacySpaPath)) {
    fs.unlinkSync(legacySpaPath);
  }

  // 2. Do NOT emit dist/404.html: on Cloudflare Pages, a 404.html file disables SPA fallback mode
  // and paints static "404 — Page Not Found" HTML before React boots on client-side routes.
  const legacyNotFoundPath = path.join(DIST_DIR, '404.html');
  if (fs.existsSync(legacyNotFoundPath)) {
    fs.unlinkSync(legacyNotFoundPath);
  }

  // 3. Build static & hub pages
  const staticPages = [...publicGuides(), ...buildStaticPages(syllabus, posts, pricing)];
  const staticSitemapEntries = [];
  let prerenderCount = 0;

  for (const page of staticPages) {
    const html = buildPageHtml(templateHtml, {
      title: page.title,
      description: page.description,
      ogType: page.ogType,
      canonicalPath: page.path,
      noindex: Boolean(page.noindex),
      jsonLd: page.jsonLd || null,
      bodyHtml: page.bodyHtml,
    });
    writeHtmlForRoute(page.path, html);
    prerenderCount++;

    if (!page.noindex) {
      staticSitemapEntries.push({
        loc: normalizeCanonicalUrl(page.path),
        lastmod: buildIso,
        changefreq: page.changefreq || 'weekly',
        priority: page.priority || '0.8',
      });
    }
  }

  // 4. Build explicit noindex pages (empty subjects, thin utility routes, redundant aliases)
  const noindexPages = buildDirectoryPages(syllabus);
  for (const page of noindexPages) {
    if (page.indexable) staticSitemapEntries.push({ loc: normalizeCanonicalUrl(page.path), lastmod: buildIso, changefreq: 'weekly', priority: '0.7' });
    const html = buildPageHtml(templateHtml, {
      title: page.title,
      description: page.description,
      canonicalPath: page.canonicalPath || page.path,
      noindex: !page.indexable,
      bodyHtml: page.bodyHtml,
    });
    writeHtmlForRoute(page.path, html);
    prerenderCount++;
  }

  // 5. Prerender public Commons posts (and duplicate /material/<slug> canonicalized to /commons/post/<slug> + noindex)
  const postSitemapEntries = [];
  let indexablePostCount = 0;
  let thinPostCount = 0;

  for (const post of posts) {
    const slug = buildEntitySlug(post.id, post.title);
    const postPath = `/commons/post/${slug}`;
    const postComments = comments.filter((c) => c.post_id === post.id);
    const commentText = postComments.map((c) => String(c.text || c.content || '')).join(' ');
    const plainDesc = stripMarkdown(post.description || '');
    const uniqueWords = countWords(`${post.title || ''} ${plainDesc} ${commentText}`);
    const isThin = uniqueWords < MIN_INDEXABLE_POST_WORDS;

    const lastmodMs = Number(post.updated_at || post.created_at || Date.now());
    const lastmodIso = new Date(lastmodMs > 0 ? lastmodMs : Date.now()).toISOString();
    const subjLabel = post.subject || 'General';
    const shortTitle = trimWordsClean(post.title || 'Study Resource', 65);
    const metaDesc = formatOgDescription(
      plainDesc,
      `Read "${shortTitle}" — ${subjLabel} study notes and student discussion on Boardly Commons.`,
      155
    );
    const postOgImage = extractPostOgImage(post);

    const postBodyHtml = renderSharedShell({
      heading: post.title,
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: 'Boardly Commons', href: '/commons' },
        { label: post.title },
      ],
      bodyHtml: `
        <p style="font-size:13px;opacity:0.8;">Subject: ${escapeHtml(subjLabel)} &middot; Target: ${escapeHtml(post.target || 'HSSC / Entrance Exam')} &middot; Type: ${escapeHtml(post.type || 'notes')}</p>
        <article>
          ${plainDesc
            .split(/\n+/)
            .filter(Boolean)
            .map((para) => `<p>${escapeHtml(para)}</p>`)
            .join('')}
        </article>
        ${
          postComments.length > 0
            ? `<section style="margin-top:24px;"><h2>Community Comments (${postComments.length})</h2>${postComments
                .map((c) => `<p>${escapeHtml(stripMarkdown(c.text || c.content || ''))}</p>`)
                .join('')}</section>`
            : ''
        }
        <p style="margin-top:24px;"><a href="/commons">Back to Boardly Commons</a> &middot; <a href="/material">Study Material Library</a> &middot; <a href="/mcqs">Practice Subject MCQs</a></p>
      `,
    });

    const postHtml = buildPageHtml(templateHtml, {
      title: formatOgTitle(post.title, 60),
      description: metaDesc,
      canonicalPath: postPath,
      noindex: isThin,
      ogType: 'article',
      ogImage: postOgImage,
      bodyHtml: postBodyHtml,
    });
    writeHtmlForRoute(postPath, postHtml);
    prerenderCount++;

    // Also prerender duplicate /material/<slug> with canonical -> /commons/post/<slug> and noindex, follow
    const materialDupHtml = buildPageHtml(templateHtml, {
      title: formatOgTitle(post.title, 60),
      description: metaDesc,
      canonicalPath: postPath,
      noindex: true,
      ogType: 'article',
      ogImage: postOgImage,
      bodyHtml: postBodyHtml,
    });
    writeHtmlForRoute(`/material/${slug}`, materialDupHtml);
    prerenderCount++;

    if (!isThin) {
      indexablePostCount++;
      postSitemapEntries.push({
        loc: normalizeCanonicalUrl(postPath),
        lastmod: lastmodIso,
        changefreq: 'weekly',
        priority: '0.7',
      });
    } else {
      thinPostCount++;
    }
  }

  // 6. Write clean, validated XML sitemaps to BOTH dist/ and public/
  const allCombinedEntries = [...staticSitemapEntries, ...postSitemapEntries];
  const latestPostLastmod = postSitemapEntries[0]?.lastmod || buildIso;

  const sitemapStaticXml = renderUrlsetXml(staticSitemapEntries);
  const sitemapPostsXml = renderUrlsetXml(postSitemapEntries);
  const sitemapCombinedXml = renderUrlsetXml(allCombinedEntries);
  const sitemapIndexXml = renderSitemapIndexXml([
    { loc: `${SITE_ORIGIN}/sitemap-static.xml`, lastmod: buildIso },
    { loc: `${SITE_ORIGIN}/sitemap-posts.xml`, lastmod: latestPostLastmod },
  ]);

  const fmtPkr = (n) => Number(n || 0).toLocaleString('en-US');
  const llmsTxt = [
    '# Boardly',
    '',
    '> Pakistan exam preparation platform (HSSC Class 11 & 12, PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, GIKI) built by SHS Virtual Academy & Boardly Technologies.',
    '',
    `- Website: ${SITE_ORIGIN}`,
    '- Support: support@boardly.cfd · WhatsApp: +92 305 8969050',
    '- Daily Quotas Reset: 12:00 AM Pakistan Standard Time (Asia/Karachi, UTC+5)',
    '- Local Payments: JazzCash, Opay, SadaPay, NayaPay, Pakistani Bank Transfer (PKR 1 = 10 Kobans)',
    '',
    '## Plans & Pricing (Ascending Order: Free, Plus, Pro, Max)',
    '',
    `- **Free (PKR 0)**: ${pricing.free.aiCreditsPerMonth} AI credits/month, ${pricing.free.testsPerDay} tests/day, core chapters, ${pricing.free.historyLabel} history, online formula sheets.`,
    `- **Plus (PKR ${fmtPkr(pricing.pro.monthlyPkr)}/month or PKR ${fmtPkr(pricing.pro.annualPkr)}/year — Save about 2 months)**: ${pricing.pro.aiCreditsPerMonth} AI credits/month, ${pricing.pro.testsPerDay} tests/day, all chapters unlocked, ${pricing.pro.pdfDownloadsPerHour} PDF downloads/hour, ${pricing.pro.historyLabel} history, ad-free.`,
    `- **Pro (PKR ${fmtPkr(pricing.plus.monthlyPkr)}/month or PKR ${fmtPkr(pricing.plus.annualPkr)}/year — Save about 2 months)**: Everything in Plus, plus ${fmtPkr(pricing.plus.aiCreditsPerMonth)} AI credits/month, ${pricing.plus.testsPerDay} tests/day, ${pricing.plus.pdfDownloadsPerHour} PDF downloads/hour, ${pricing.plus.historyLabel} history, mistake review & downloadable formula sheets.`,
    `- **Max (PKR ${fmtPkr(pricing.max.monthlyPkr)}/month or PKR ${fmtPkr(pricing.max.annualPkr)}/year — Save about 2 months)**: Everything in Pro, plus monthly AI credits as shown on the live pricing page, ${pricing.max.testsPerDay} tests/day, ${pricing.max.pdfDownloadsPerHour} PDF downloads/hour, ${pricing.max.historyLabel} history, dynamic post-test study plan & fastest priority support.`,
    '',
    '## Public Pages',
    '',
    `- [Home](${SITE_ORIGIN}/)`,
    `- [Pricing & Plans](${SITE_ORIGIN}/pricing)`,
    `- [Subject MCQs](${SITE_ORIGIN}/mcqs)`,
    `- [Formula Vault](${SITE_ORIGIN}/formulas)`,
    `- [Study Material Library](${SITE_ORIGIN}/material)`,
    `- [Boardly Commons](${SITE_ORIGIN}/commons)`,
    `- [Boardly Arena](${SITE_ORIGIN}/grand-line)`,
    `- [FAQ](${SITE_ORIGIN}/faq)`,
    '',
  ].join('\n');

  for (const targetDir of [DIST_DIR, PUBLIC_DIR]) {
    fs.writeFileSync(path.join(targetDir, 'sitemap-static.xml'), sitemapStaticXml, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'sitemap-posts.xml'), sitemapPostsXml, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'sitemap.xml'), sitemapCombinedXml, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'sitemap-index.xml'), sitemapIndexXml, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'llms.txt'), llmsTxt, 'utf8');
  }

  console.log(
    `[prerender] Done: ${prerenderCount} HTML routes prerendered (SPA fallback via /index.html). ` +
      `Sitemaps written (${staticSitemapEntries.length} static + ${indexablePostCount} substantial posts = ${allCombinedEntries.length} indexable URLs; ${thinPostCount} thin posts marked noindex & excluded).`
  );
}

main();
