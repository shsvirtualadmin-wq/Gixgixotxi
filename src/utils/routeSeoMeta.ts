import { stripMarkdown } from './stripMarkdown';

export interface ResolvedRouteMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'article' | 'profile';
  ogImage: string;
  noindex?: boolean;
}

const BASE_URL = 'https://boardly.cfd';
export const DEFAULT_OG_IMAGE = `${BASE_URL}/og/boardly-default.jpg`;

export function isPublicHttpsImageUrl(rawUrl: unknown): boolean {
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

export function resolvePublicPostImageUrl(
  files?: Array<{ url?: string; type?: string; name?: string }> | null
): string {
  if (Array.isArray(files)) {
    for (const f of files) {
      if (!f?.url) continue;
      const mime = String(f.type || '').toLowerCase();
      const nameOrUrl = String(f.name || f.url || '');
      const isRasterImage =
        (mime.startsWith('image/') && !mime.includes('svg')) ||
        /\.(png|jpe?g|webp|gif)(\?|$)/i.test(nameOrUrl);
      if (isRasterImage && isPublicHttpsImageUrl(f.url)) {
        return String(f.url).trim();
      }
    }
  }
  return DEFAULT_OG_IMAGE;
}

function trimWordsClean(text: string, maxLen: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.5) ? sliced.slice(0, lastSpace) : sliced;
  return base.replace(/[\s\-–—|:;,/]+$/, '').trim();
}

export function formatSeoTitle(rawTitle: string, maxLen = 60): string {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Boardly — Smart Exam Prep & Student Community';
  const hasBrand = /\bboardly\b/i.test(clean);
  const candidate = hasBrand ? clean : `${clean} | Boardly`;
  if (candidate.length <= maxLen) return candidate;

  if (hasBrand) {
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

function ensureSentencePunctuation(text: string): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (/[.!?]$/.test(clean)) return clean;
  return `${clean.replace(/[,;:\-–—]+$/, '').trim()}.`;
}

export function formatSeoDescription(
  rawText: string,
  fallback = 'Practice MDCAT, NUST NET, UET ECAT, FAST, GIKI, and FSc MCQs with free study notes on Boardly.',
  maxLen = 155
): string {
  const cleanFallback = ensureSentencePunctuation(fallback);
  const clean = stripMarkdown(String(rawText || '')).replace(/\s+/g, ' ').trim();
  if (!clean) {
    return cleanFallback.length <= maxLen
      ? cleanFallback
      : ensureSentencePunctuation(trimWordsClean(cleanFallback, maxLen - 1));
  }

  if (clean.length <= maxLen) {
    const punctuated = ensureSentencePunctuation(clean);
    return punctuated.length <= maxLen ? punctuated : clean;
  }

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

function formatSlugLabel(slug: string): string {
  return decodeURIComponent(slug || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export const UNIVERSITY_META: Record<
  string,
  { name: string; fullName: string; description: string }
> = {
  mdcat: {
    name: 'MDCAT',
    fullName: 'PMDC National MDCAT Medical Entrance Test',
    description:
      'Practice 10,000+ chapter-wise PMDC MDCAT Biology, Chemistry, Physics, English & Logical Reasoning MCQs with instant explanations on Boardly.',
  },
  nust: {
    name: 'NUST NET',
    fullName: 'NUST Entrance Test (NET) Engineering & CS',
    description:
      'Master NUST NET Mathematics, Physics, Chemistry, Computer Science & English MCQs with timed topic drills and explanations on Boardly.',
  },
  fast: {
    name: 'FAST NU',
    fullName: 'FAST-NUCES Admission Test (CS & Engineering)',
    description:
      'Prepare for FAST-NUCES admission tests with Advanced Math, Basic Math, Analytical Reasoning, IQ & English MCQs on Boardly.',
  },
  ecat: {
    name: 'UET ECAT',
    fullName: 'UET Combined Engineering Entrance Test (ECAT)',
    description:
      'Practice UET ECAT Physics, Mathematics, Chemistry & Computer Science chapter-wise MCQs with step-by-step solutions on Boardly.',
  },
  giki: {
    name: 'GIKI',
    fullName: 'GIKI Undergraduate Admission Test',
    description:
      'Crack the GIKI entrance exam with high-difficulty Physics, Mathematics & English MCQs and timed mock drills on Boardly.',
  },
  pieas: {
    name: 'PIEAS',
    fullName: 'PIEAS Undergraduate Admission Test',
    description:
      'Practice PIEAS admission test MCQs across Physics, Mathematics, Chemistry & English with full conceptual explanations on Boardly.',
  },
  nums: {
    name: 'NUMS',
    fullName: 'NUMS Entry Test for Armed Forces Medical Colleges',
    description:
      'Prepare for NUMS MDCAT with chapter-wise Biology, Chemistry, Physics & English MCQs and verified past paper drills on Boardly.',
  },
  aku: {
    name: 'AKU',
    fullName: 'Aga Khan University (AKU) MBBS Entrance Test',
    description:
      'Practice AKU medical entrance test Biology, Chemistry, Physics, Science Reasoning & Math MCQs on Boardly.',
  },
};

export function resolveStaticOrPatternRouteMeta(
  pathname: string,
  search = '',
  dynamicData?: {
    post?: {
      title?: string;
      description?: string;
      subject?: string;
      slug?: string;
      id?: string;
      files?: Array<{ url?: string; type?: string; name?: string }>;
    } | null;
    test?: {
      title?: string;
      description?: string;
      subject?: string;
      slug?: string;
      id?: string;
    } | null;
    profile?: {
      displayName?: string;
      bio?: string;
      username?: string;
    } | null;
  }
): ResolvedRouteMeta {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const canonicalUrl = `${BASE_URL}${cleanPath}`;

  // 1. Dynamic Commons Post Permalink: /commons/post/:idSlug
  if (cleanPath.startsWith('/commons/post/')) {
    const slugParam = decodeURIComponent(cleanPath.slice('/commons/post/'.length));
    const post = dynamicData?.post;
    if (post && post.title) {
      const title = formatSeoTitle(post.title, 60);
      const shortTitle = trimWordsClean(post.title, 65);
      const subjLabel = post.subject || 'Boardly Commons';
      const desc = formatSeoDescription(
        String(post.description || ''),
        `Read "${shortTitle}" — ${subjLabel} study notes and student discussion on Boardly Commons.`,
        155
      );
      const ogImage = resolvePublicPostImageUrl(post.files);
      const canonicalSlug = post.slug || post.id || slugParam;
      return {
        title,
        description: desc,
        canonicalUrl: `${BASE_URL}/commons/post/${canonicalSlug}`,
        ogType: 'article',
        ogImage,
      };
    }
    const readable = formatSlugLabel(slugParam.replace(/^(?:commons_anon_topic_\d+|post_[a-zA-Z0-9_]+)-?/, '')) || 'Student Post';
    return {
      title: formatSeoTitle(readable, 60),
      description: 'Read this student post, view comments, and explore shared study resources on Boardly Commons.',
      canonicalUrl,
      ogType: 'article',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 2. Dynamic Study Material Detail: /material/:idSlug or /study-material/:idSlug
  if (
    (cleanPath.startsWith('/material/') && !cleanPath.startsWith('/material/subject/')) ||
    (cleanPath.startsWith('/study-material/') && !cleanPath.startsWith('/study-material/subject/'))
  ) {
    const slugParam = decodeURIComponent(
      cleanPath.replace(/^\/(study-)?material\//, '')
    );
    const post = dynamicData?.post;
    if (post && post.title) {
      const title = formatSeoTitle(post.title, 60);
      const shortTitle = trimWordsClean(post.title, 65);
      const desc = formatSeoDescription(
        String(post.description || ''),
        `Read and download "${shortTitle}" (${post.subject || 'Study Notes'}) for FSc and entry test prep on Boardly.`,
        155
      );
      return {
        title,
        description: desc,
        canonicalUrl,
        ogType: 'article',
        ogImage: resolvePublicPostImageUrl(post.files),
      };
    }
    const readable = formatSlugLabel(slugParam.replace(/^post_[a-zA-Z0-9_]+-?/, '')) || 'Study Material';
    return {
      title: formatSeoTitle(`${readable} — Study Notes`, 60),
      description: formatSeoDescription(
        `Download verified ${readable} PDF notes, formula sheets, and past papers on Boardly.`,
        'Download verified PDF notes, formula sheets, and past papers on Boardly.',
        155
      ),
      canonicalUrl,
      ogType: 'article',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 3. Study Material Subject Filter: /material/subject/:subject or /study-material/subject/:subject
  if (
    cleanPath.startsWith('/material/subject/') ||
    cleanPath.startsWith('/study-material/subject/')
  ) {
    const subj = formatSlugLabel(cleanPath.split('/').pop() || 'Science');
    return {
      title: `${subj} Notes, Formula Sheets & Past Papers — Boardly Study Material`,
      description: `Browse and download free ${subj} notes, solved past papers, and formula sheets for Class 11, Class 12, MDCAT & ECAT on Boardly.`,
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 4. Study Material Hub: /material or /study-material
  if (cleanPath === '/material' || cleanPath === '/study-material') {
    return {
      title: 'Free Study Material, Notes & Past Papers | Boardly',
      description:
        'Download free FSc board and university entry test notes, formula sheets, and solved past papers shared by Pakistani students on Boardly.',
      canonicalUrl: `${BASE_URL}/material`,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 5. MCQs Routes: /mcqs, /mcqs/:p1, /mcqs/:p1/:p2, /mcqs/:p1/:p2/:p3
  if (cleanPath === '/mcqs') {
    return {
      title: 'Subject-Wise MCQs Bank — MDCAT, NET & FSc | Boardly',
      description:
        'Practice chapter-wise Class 11 and 12 board exam and MDCAT, NUST NET, UET ECAT, FAST, and GIKI entrance test MCQs on Boardly.',
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  if (cleanPath.startsWith('/mcqs/')) {
    const parts = cleanPath.slice('/mcqs/'.length).split('/').filter(Boolean);
    const firstKey = parts[0]?.toLowerCase() || '';
    const uniMeta = UNIVERSITY_META[firstKey];

    if (parts.length === 1) {
      if (uniMeta) {
        return {
          title: formatSeoTitle(`${uniMeta.name} MCQs & Practice Test Bank`, 60),
          description: formatSeoDescription(uniMeta.description, undefined, 155),
          canonicalUrl,
          ogType: 'website',
          ogImage: DEFAULT_OG_IMAGE,
        };
      }
      const subjectLabel = formatSlugLabel(parts[0]);
      return {
        title: formatSeoTitle(`${subjectLabel} MCQs — Class 11 & 12 Chapters`, 60),
        description: formatSeoDescription(
          `Practice free chapter-wise ${subjectLabel} MCQs with instant answers and explanations for Board exams, MDCAT, NUST NET, and ECAT on Boardly.`,
          undefined,
          155
        ),
        canonicalUrl,
        ogType: 'website',
        ogImage: DEFAULT_OG_IMAGE,
      };
    }

    if (parts.length === 2) {
      if (uniMeta) {
        const subjectLabel = formatSlugLabel(parts[1]);
        return {
          title: formatSeoTitle(`${uniMeta.name} ${subjectLabel} MCQs`, 60),
          description: formatSeoDescription(
            `Practice ${uniMeta.name} ${subjectLabel} chapter-wise MCQs with detailed explanations and timed drills on Boardly.`,
            undefined,
            155
          ),
          canonicalUrl,
          ogType: 'website',
          ogImage: DEFAULT_OG_IMAGE,
        };
      }
      const subjectLabel = formatSlugLabel(parts[0]);
      const chapterLabel = formatSlugLabel(parts[1]);
      return {
        title: formatSeoTitle(`${chapterLabel} MCQs (${subjectLabel})`, 60),
        description: formatSeoDescription(
          `Practice ${chapterLabel} MCQs in ${subjectLabel} with instant answers and explanations for FSc, MDCAT, NET, and ECAT on Boardly.`,
          undefined,
          155
        ),
        canonicalUrl,
        ogType: 'website',
        ogImage: DEFAULT_OG_IMAGE,
      };
    }

    if (parts.length >= 3) {
      const uniLabel = uniMeta ? uniMeta.name : formatSlugLabel(parts[0]);
      const subjectLabel = formatSlugLabel(parts[1]);
      const chapterLabel = formatSlugLabel(parts[2]);
      return {
        title: formatSeoTitle(`${uniLabel} ${chapterLabel} MCQs`, 60),
        description: formatSeoDescription(
          `Solve ${uniLabel} ${subjectLabel} MCQs on ${chapterLabel} with instant grading and clear conceptual explanations on Boardly.`,
          undefined,
          155
        ),
        canonicalUrl,
        ogType: 'website',
        ogImage: DEFAULT_OG_IMAGE,
      };
    }
  }

  // 6. Subjects Hub & Subject Detail: /subjects, /subjects/:subjectId, /subjects/:subjectId/:chapter
  if (cleanPath === '/subjects') {
    return {
      title: 'All Subjects — Physics, Chemistry, Biology, Math, English & CS | Boardly',
      description:
        'Explore all FSc Class 11 & 12 and university entrance test subjects on Boardly. Access chapter-wise MCQs, notes, and practice drills.',
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }
  if (cleanPath.startsWith('/subjects/')) {
    const parts = cleanPath.slice('/subjects/'.length).split('/').filter(Boolean);
    const subjLabel = formatSlugLabel(parts[0] || 'Subject');
    if (parts.length >= 2) {
      const chapLabel = formatSlugLabel(parts[1]);
      return {
        title: `${chapLabel} — ${subjLabel} MCQs & Study Guide | Boardly`,
        description: `Study ${chapLabel} in ${subjLabel} with interactive MCQs, explanations, and revision notes on Boardly.`,
        canonicalUrl,
        ogType: 'website',
        ogImage: DEFAULT_OG_IMAGE,
      };
    }
    return {
      title: `${subjLabel} — Chapters, MCQs & Study Material | Boardly`,
      description: `Master ${subjLabel} with chapter-wise MCQs, solved past papers, and revision notes for Class 11, 12, MDCAT & ECAT on Boardly.`,
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 7. Commons Feed & Sub-routes: /commons, /commons/trending, /commons/following, /commons/subject/:subject
  if (cleanPath === '/commons' || cleanPath === '/commons/trending' || cleanPath === '/commons/following') {
    const isTrending = cleanPath === '/commons/trending' || search.includes('tab=trending');
    const isFollowing = cleanPath === '/commons/following' || search.includes('tab=following');
    const prefix = isTrending ? 'Trending in ' : isFollowing ? 'Following Feed — ' : '';
    return {
      title: `${prefix}Boardly Commons — Student Study Community, Notes & Doubts`,
      description:
        'Join Pakistani Class 11, Class 12, MDCAT, NET & ECAT students on Boardly Commons. Share notes, ask doubts, and discuss entrance test questions.',
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }
  if (cleanPath.startsWith('/commons/subject/')) {
    const subj = formatSlugLabel(cleanPath.slice('/commons/subject/'.length));
    return {
      title: `${subj} Community Posts, Notes & Doubts — Boardly Commons`,
      description: `Browse student-shared ${subj} notes, past papers, formula sheets, and Q&A discussions on Boardly Commons.`,
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 8. Public User Profiles: /u/:username and /profile/:userId
  if (cleanPath.startsWith('/u/') || (cleanPath.startsWith('/profile/') && cleanPath !== '/profile/edit')) {
    const rawUser = decodeURIComponent(cleanPath.split('/').pop() || 'Student');
    const displayName = dynamicData?.profile?.displayName || formatSlugLabel(rawUser);
    return {
      title: `${displayName} — Student Profile on Boardly`,
      description:
        dynamicData?.profile?.bio ||
        `View ${displayName}'s public study notes, shared resources, and community contributions on Boardly.`,
      canonicalUrl,
      ogType: 'profile',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 9. Leaderboards & Grand Line: /leaderboard, /grand-line, /grand-line/leaderboard, /grand-line/test/:id
  if (cleanPath === '/leaderboard' || cleanPath === '/grand-line/leaderboard') {
    return {
      title: 'Grand Line Leaderboard — Top Student Rankings | Boardly',
      description:
        'See the top-scoring students across Pakistan on the Boardly Grand Line leaderboard. Compete in verified timed drills and track your national rank.',
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }
  if (cleanPath === '/grand-line') {
    return {
      title: 'The Grand Line — National Scholarship & Merit Drills | Boardly',
      description:
        'Compete in official timed entrance exam drills on Boardly Grand Line. One verified attempt per drill, live rankings, and downloadable PDF solutions.',
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }
  if (cleanPath === '/grand-line/about') {
    return {
      title: 'About The Grand Line — Rules & Rankings | Boardly',
      description:
        'Learn how Boardly Grand Line national scholarship drills work, including verification rules, scoring, and leaderboards.',
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }
  if (cleanPath.startsWith('/grand-line/test/')) {
    const slug = decodeURIComponent(cleanPath.slice('/grand-line/test/'.length).replace(/\/run$/, ''));
    const testTitle = dynamicData?.test?.title || formatSlugLabel(slug);
    return {
      title: `${testTitle} — Grand Line Verified Drill | Boardly`,
      description:
        dynamicData?.test?.description ||
        `Take the "${testTitle}" verified drill on Boardly Grand Line and benchmark your score on the national leaderboard.`,
      canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // 10. Static Marketing & Info Pages
  const staticPages: Record<string, { title: string; description: string }> = {
    '/': {
      title: 'Boardly — Smart Exam Prep & Student Community',
      description:
        'Practice MDCAT, NUST NET, UET ECAT, FAST, GIKI, and FSc board MCQs with free study notes, formula sheets, and solved past papers on Boardly.',
    },
    '/features': {
      title: 'Platform Features — Timed Mocks & Commons | Boardly',
      description:
        'Explore Boardly features: syllabus-aligned MCQs, timed negative-marking mocks, KaTeX derivations, Formula Vault, and Boardly Commons.',
    },
    '/how-it-works': {
      title: 'How Boardly Works — Study Workflow for Exams',
      description:
        'See how Pakistani students use Boardly to pick their exam track, practice weak chapters, review explanations, and boost exam scores.',
    },
    '/pricing': {
      title: 'Pricing & Local Plans — Boardly',
      description:
        'Compare Boardly plans: Free, Pro (PKR 999/mo), Plus (PKR 1,499/mo), and Max (PKR 1,999/mo). Save 2 months yearly via JazzCash, SadaPay, NayaPay, or bank.',
    },
    '/faq': {
      title: 'Frequently Asked Questions (FAQ) — Boardly',
      description:
        'Get answers about Boardly MCQ banks, timed MDCAT, NET, and ECAT mock tests, Boardly Commons, PKT daily resets, and local payments.',
    },
    '/about': {
      title: 'About Boardly — Mission & SHS Virtual Academy',
      description:
        'Learn how Founder Muhammad Hashir and SHS Virtual Academy built Boardly to make FSc, MDCAT, NET, and ECAT exam prep accessible across Pakistan.',
    },
    '/contact': {
      title: 'Contact Us & Support — Boardly',
      description:
        'Get in touch with the Boardly team for support, feedback, campus captain inquiries, or content suggestions.',
    },
    '/privacy': {
      title: 'Privacy Policy — Boardly',
      description: 'Read how Boardly protects student data, privacy, and account security.',
    },
    '/terms': {
      title: 'Terms of Service — Boardly',
      description: 'Terms and conditions for using the Boardly educational platform.',
    },
    '/guidelines': {
      title: 'Community Guidelines — Boardly Commons',
      description:
        'Rules and community guidelines for sharing study materials, asking doubts, and helping fellow students on Boardly Commons.',
    },
    '/search': {
      title: 'Search MCQs, Study Notes, Posts & Students — Boardly',
      description:
        'Search across thousands of chapter-wise MCQs, PDF study notes, past papers, and student discussions on Boardly.',
    },
    '/arena': {
      title: 'Boardly Arena — Live Competitive MCQ Battles',
      description:
        'Challenge fellow students in real-time MCQ battles and timed subject arenas on Boardly.',
    },
    '/kobans': {
      title: 'Kobans & Student Rewards — Boardly',
      description:
        'Earn Kobans by practicing MCQs, maintaining study streaks, and contributing notes on Boardly.',
    },
    '/rewards': {
      title: 'Boardly Rewards',
      description:
        'Earn up to 7,550 Kobans every 30 days with the Boardly daily check-in, unlock MCQ practice milestones, and invite classmates for +5,000 Kobans.',
    },
    '/captains': {
      title: 'Boardly Examiners Program — Lead Your Campus | Boardly',
      description:
        'Apply to become a verified Boardly Examiner, create drills for your college, and publish Grand Line mock exams.',
    },
    '/captains/apply': {
      title: 'Apply to Become a Boardly Examiner — Boardly',
      description:
        'Submit your application to become a verified Boardly Examiner at your college or academy.',
    },
    '/captains/leaderboard': {
      title: 'Boardly Examiners Leaderboard — Boardly',
      description:
        'View the top-performing Boardly Examiners across Pakistan.',
    },
    '/login': {
      title: 'Sign In to Your Account — Boardly',
      description:
        'Sign in to Boardly to track your MCQ accuracy, save study materials, and practice with Boardly Commons.',
    },
    '/signup': {
      title: 'Create Free Student Account — Boardly',
      description:
        'Join Boardly for free to practice Class 11 & 12 board and university entrance exam MCQs, download notes, and learn with peers.',
    },
    '/forgot-password': {
      title: 'Reset Your Password — Boardly',
      description: 'Reset your Boardly student account password.',
    },
    '/practice': {
      title: 'MCQ Practice Hub — University & Chapter Drills | Boardly',
      description:
        'Start a customized MCQ practice drill by university track (MDCAT, NUST NET, FAST, UET ECAT, GIKI) or FSc subject and chapter.',
    },
    '/results': {
      title: 'My Test Results & Performance Analytics — Boardly',
      description:
        'Review your completed MCQ drills, accuracy breakdown, and downloadable PDF answer keys on Boardly.',
    },
    '/bookmarks': {
      title: 'Bookmarks — Saved Formulas & Posts | Boardly',
      description:
        'Access your bookmarked Formula Vault equations and saved Boardly Commons study posts in one place.',
    },
    '/dashboard/bookmarks': {
      title: 'Bookmarks — Saved Formulas & Posts | Boardly',
      description:
        'Access your bookmarked Formula Vault equations and saved Boardly Commons study posts in one place.',
    },
  };

  if (staticPages[cleanPath]) {
    return {
      title: formatSeoTitle(staticPages[cleanPath].title, 60),
      description: formatSeoDescription(staticPages[cleanPath].description, undefined, 155),
      canonicalUrl: cleanPath === '/' ? `${BASE_URL}/` : canonicalUrl,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE,
    };
  }

  // Fallback for any other route (e.g. /dashboard, /join/:code, etc.)
  const fallbackLabel = formatSlugLabel(cleanPath.split('/').filter(Boolean).join(' — ')) || 'Boardly';
  return {
    title: formatSeoTitle(fallbackLabel, 60),
    description:
      'Practice MDCAT, NUST NET, UET ECAT, FAST, GIKI, and FSc board MCQs with free study notes and past papers on Boardly.',
    canonicalUrl,
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
  };
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Replaces the default hardcoded home-page `<title>`, `<meta name="description">`,
 * `<link rel="canonical">`, `og:*`, and `twitter:*` tags in `index.html` with
 * the exact route-specific values so WhatsApp, Facebook, Telegram, Twitter, and
 * search crawlers always show the exact page preview and URL (never the home page).
 */
export function injectMetaIntoIndexHtml(html: string, meta: ResolvedRouteMeta): string {
  const safeTitle = escapeHtml(formatSeoTitle(meta.title, 60));
  const safeDesc = escapeHtml(formatSeoDescription(meta.description, undefined, 155));
  const safeUrl = escapeHtml(meta.canonicalUrl);
  const safeImg = escapeHtml(isPublicHttpsImageUrl(meta.ogImage) ? meta.ogImage : DEFAULT_OG_IMAGE);
  const safeType = escapeHtml(meta.ogType);

  let out = html;

  // Replace <title>...</title>
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);

  // Replace <meta name="description" ...>
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`
  );

  // Replace <link rel="canonical" ...>
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${safeUrl}" />`
  );

  // Replace OpenGraph tags
  out = out.replace(
    /<meta\s+property="og:site_name"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:site_name" content="Boardly" />`
  );
  out = out.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${safeType}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${safeUrl}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${safeImg}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image:width"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:width" content="1200" />`
  );
  out = out.replace(
    /<meta\s+property="og:image:height"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:height" content="630" />`
  );

  // Replace Twitter tags
  out = out.replace(
    /<meta\s+name="twitter:card"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:card" content="summary_large_image" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${safeImg}" />`
  );

  return out;
}
