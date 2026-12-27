import { UET_ECAT_SCORING } from './ecatScoring.ts';
export interface SectionCriteria {
  subject: string;
  name: string;
  count: number;
  correctMarks: number;
  negativePenalty: number;
  hasPenalty: boolean;
  badgeLabel: string;
  isMcq?: boolean;
}

export interface UniversityCriteria {
  id: string;
  name: string;
  shortName: string;
  fullName: string;
  badge: string;
  totalQuestions: number;
  totalMarks: number;
  durationMinutes: number;
  negativeMarking: string;
  hasNegativeMarking: boolean;
  sections: SectionCriteria[];
  // Legacy alias for compatibility with code expecting subjectsSplit
  subjectsSplit: Array<{ subject: string; count: number; name: string }>;
  description: string;
  isVerified?: boolean;
  sourceNote?: string;
  version?: number;
  difficultyMix?: {
    easy: number;
    medium: number;
    hard: number;
  };
}

export type TestBlueprint = UniversityCriteria;
export type BlueprintSection = SectionCriteria;

export const TARGET_UNIVERSITY_CRITERIA: UniversityCriteria[] = [
  {
    id: 'FAST-NUCES',
    name: 'FAST-NUCES',
    shortName: 'FAST',
    fullName: 'National University of Computer and Emerging Sciences',
    badge: 'CS & Engineering',
    totalQuestions: 120,
    totalMarks: 120,
    durationMinutes: 120,
    negativeMarking: '−0.25 penalty per wrong answer',
    hasNegativeMarking: true,
    isVerified: false,
    sourceNote: 'FAST-NUCES Official Admission Test Pattern (Draft pattern pending superadmin verification)',
    version: 1,
    difficultyMix: { easy: 20, medium: 60, hard: 20 },
    sections: [
      {
        subject: 'mathematics',
        name: 'Advanced Mathematics',
        count: 50,
        correctMarks: 1.0,
        negativePenalty: -0.25,
        hasPenalty: true,
        badgeLabel: '+1 / -0.25 NEGATIVE MARKING',
      },
      {
        subject: 'mathematics',
        name: 'Basic Mathematics',
        count: 20,
        correctMarks: 1.0,
        negativePenalty: -0.25,
        hasPenalty: true,
        badgeLabel: '+1 / -0.25 NEGATIVE MARKING',
      },
      {
        subject: 'physics',
        name: 'Physics',
        count: 30,
        correctMarks: 1.0,
        negativePenalty: -0.25,
        hasPenalty: true,
        badgeLabel: '+1 / -0.25 NEGATIVE MARKING',
      },
      {
        subject: 'english',
        name: 'English Language',
        count: 20,
        correctMarks: 1.0,
        negativePenalty: -0.25,
        hasPenalty: true,
        badgeLabel: '+1 / -0.25 NEGATIVE MARKING',
      },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '120 questions, 120 marks in 120 minutes with −0.25 negative marking. Heavy emphasis on calculus, vectors, and Newtonian mechanics.',
  },
  {
    id: 'GIKI',
    name: 'GIKI',
    shortName: 'GIKI',
    fullName: 'Ghulam Ishaq Khan Institute of Engineering Sciences and Technology',
    badge: 'Engineering Admission',
    totalQuestions: 80,
    totalMarks: 200,
    durationMinutes: 120,
    negativeMarking: '1 mark penalty per wrong answer in Math & Physics only',
    hasNegativeMarking: true,
    sections: [
      {
        subject: 'mathematics',
        name: 'Mathematics',
        count: 30,
        correctMarks: 3.0,
        negativePenalty: -1.0,
        hasPenalty: true,
        badgeLabel: '+3 / -1',
      },
      {
        subject: 'physics',
        name: 'Physics',
        count: 30,
        correctMarks: 3.0,
        negativePenalty: -1.0,
        hasPenalty: true,
        badgeLabel: '+3 / -1',
      },
      {
        subject: 'english',
        name: 'English',
        count: 20,
        correctMarks: 1.0,
        negativePenalty: 0.0,
        hasPenalty: false,
        badgeLabel: '+1 / 0 NO PENALTY',
      },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '80 questions, 200 marks, 120 minutes. Math & Physics (30 Qs each, +3 / -1), English (20 Qs, +1 / 0 NO PENALTY).',
  },
  {
    id: 'NUST NET',
    name: 'NUST NET',
    shortName: 'NET',
    fullName: 'National University of Sciences & Technology',
    badge: 'NET Engineering & Computing',
    totalQuestions: 200,
    totalMarks: 200,
    durationMinutes: 180,
    negativeMarking: 'No negative marking',
    hasNegativeMarking: false,
    sections: [
      { subject: 'mathematics', name: 'Mathematics', count: 100, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 60, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'english', name: 'English', count: 40, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: 'NET Engineering & Computing: 200 questions in 180 minutes, with no negative marking.',
  },
  {
    id: 'LUMS',
    name: 'LUMS',
    shortName: 'LUMS',
    fullName: 'Lahore University of Management Sciences (SSE / LCAT)',
    badge: 'SSE & Business',
    totalQuestions: 60,
    totalMarks: 60,
    durationMinutes: 90,
    negativeMarking: 'No negative marking',
    hasNegativeMarking: false,
    sections: [
      { subject: 'mathematics', name: 'Mathematics', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry / Biology', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '60 conceptual aptitude questions, 60 marks in 90 minutes. Focuses on data interpretation and problem solving.',
  },
  {
    id: 'NED',
    name: 'NED',
    shortName: 'NED UET',
    fullName: 'NED University of Engineering & Technology, Karachi',
    badge: 'Sindh Engineering',
    totalQuestions: 100,
    totalMarks: 100,
    durationMinutes: 120,
    negativeMarking: 'No negative marking',
    hasNegativeMarking: false,
    sections: [
      { subject: 'mathematics', name: 'Mathematics', count: 40, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 30, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry / CS', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'english', name: 'English', count: 10, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '100 questions, 100 marks in 120 minutes without penalty following the Sindh Board intermediate curriculum.',
  },
  {
    id: 'MDCAT',
    name: 'MDCAT',
    shortName: 'PMDC MDCAT',
    fullName: 'Medical and Dental College Admission Test (PM&DC)',
    badge: 'Medical & Dental',
    totalQuestions: 180,
    totalMarks: 180,
    durationMinutes: 180,
    negativeMarking: 'No negative marking',
    hasNegativeMarking: false,
    sections: [
      { subject: 'biology', name: 'Biology', count: 81, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry', count: 45, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 36, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'english', name: 'English', count: 9, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'analytical', name: 'Logical Reasoning', count: 9, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: 'PM&DC MDCAT 2026: 180 questions with no negative marking. Practice defaults to 180 minutes.',
  },
  {
    id: 'ECAT',
    name: 'ECAT',
    shortName: 'UET ECAT',
    fullName: 'University of Engineering and Technology Punjab (UET ECAT)',
    badge: 'Punjab Engineering',
    totalQuestions: 100,
    totalMarks: 400,
    durationMinutes: 100,
    negativeMarking: 'No negative marking (+4 / 0)',
    hasNegativeMarking: false,
    sections: [
      { subject: 'mathematics', name: 'Mathematics', count: 30, correctMarks: UET_ECAT_SCORING.correctMarks, negativePenalty: UET_ECAT_SCORING.wrongPenalty, hasPenalty: false, badgeLabel: '+4 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 30, correctMarks: UET_ECAT_SCORING.correctMarks, negativePenalty: UET_ECAT_SCORING.wrongPenalty, hasPenalty: false, badgeLabel: '+4 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry / CS', count: 30, correctMarks: UET_ECAT_SCORING.correctMarks, negativePenalty: UET_ECAT_SCORING.wrongPenalty, hasPenalty: false, badgeLabel: '+4 / 0 NO PENALTY' },
      { subject: 'english', name: 'English', count: 10, correctMarks: UET_ECAT_SCORING.correctMarks, negativePenalty: UET_ECAT_SCORING.wrongPenalty, hasPenalty: false, badgeLabel: '+4 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '100 questions, 400 marks in 100 minutes (+4 correct, 0 wrong).',
  },
  {
    id: 'PIEAS',
    name: 'PIEAS',
    shortName: 'PIEAS',
    fullName: 'Pakistan Institute of Engineering and Applied Sciences',
    badge: 'Nuclear & Engineering',
    totalQuestions: 100,
    totalMarks: 300,
    durationMinutes: 180,
    negativeMarking: 'No negative marking (+3.0 / 0.0)',
    hasNegativeMarking: false,
    isVerified: false,
    sourceNote: 'PIEAS Admission Test Pattern (Draft pattern pending superadmin verification)',
    version: 1,
    difficultyMix: { easy: 20, medium: 50, hard: 30 },
    sections: [
      { subject: 'mathematics', name: 'Mathematics', count: 30, correctMarks: 3.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+3 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 30, correctMarks: 3.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+3 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry / CS', count: 30, correctMarks: 3.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+3 / 0 NO PENALTY' },
      { subject: 'english', name: 'English Comprehension', count: 10, correctMarks: 3.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+3 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '100 questions, 300 marks in 180 minutes (+3 per correct answer, 0 penalty) covering Math, Physics, Chemistry/CS, and English.',
  },
  {
    id: 'COMSATS',
    name: 'COMSATS',
    shortName: 'COMSATS',
    fullName: 'COMSATS University Islamabad (NTS NAT-IE Pattern)',
    badge: 'NTS NAT-IE',
    totalQuestions: 90,
    totalMarks: 90,
    durationMinutes: 120,
    negativeMarking: 'No negative marking (+1.0 / 0.0)',
    hasNegativeMarking: false,
    isVerified: false,
    sourceNote: 'NTS NAT-IE / COMSATS Pattern (Draft pattern pending superadmin verification)',
    version: 1,
    difficultyMix: { easy: 30, medium: 50, hard: 20 },
    sections: [
      { subject: 'english', name: 'English (Verbal)', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'analytical', name: 'Analytical Reasoning', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'mathematics', name: 'Quantitative / Math', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 10, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry / CS', count: 20, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: '90 questions in 120 minutes with no negative marking based on NTS NAT-IE curriculum.',
  },
  {
    id: 'Any',
    name: 'Any',
    shortName: 'General',
    fullName: 'Comprehensive Entrance Drill (All Universities)',
    badge: 'Mixed Practice',
    totalQuestions: 30,
    totalMarks: 30,
    durationMinutes: 30,
    negativeMarking: 'No negative marking',
    hasNegativeMarking: false,
    isVerified: true,
    sourceNote: 'General entrance diagnostic pattern',
    version: 1,
    difficultyMix: { easy: 25, medium: 50, hard: 25 },
    sections: [
      { subject: 'mathematics', name: 'Mathematics', count: 10, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'physics', name: 'Physics', count: 10, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
      { subject: 'chemistry', name: 'Chemistry', count: 10, correctMarks: 1.0, negativePenalty: 0.0, hasPenalty: false, badgeLabel: '+1 / 0 NO PENALTY' },
    ],
    get subjectsSplit() {
      return this.sections.map((s) => ({ subject: s.subject, count: s.count, name: s.name }));
    },
    description: 'Balanced 30-minute diagnostic drill covering core intermediate STEM topics across all test formats.',
  },
];

export function getBlueprint(uniNameOrId?: unknown): UniversityCriteria {
  return getUniversityCriteria(uniNameOrId);
}

function normalizeCriteriaLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^uni_/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STRICT_CRITERIA_ALIASES: Record<string, string> = {
  'fast': 'FAST-NUCES',
  'fast nuces': 'FAST-NUCES',
  'giki': 'GIKI',
  'nust': 'NUST NET',
  'nust net': 'NUST NET',
  'net nust': 'NUST NET',
  'net': 'NUST NET',
  'lums': 'LUMS',
  'lums lcat': 'LUMS',
  'lcat': 'LUMS',
  'ned': 'NED',
  'ned uet': 'NED',
  'ned university': 'NED',
  'mdcat': 'MDCAT',
  'pmdc mdcat': 'MDCAT',
  'ecat': 'ECAT',
  'uet ecat': 'ECAT',
  'pieas': 'PIEAS',
  'comsats': 'COMSATS',
};

/**
 * Strict university criteria lookup that returns `null` when a university
 * has no official section blueprint configured (never falls back to FAST-NUCES
 * or the generic "Any" drill pattern).
 */
export function findUniversityCriteria(uniNameOrId?: unknown): UniversityCriteria | null {
  if (!uniNameOrId) return null;

  const candidates: string[] = [];
  if (typeof uniNameOrId === 'string') {
    candidates.push(uniNameOrId);
  } else if (typeof uniNameOrId === 'object' && uniNameOrId !== null) {
    const obj = uniNameOrId as Record<string, unknown>;
    for (const field of [obj.slug, obj.id, obj.name, obj.shortName]) {
      if (typeof field === 'string' && field.trim()) {
        candidates.push(field);
      }
    }
  } else {
    candidates.push(String(uniNameOrId));
  }

  // A recognised live TCAT identity must not inherit UET Lahore ECAT
  // from the legacy database id uni_ecat.
  if (normalizeCriteriaLookupKey(candidates[0] ?? '') === 'tcat') return null;
  for (const raw of candidates) {
    const normalized = normalizeCriteriaLookupKey(raw);
    if (!normalized || normalized === 'any' || normalized === 'general') continue;

    const aliasId = STRICT_CRITERIA_ALIASES[normalized];
    if (aliasId) {
      const aliased = TARGET_UNIVERSITY_CRITERIA.find((c) => c.id === aliasId);
      if (aliased) return aliased;
    }

    const exact = TARGET_UNIVERSITY_CRITERIA.find((c) => {
      if (c.id === 'Any') return false;
      return (
        normalizeCriteriaLookupKey(c.id) === normalized ||
        normalizeCriteriaLookupKey(c.name) === normalized ||
        normalizeCriteriaLookupKey(c.shortName) === normalized
      );
    });
    if (exact) return exact;
  }

  return null;
}

export function getUniversityCriteria(uniNameOrId?: unknown): UniversityCriteria {
  const defaultCriteria = TARGET_UNIVERSITY_CRITERIA[0];
  if (!uniNameOrId) return defaultCriteria;

  let query = '';
  if (typeof uniNameOrId === 'string') {
    query = uniNameOrId.trim().toLowerCase();
  } else if (typeof uniNameOrId === 'object' && uniNameOrId !== null) {
    const obj = uniNameOrId as Record<string, unknown>;
    query = String(obj.id || obj.name || obj.shortName || '').trim().toLowerCase();
  } else {
    query = String(uniNameOrId).trim().toLowerCase();
  }

  if (!query) return defaultCriteria;

  if (query.includes('sprint')) {
    const sprintCrit = TARGET_UNIVERSITY_CRITERIA.find((c) =>
      (c.id || '').toLowerCase().includes('sprint') || (c.name || '').toLowerCase().includes('sprint')
    );
    if (sprintCrit) return sprintCrit;
  }

  const found = TARGET_UNIVERSITY_CRITERIA.find((c) => {
    const id = (c.id || '').toLowerCase();
    const name = (c.name || '').toLowerCase();
    const short = (c.shortName || '').toLowerCase();
    return (
      query === id ||
      query === name ||
      query === short ||
      query.includes(id) ||
      id.includes(query) ||
      (short && query.includes(short))
    );
  });

  return found || defaultCriteria;
}

export function getSectionCriteria(
  uniNameOrId?: unknown,
  subjectSlug?: unknown
): SectionCriteria {
  const criteria = getUniversityCriteria(uniNameOrId);
  const cleanSubject = typeof subjectSlug === 'string' ? subjectSlug.trim().toLowerCase() : '';
  const sections = Array.isArray(criteria.sections) ? criteria.sections : [];

  if (!cleanSubject) {
    return sections[0] || {
      subject: 'general',
      name: 'General',
      count: 10,
      correctMarks: 1.0,
      negativePenalty: 0.0,
      hasPenalty: false,
      badgeLabel: '+1 / 0 NO PENALTY',
    };
  }

  const matched = sections.find((s) => {
    const sub = (s.subject || '').toLowerCase();
    const name = (s.name || '').toLowerCase();
    return (
      cleanSubject === sub ||
      cleanSubject === name ||
      cleanSubject.includes(sub) ||
      sub.includes(cleanSubject) ||
      name.includes(cleanSubject)
    );
  });

  if (matched) return matched;

  // ECAT awards four marks on every subject, including alternate streams.
  if (criteria.id === 'ECAT') return { subject: cleanSubject, name: formatSectionSubjectName(cleanSubject), count: 10, correctMarks: UET_ECAT_SCORING.correctMarks, negativePenalty: UET_ECAT_SCORING.wrongPenalty, hasPenalty: false, badgeLabel: '+4 / 0 NO PENALTY' };

  // Fallback default
  return {
    subject: cleanSubject,
    name: formatSectionSubjectName(cleanSubject),
    count: 10,
    correctMarks: 1.0,
    negativePenalty: criteria.hasNegativeMarking ? -0.25 : 0.0,
    hasPenalty: criteria.hasNegativeMarking,
    badgeLabel: criteria.hasNegativeMarking ? '+1 / -0.25 NEGATIVE MARKING' : '+1 / 0 NO PENALTY',
  };
}

function formatSectionSubjectName(s: string): string {
  if (!s) return 'General';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function getUniversityRulesSummary(uniNameOrId?: string | null): string {
  const c = getUniversityCriteria(uniNameOrId);
  if (c.id === 'GIKI') {
    return '80 Questions · 200 Marks · 120 Minutes | Math & Physics: +3 / -1 | English: +1 / 0 (No Penalty)';
  }
  if (c.id === 'FAST-NUCES') {
    return '120 Questions · 120 Marks · 120 Minutes | Marking: +1.0 Correct, −0.25 Penalty per wrong answer';
  }
  if (c.id === 'ECAT') {
    return '100 Questions · 400 Marks · 100 Minutes | Marking: +4 Correct, 0 Wrong (No Negative Marking)';
  }
  if (c.id === 'NUST NET') {
    return '200 Questions · 200 Marks · 180 Minutes | Standard Marking: +1.0 / 0.0 (No Negative Marking)';
  }
  if (c.hasNegativeMarking) {
    return `${c.totalQuestions} Questions · ${c.totalMarks} Marks · ${c.durationMinutes} Minutes | ${c.negativeMarking}`;
  }
  return `${c.totalQuestions} Questions · ${c.totalMarks} Marks · ${c.durationMinutes} Minutes | Standard Marking (+1.0 / 0.0)`;
}
