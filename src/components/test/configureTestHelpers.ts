import type { D1UniversityRow } from '@/constants/d1Universities';
import type { UniversityCriteria } from '@/constants/universityCriteria';
import type { D1UniversityTestSpec } from '@/services/universityMcqService';

export const UNIVERSITY_TEST_SESSION_LIMIT = 100;
export const MIN_CUSTOM_MINUTES = 1;
export const MAX_CUSTOM_MINUTES = 360;

export const SECTION_BAR_PALETTE = [
  'var(--accent, #c9141d)',
  '#f0624d',
  '#f59a5b',
  '#f7c98b',
  '#e8b89a',
  '#d9c5b2',
] as const;

export const NON_MCQ_SECTION_DOT_COLOR = '#9ca3af';

export interface UniTopicTreeSubject {
  subject: string;
  total: number;
  topics: Array<{ topic: string; count: number }>;
}

export interface TimePresets {
  official: number;
  preset75: number;
  preset50: number;
}

export interface CustomMinutesValidation {
  valid: boolean;
  minutes: number | null;
  error: string | null;
}

export interface MarkingDisplay {
  pillText: string;
  sentence: string;
}

export interface LiveTestStats {
  totalBankCount: number;
  availableForFilter: number;
  sessionQuestions: number;
  sessionMarks: number;
}

export interface SectionRowViewModel {
  key: string;
  name: string;
  note: string;
  count: number;
  isMcq: boolean;
  color: string;
}

export interface SectionsViewModel {
  rows: SectionRowViewModel[];
  mcqRows: SectionRowViewModel[];
  mcqTotal: number;
  hasNonMcq: boolean;
}

const KNOWN_UNIVERSITY_FULL_NAMES: Record<string, string> = {
  'fast-nuces': 'National University of Computer & Emerging Sciences',
  'nust-net': 'National University of Sciences & Technology',
  giki: 'Ghulam Ishaq Khan Institute of Engineering Sciences and Technology',
  comsats: 'COMSATS University Islamabad',
  'lums-lcat': 'Lahore University of Management Sciences',
  'iba-karachi': 'Institute of Business Administration, Karachi',
  'uet-ecat': 'University of Engineering & Technology, Lahore',
  pieas: 'Pakistan Institute of Engineering & Applied Sciences',
  'air-university': 'Air University, Islamabad',
  'bahria-university': 'Bahria University',
  'ned-university': 'NED University of Engineering & Technology, Karachi',
  ecat: 'Engineering College Admission Test (UET Punjab)',
  mdcat: 'Medical & Dental College Admission Test (PM&DC)',
  nums: 'National University of Medical Sciences',
  etea: 'Educational Testing & Evaluation Agency (KP)',
  'nts-nat': 'National Aptitude Test (NTS)',
  'usat-hec': 'HEC Undergraduate Studies Admission Test',
  aku: 'Aga Khan University',
  sat: 'Digital SAT (College Board)',
  ca: 'Institute of Chartered Accountants of Pakistan (ICAP)',
  acca: 'Association of Chartered Certified Accountants',
};

export function formatCleanNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function resolveUniversityFullName(
  uni: Pick<D1UniversityRow, 'id' | 'name' | 'slug'>,
  criteria: UniversityCriteria | null
): string | null {
  const fromCriteria = criteria?.fullName?.trim();
  if (fromCriteria && fromCriteria.toLowerCase() !== uni.name.trim().toLowerCase()) {
    return fromCriteria;
  }

  const slugKey = (uni.slug || uni.id.replace(/^uni_/, '').replace(/_/g, '-')).toLowerCase().trim();
  const fromMap = KNOWN_UNIVERSITY_FULL_NAMES[slugKey];
  if (fromMap && fromMap.toLowerCase() !== uni.name.trim().toLowerCase()) {
    return fromMap;
  }

  return null;
}

export function roundToCleanMinutes(rawMinutes: number): number {
  if (!Number.isFinite(rawMinutes) || rawMinutes <= 1) return 1;
  if (rawMinutes >= 20) {
    return Math.max(5, Math.round(rawMinutes / 5) * 5);
  }
  return Math.max(1, Math.round(rawMinutes));
}

export function buildTimePresets(officialMinutes: number): TimePresets {
  const safeOfficial = Math.max(
    MIN_CUSTOM_MINUTES,
    Math.min(MAX_CUSTOM_MINUTES, Math.round(Number(officialMinutes) || 90))
  );

  let preset75 = roundToCleanMinutes(safeOfficial * 0.75);
  if (preset75 >= safeOfficial) {
    preset75 = Math.max(1, safeOfficial - 1);
  }

  let preset50 = roundToCleanMinutes(safeOfficial * 0.5);
  if (preset50 >= preset75) {
    preset50 = Math.max(1, preset75 - 1);
  }

  return {
    official: safeOfficial,
    preset75,
    preset50,
  };
}

export function validateCustomMinutes(rawInput: string): CustomMinutesValidation {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      minutes: null,
      error: `Enter a duration between ${MIN_CUSTOM_MINUTES} and ${MAX_CUSTOM_MINUTES} minutes.`,
    };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      minutes: null,
      error: 'Enter a whole number of minutes.',
    };
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_CUSTOM_MINUTES || parsed > MAX_CUSTOM_MINUTES) {
    return {
      valid: false,
      minutes: null,
      error: `Time must be between ${MIN_CUSTOM_MINUTES} and ${MAX_CUSTOM_MINUTES} minutes.`,
    };
  }

  return {
    valid: true,
    minutes: parsed,
    error: null,
  };
}

export function buildMarkingDisplay(spec: D1UniversityTestSpec): MarkingDisplay {
  const positive = Number.isFinite(spec.positiveMarks) && spec.positiveMarks > 0 ? spec.positiveMarks : 1;
  const negative = Number.isFinite(spec.negativeMarks) && spec.negativeMarks > 0 ? Math.abs(spec.negativeMarks) : 0;

  const posText = formatCleanNumber(positive);
  if (negative > 0) {
    const negText = formatCleanNumber(negative);
    const unit = negative === 1 ? 'mark' : 'marks';
    return {
      pillText: `+${posText} / −${negText}`,
      sentence: `Wrong answers deduct ${negText} ${unit}.`,
    };
  }

  return {
    pillText: `+${posText} / 0`,
    sentence: 'No negative marking, so answer every question.',
  };
}

export function computeLiveTestStats(params: {
  uniMcqCount: number;
  topicsTree: UniTopicTreeSubject[];
  selectedSubject: string;
  selectedTopic: string;
  positiveMarks: number;
  sessionLimit?: number;
}): LiveTestStats {
  const sessionLimit = params.sessionLimit ?? UNIVERSITY_TEST_SESSION_LIMIT;
  const treeTotal = params.topicsTree.reduce((sum, s) => sum + Math.max(0, Number(s.total) || 0), 0);
  const rawBankCount = Math.max(0, Number(params.uniMcqCount) || 0);
  const totalBankCount = rawBankCount > 0 ? rawBankCount : treeTotal;

  let availableForFilter = totalBankCount;

  if (params.selectedSubject && params.selectedSubject !== 'all') {
    const matchedSubject = params.topicsTree.find((s) => s.subject === params.selectedSubject);
    if (matchedSubject) {
      if (params.selectedTopic && params.selectedTopic !== 'all') {
        const matchedTopic = matchedSubject.topics.find((t) => t.topic === params.selectedTopic);
        availableForFilter = matchedTopic ? Math.max(0, Number(matchedTopic.count) || 0) : 0;
      } else {
        availableForFilter = Math.max(0, Number(matchedSubject.total) || 0);
      }
    } else if (params.topicsTree.length > 0) {
      availableForFilter = 0;
    }
  }

  const sessionQuestions = Math.min(availableForFilter, sessionLimit);
  const safePositiveMarks =
    Number.isFinite(params.positiveMarks) && params.positiveMarks > 0 ? params.positiveMarks : 1;
  const sessionMarks = Math.round(sessionQuestions * safePositiveMarks * 100) / 100;

  return {
    totalBankCount,
    availableForFilter,
    sessionQuestions,
    sessionMarks,
  };
}

export function buildSectionsViewModel(criteria: UniversityCriteria | null): SectionsViewModel | null {
  if (!criteria || !Array.isArray(criteria.sections) || criteria.sections.length === 0) {
    return null;
  }

  let mcqColorIndex = 0;
  const rows: SectionRowViewModel[] = criteria.sections.map((section, idx) => {
    const isMcq = section.isMcq !== false;
    const color = isMcq
      ? SECTION_BAR_PALETTE[mcqColorIndex++ % SECTION_BAR_PALETTE.length]
      : NON_MCQ_SECTION_DOT_COLOR;
    const markVal = formatCleanNumber(section.correctMarks);
    const markUnit = section.correctMarks === 1 ? 'mark' : 'marks';
    const note = isMcq ? `${markVal} ${markUnit} each` : 'not MCQ, skipped';

    return {
      key: `${section.subject}-${section.name}-${idx}`,
      name: section.name,
      note,
      count: Math.max(0, Number(section.count) || 0),
      isMcq,
      color,
    };
  });

  const mcqRows = rows.filter((r) => r.isMcq && r.count > 0);
  const mcqTotal = mcqRows.reduce((sum, r) => sum + r.count, 0);
  const hasNonMcq = rows.some((r) => !r.isMcq);

  return {
    rows,
    mcqRows,
    mcqTotal,
    hasNonMcq,
  };
}
