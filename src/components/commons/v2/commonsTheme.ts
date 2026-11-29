export interface SubjectReaction {
  key: string;
  emoji: string;
  label: string;
}

export interface SubjectTheme {
  name: string;
  slug: string;
  boxClass: 'm' | 'p' | 'c' | 'b' | 'e' | 's' | 'n';
  color: string;
  glyph: string;
  shareGlyph: string;
  symbols: string[];
  fx: 'rise' | 'orb' | 'bub' | 'sway' | 'drift' | 'rain';
  idleAnim: 'spin' | 'bob' | 'sway' | 'blink' | 'pulse';
  likeLabel: string;
  flash?: boolean;
  reactions: SubjectReaction[];
}

export const SUBJECT_THEMES: Record<string, SubjectTheme> = {
  Mathematics: {
    name: 'Mathematics',
    slug: 'mathematics',
    boxClass: 'm',
    color: '#2f6bff',
    glyph: '∑',
    shareGlyph: '➗',
    symbols: ['π', '∑', '√', '∞', '÷', 'x²', '%'],
    fx: 'rise',
    idleAnim: 'spin',
    likeLabel: 'Solved',
    reactions: [
      { key: 'ok', emoji: '✅', label: 'Correct' },
      { key: 'neat', emoji: '📐', label: 'Neat' },
      { key: 'steps', emoji: '🪜', label: 'Clear steps' },
      { key: 'same', emoji: '✋', label: 'Same doubt' },
      { key: 'mind', emoji: '🤯', label: 'Mind-blown' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
    ],
  },
  Physics: {
    name: 'Physics',
    slug: 'physics',
    boxClass: 'p',
    color: '#7c3aed',
    glyph: '⚛',
    shareGlyph: '〰',
    symbols: ['⚛', '⚡', 'λ', 'Δ', '∿', '○'],
    fx: 'orb',
    idleAnim: 'spin',
    likeLabel: 'Clear',
    reactions: [
      { key: 'clear', emoji: '💡', label: 'Clear' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
      { key: 'wow', emoji: '🌌', label: 'Mind-blown' },
      { key: 'same', emoji: '✋', label: 'Same doubt' },
      { key: 'spark', emoji: '⚡', label: 'Electric' },
      { key: 'exam', emoji: '📝', label: 'In exam' },
    ],
  },
  Chemistry: {
    name: 'Chemistry',
    slug: 'chemistry',
    boxClass: 'c',
    color: '#f97316',
    glyph: '⚗',
    shareGlyph: '🫧',
    symbols: ['H⁺', 'O₂', 'CO₂', '⚗️', '🧪'],
    fx: 'bub',
    idleAnim: 'bob',
    likeLabel: 'Helpful',
    reactions: [
      { key: 'help', emoji: '🧪', label: 'Helpful' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
      { key: 'boom', emoji: '💥', label: 'Reaction!' },
      { key: 'same', emoji: '✋', label: 'Same doubt' },
      { key: 'bal', emoji: '⚖️', label: 'Balanced' },
      { key: 'fire', emoji: '🔥', label: 'Fire' },
    ],
  },
  Biology: {
    name: 'Biology',
    slug: 'biology',
    boxClass: 'b',
    color: '#16a34a',
    glyph: '🧬',
    shareGlyph: '🍃',
    symbols: ['🧬', '🌱', '🍃', '🦠', '🔬'],
    fx: 'sway',
    idleAnim: 'sway',
    likeLabel: 'Helpful',
    reactions: [
      { key: 'help', emoji: '🌱', label: 'Helpful' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
      { key: 'dna', emoji: '🧬', label: 'Great' },
      { key: 'same', emoji: '✋', label: 'Same doubt' },
      { key: 'wow', emoji: '🔬', label: 'Fascinating' },
      { key: 'love', emoji: '💚', label: 'Love it' },
    ],
  },
  English: {
    name: 'English',
    slug: 'english',
    boxClass: 'e',
    color: '#b45309',
    glyph: '✒',
    shareGlyph: '📜',
    symbols: ['A', 'a', '“', '”', '¶', '✒️', '&'],
    fx: 'drift',
    idleAnim: 'sway',
    likeLabel: 'Well written',
    reactions: [
      { key: 'help', emoji: '✒️', label: 'Well written' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
      { key: 'clap', emoji: '👏', label: 'Bravo' },
      { key: 'same', emoji: '✋', label: 'Same doubt' },
      { key: 'book', emoji: '📖', label: 'Great read' },
      { key: 'quote', emoji: '💬', label: 'Quotable' },
    ],
  },
  'Computer Science': {
    name: 'Computer Science',
    slug: 'computer',
    boxClass: 's',
    color: '#0891b2',
    glyph: '</>',
    shareGlyph: '⌨️',
    symbols: ['0', '1', '0', '1', '{ }', '&&', '=>'],
    fx: 'rain',
    idleAnim: 'blink',
    likeLabel: 'Compiles',
    reactions: [
      { key: 'help', emoji: '💡', label: 'Helpful' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
      { key: 'bug', emoji: '🐛', label: 'Found bug' },
      { key: 'same', emoji: '✋', label: 'Same doubt' },
      { key: 'run', emoji: '▶️', label: 'Runs!' },
      { key: 'fire', emoji: '🔥', label: 'Clean code' },
    ],
  },
  News: {
    name: 'News',
    slug: 'news',
    boxClass: 'n',
    color: '#d71921',
    glyph: '◉',
    shareGlyph: '📡',
    symbols: ['◉', '📰', '!', 'LIVE', '●'],
    fx: 'rise',
    idleAnim: 'pulse',
    likeLabel: 'Important',
    flash: true,
    reactions: [
      { key: 'imp', emoji: '❗', label: 'Important' },
      { key: 'ver', emoji: '✔️', label: 'Verified' },
      { key: 'thx', emoji: '🙏', label: 'Thanks' },
      { key: 'sad', emoji: '😞', label: 'Sad' },
      { key: 'wow', emoji: '😮', label: 'Wow' },
      { key: 'dbt', emoji: '🚩', label: 'Doubtful' },
    ],
  },
};

export const FILTER_SUBJECT_NAMES = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
] as const;

export const COMPOSER_SUBJECT_NAMES = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
  'News',
] as const;

export function resolveSubjectTheme(subject?: string | null): SubjectTheme {
  const raw = String(subject || '').trim().toLowerCase();
  if (!raw) return SUBJECT_THEMES.News;
  if (raw.includes('math') || raw.includes('calc') || raw.includes('algebra') || raw.includes('stat')) {
    return SUBJECT_THEMES.Mathematics;
  }
  if (raw.includes('phys')) return SUBJECT_THEMES.Physics;
  if (raw.includes('chem')) return SUBJECT_THEMES.Chemistry;
  if (raw.includes('bio') || raw.includes('zoo') || raw.includes('bot')) {
    return SUBJECT_THEMES.Biology;
  }
  if (raw.includes('eng') || raw.includes('urdu') || raw.includes('isl') || raw.includes('pak')) {
    return SUBJECT_THEMES.English;
  }
  if (raw.includes('comp') || raw.includes('cs') || raw.includes('prog') || raw.includes('code') || raw.includes('it')) {
    return SUBJECT_THEMES['Computer Science'];
  }
  if (raw.includes('news') || raw.includes('announc') || raw.includes('update')) {
    return SUBJECT_THEMES.News;
  }
  // Custom fallback accent for any other subject
  const customHue = nameHue(raw);
  return {
    ...SUBJECT_THEMES.News,
    name: String(subject || 'General'),
    slug: raw.replace(/\s+/g, '-'),
    color: `hsl(${customHue} 72% 46%)`,
    glyph: String(subject || 'G')[0].toUpperCase(),
    flash: false,
  };
}

export function subjectSlugToName(slug: string): string {
  const s = String(slug || '').toLowerCase().trim();
  if (!s || s === 'all') return 'All';
  if (s === 'mathematics' || s === 'math' || s === 'maths') return 'Mathematics';
  if (s === 'physics') return 'Physics';
  if (s === 'chemistry') return 'Chemistry';
  if (s === 'biology') return 'Biology';
  if (s === 'english') return 'English';
  if (s === 'computer' || s === 'computer-science' || s === 'cs') return 'Computer Science';
  if (s === 'news') return 'News';
  return slug;
}

export function subjectNameToSlug(name: string): string {
  if (!name || name === 'All') return 'all';
  const theme = SUBJECT_THEMES[name];
  return theme ? theme.slug : name.toLowerCase().replace(/\s+/g, '-');
}

export function nameHue(name: string): number {
  let h = 0;
  for (const ch of String(name || 'S')) {
    h = (h * 31 + ch.charCodeAt(0)) % 360;
  }
  return h;
}

export function shortUniversityLabel(label: string): string {
  return label.length > 22 ? `${label.slice(0, 21)}…` : label;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Fires a subject-themed particle burst anchored to the given DOM element.
 * Respects prefers-reduced-motion and cleans up all DOM nodes automatically.
 */
export function burstParticles(
  el: HTMLElement | null,
  theme: SubjectTheme,
  chars?: string[] | null,
  count = 10
): void {
  if (!el || typeof document === 'undefined' || prefersReducedMotion()) return;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return;

  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const mode = theme.fx;
  const pool = chars && chars.length > 0 ? chars : theme.symbols;

  for (let i = 0; i < count; i++) {
    const s = document.createElement('span');
    const a = (Math.PI * 2 * i) / count;
    let dx = (Math.random() - 0.5) * 90;
    let dy = -(70 + Math.random() * 110);
    let rot = (Math.random() - 0.5) * 60;
    let oy = 0;
    let du = 1.3;

    if (mode === 'orb') {
      const d = 55 + Math.random() * 45;
      dx = Math.cos(a) * d;
      dy = Math.sin(a) * d;
      rot = 360;
      du = 1.1;
    } else if (mode === 'rain') {
      oy = -60;
      dy = 60 + Math.random() * 80;
      dx = (Math.random() - 0.5) * 50;
      du = 1.0;
    } else if (mode === 'drift') {
      oy = -50;
      dy = 70 + Math.random() * 80;
      dx = (Math.random() - 0.5) * 90;
      rot = (Math.random() - 0.5) * 260;
      du = 1.9;
    } else if (mode === 'sway') {
      rot = (Math.random() - 0.5) * 180;
      du = 1.7;
    } else if (mode === 'bub') {
      du = 1.6;
      dy = -(90 + Math.random() * 120);
    }

    s.className = 'cm-pz';
    if (mode === 'bub' && i % 2 === 1) {
      s.classList.add('bb');
      const sz = 8 + Math.random() * 14;
      s.style.width = `${sz}px`;
      s.style.height = `${sz}px`;
    } else {
      s.textContent = pool[i % pool.length];
      s.style.fontSize = `${15 + Math.random() * 14}px`;
      if (mode === 'rain') {
        s.style.fontFamily = 'ui-monospace, monospace';
      }
    }

    s.style.setProperty('--cm-ac', theme.color);
    s.style.left = `${x}px`;
    s.style.top = `${y + oy}px`;
    s.style.setProperty('--cm-dx', `${dx}px`);
    s.style.setProperty('--cm-dy', `${dy}px`);
    s.style.setProperty('--cm-r', `${rot}deg`);
    s.style.setProperty('--cm-du', `${du}s`);
    s.style.setProperty('--cm-dl', `${i * 45}ms`);

    document.body.appendChild(s);
    window.setTimeout(() => s.remove(), du * 1000 + i * 45 + 120);
  }
}

export function triggerCardFlash(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('fl');
  void el.offsetWidth;
  el.classList.add('fl');
  window.setTimeout(() => el.classList.remove('fl'), 950);
}

export const UNIVERSITY_AND_CLASS_GROUPS: Record<string, string[]> = {
  'Classes & Boards': [
    'Class 9',
    'Class 10',
    'Class 11',
    'Class 12',
    'O-Levels',
    'A-Levels',
    'FBISE',
    'Punjab Board',
    'Sindh Board',
    'KPK Board',
  ],
  'Entry tests': [
    'MDCAT',
    'ECAT',
    'NUST NET',
    'FAST-NU Admission Test',
    'GIKI Admission Test',
    'LUMS LCAT',
    'PIEAS Admission Test',
    'COMSATS NTS Test',
    'SAT',
  ],
  Islamabad: [
    'Quaid-i-Azam University (QAU)',
    'National University of Sciences & Technology (NUST)',
    'COMSATS University Islamabad (CUI)',
    'Capital University of Science & Technology (CUST)',
    'Air University',
    'Bahria University Islamabad',
    'International Islamic University Islamabad (IIUI)',
    'National University of Modern Languages (NUML)',
    'Pakistan Institute of Engineering & Applied Sciences (PIEAS)',
    'FAST-NUCES Islamabad',
    'Riphah International University',
    'Foundation University Islamabad',
    'Institute of Space Technology (IST)',
    'National University of Technology (NUTECH)',
    'SZABIST Islamabad',
  ],
  Punjab: [
    'University of the Punjab (PU)',
    'Government College University Lahore (GCU)',
    'Lahore University of Management Sciences (LUMS)',
    'University of Engineering & Technology Lahore (UET)',
    'University of Engineering & Technology Taxila',
    'University of Health Sciences Lahore (UHS)',
    'King Edward Medical University (KEMU)',
    'Forman Christian College (FCCU)',
    'University of Management & Technology (UMT)',
    'University of Central Punjab (UCP)',
    'University of Lahore (UOL)',
    'Information Technology University (ITU)',
    'FAST-NUCES Lahore',
    'COMSATS University Lahore',
    'Bahauddin Zakariya University Multan (BZU)',
    'University of Agriculture Faisalabad (UAF)',
  ],
  Sindh: [
    'University of Karachi (KU)',
    'NED University of Engineering & Technology',
    'Dow University of Health Sciences',
    'Institute of Business Administration Karachi (IBA)',
    'Aga Khan University (AKU)',
    'Habib University',
    'Institute of Business Management (IoBM)',
    'FAST-NUCES Karachi',
    'SZABIST Karachi',
    'Bahria University Karachi',
    'Mehran University of Engineering & Technology (MUET)',
    'Sukkur IBA University',
  ],
  'Khyber Pakhtunkhwa': [
    'University of Peshawar',
    'University of Engineering & Technology Peshawar',
    'Khyber Medical University (KMU)',
    'Ghulam Ishaq Khan Institute (GIKI)',
    'Institute of Management Sciences Peshawar (IMSciences)',
    'Pak-Austria Fachhochschule (PAF-IAST)',
  ],
  'Balochistan & AJK/GB': [
    'University of Balochistan',
    'BUITEMS',
    'University of Azad Jammu & Kashmir (UAJK)',
    'Mirpur University of Science & Technology (MUST)',
    'Karakoram International University (KIU)',
  ],
};

export interface MentorSuggestionIdea {
  emoji: string;
  title: string;
  subtitle: string;
  subject: string;
  starterText: string;
  isStory?: boolean;
}

export const AI_MENTOR_IDEAS: MentorSuggestionIdea[] = [
  {
    emoji: '🧠',
    title: 'Turn a formula into a story',
    subtitle: 'Share a quick exam formula card with classmates',
    subject: 'Mathematics',
    starterText: '$x_1+x_2=-\\dfrac{b}{a}$ and $x_1x_2=\\dfrac{c}{a}$',
    isStory: true,
  },
  {
    emoji: '👶',
    title: 'Explain it like I’m 12',
    subtitle: 'Share a simple explanation of today’s topic',
    subject: 'Physics',
    starterText: 'Why does mass cancel in a pendulum? Simple answer: ',
    isStory: true,
  },
  {
    emoji: '🧪',
    title: 'Quiz your classmates',
    subtitle: 'One question, four options, answers in comments',
    subject: 'Chemistry',
    starterText: 'What is the pH of 0.01 M HCl? $\\mathrm{pH}=-\\log[\\mathrm{H^+}]$',
    isStory: true,
  },
  {
    emoji: '📝',
    title: 'Summarize your notes in 5 lines',
    subtitle: 'Short notes get saved the most',
    subject: 'English',
    starterText: 'Main idea, key points, conclusion: ',
    isStory: true,
  },
  {
    emoji: '🌱',
    title: 'Share a diagram you drew',
    subtitle: 'Photos of your notes get more help',
    subject: 'Biology',
    starterText: 'Photosynthesis in one picture: ',
    isStory: true,
  },
  {
    emoji: '💻',
    title: 'Post a 1-minute algorithm',
    subtitle: 'Explain it with its time complexity',
    subject: 'Computer Science',
    starterText: 'Binary search runs in $O(\\log_2 n)$ because ',
    isStory: true,
  },
];

export const FORMULA_SNIPPETS: Array<[string, string]> = [
  ['a/b', '\\frac{a}{b}'],
  ['√', '\\sqrt{x}'],
  ['x²', 'x^{2}'],
  ['x₁', 'x_{1}'],
  ['π', '\\pi'],
  ['θ', '\\theta'],
  ['Δ', '\\Delta'],
  ['∑', '\\sum_{i=1}^{n}'],
  ['∫', '\\int_{a}^{b}'],
  ['→', '\\to'],
  ['≤', '\\le'],
  ['°', '^{\\circ}'],
];

const SUBJECT_DETECT_RULES: Array<[string, RegExp]> = [
  ['Physics', /pendulum|force|velocity|accelerat|newton|gravity|free fall|wave|optic|lens|current|voltage|projectile|kinematic/i],
  ['Mathematics', /root|quadratic|equation|matri|determinant|algebra|triangle|integral|derivative|solve|calculus|\d\s*[+\-*/^=]/i],
  ['Chemistry', /\bph\b|acid|titration|mole|molar|bond|reaction|salt|methanol|organic|alkane/i],
  ['Biology', /cell|dna|enzyme|photosynthesis|mitosis|gene|respiration|heart|neuron/i],
  ['Computer Science', /binary|algorithm|code|python|array|loop|o\(|complexity|stack|queue/i],
  ['English', /summary|paragraph|essay|grammar|tense|letter|precis|idiom/i],
];

export function inferSubjectFromQuestion(q: string): string | null {
  const hit = SUBJECT_DETECT_RULES.find(([, re]) => re.test(q));
  return hit ? hit[0] : null;
}

export function isQuestionLike(q: string): boolean {
  return (
    /\?\s*$/.test(q) ||
    /^\s*(why|how|what|when|where|which|who|explain|solve|define|prove|derive|find|calculate|difference|meaning|can|does|do|is|are|kya|kaise|kyun)\b/i.test(
      q
    ) ||
    q.trim().split(/\s+/).length >= 7
  );
}

const REACTION_STORAGE_KEY = 'boardly_commons_rx_v1';

export function getSavedPostReactionIndex(postId: string): number {
  if (typeof window === 'undefined' || !postId) return -1;
  try {
    const raw = window.localStorage.getItem(REACTION_STORAGE_KEY);
    if (!raw) return -1;
    const map = JSON.parse(raw) as Record<string, number>;
    const idx = map[postId];
    return typeof idx === 'number' && idx >= 0 && idx < 6 ? idx : -1;
  } catch {
    return -1;
  }
}

export function setSavedPostReactionIndex(postId: string, idx: number): void {
  if (typeof window === 'undefined' || !postId) return;
  try {
    const raw = window.localStorage.getItem(REACTION_STORAGE_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    if (idx < 0) {
      delete map[postId];
    } else {
      map[postId] = idx;
    }
    window.localStorage.setItem(REACTION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes > 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
