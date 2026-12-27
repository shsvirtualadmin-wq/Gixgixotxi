import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { MDCAT_SCORE, SAT_SCORE, boundedTarget, type ScoreBounds } from '@/constants/entryTestScoreScales';

export type StudyToolId =
  | 'formula_sheet'
  | 'scientific_calculator'
  | 'dictionary'
  | 'past_papers'
  | 'focus_timer'
  | 'flashcards';

export interface StudyToolMeta {
  id: StudyToolId;
  name: string;
  description: string;
  route?: string;
}

export const STUDY_TOOLS_CATALOG: readonly StudyToolMeta[] = [
  {
    id: 'formula_sheet',
    name: 'Formula Sheet',
    description: 'Quick-access Physics, Maths & Chemistry formulas while practicing.',
    route: '/formulas',
  },
  {
    id: 'scientific_calculator',
    name: 'Scientific Calculator',
    description: 'Calculate powers, roots, logs and trigonometric functions before practice.',
  },
  {
    id: 'dictionary',
    name: 'Dictionary',
    description: 'Look up words in Cambridge Dictionary.',
  },
  {
    id: 'past_papers',
    name: 'Past Papers',
    description: 'Browse the study material library for available papers.',
    route: '/material',
  },
  {
    id: 'focus_timer',
    name: 'Focus Timer',
    description: 'Start a 25-minute focus session or a 5-minute break.',
  },
  {
    id: 'flashcards',
    name: 'Flashcards',
    description: 'Review the questions and answers in your notebook.',
  },
] as const;

export type MemoryCategory = 'weak_topic' | 'target_test' | 'study_level' | 'preference';

export interface StudyMemoryItem {
  id: string;
  category: MemoryCategory;
  text: string;
  source: 'auto' | 'student';
  updatedAt: string;
}

export type MentorTone = 'friendly' | 'strict' | 'simple';
export type MentorDepth = 'short' | 'step-by-step';
export type MentorLanguage = 'english' | 'urdu' | 'roman-urdu';

export interface MentorStylePrefs {
  tone: MentorTone;
  depth: MentorDepth;
  language: MentorLanguage;
  useEmoji: boolean;
  useHeadersLists: boolean;
  customInstructions: string;
}

export interface StudyPlanBlock {
  id: string;
  subject: string;
  time: string;
  durationMinutes: number;
  completedOn?: string;
  completedToday?: boolean;
}

export interface StudyCalendarPrefs {
  examName: string;
  examDate: string; // YYYY-MM-DD
  dailyStudyMinutes: number;
  studyDays: string[];
  googleCalendarConnected: boolean;
  outlookCalendarConnected: boolean;
  planBlocks: StudyPlanBlock[];
}

export type RevisionFrequency = 'daily' | 'every_2_days' | 'weekly';

export interface StudyRemindersPrefs {
  dailyPracticeEnabled: boolean;
  dailyPracticeTime: string;
  streakAlertsEnabled: boolean;
  streakAlertTime: string;
  revisionRemindersEnabled: boolean;
  revisionFrequency: RevisionFrequency;
  quietHoursEnabled: boolean;
}

export interface StudyNoteFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  subject: string;
  source: 'upload' | 'google_drive';
  url?: string;
  previewDataUrl?: string;
  useInAiMentors: boolean;
  uploadedAt: string;
}

export interface StudyNotesFilesPrefs {
  googleDriveConnected: boolean;
  googleDriveAccount: string;
  useNotesInAiMentors: boolean;
  files: StudyNoteFile[];
}

export interface TargetTestOption {
  id: string;
  label: string;
  fullName: string;
  maxScore: number;
  defaultTarget: number;
  minScore?: number;
  scoreStep?: number;
}

export const TARGET_TEST_OPTIONS: readonly TargetTestOption[] = [
  { id: 'MDCAT', label: 'MDCAT', fullName: 'Medical & Dental College Admission Test', maxScore: MDCAT_SCORE.max, defaultTarget: Math.ceil(185 * MDCAT_SCORE.max / 200) },
  { id: 'ECAT', label: 'ECAT', fullName: 'Engineering College Admission Test (UET)', maxScore: 400, defaultTarget: 320 },
  { id: 'NUST NET', label: 'NUST NET', fullName: 'NUST Entry Test (Engineering / CS / Business)', maxScore: 200, defaultTarget: 165 },
  { id: 'FAST-NUCES', label: 'FAST-NUCES', fullName: 'FAST National University Admission Test', maxScore: 100, defaultTarget: 82 },
  { id: 'USAT', label: 'USAT', fullName: 'HEC Undergraduate Studies Admission Test', maxScore: 100, defaultTarget: 85 },
  { id: 'TCAT', label: 'TCAT', fullName: 'Technical & Engineering Admission Test', maxScore: 100, defaultTarget: 80 },
  { id: 'GIKI', label: 'GIKI', fullName: 'GIK Institute Admission Test', maxScore: 200, defaultTarget: 160 },
  { id: 'NUMS', label: 'NUMS', fullName: 'National University of Medical Sciences', maxScore: 150, defaultTarget: 138 },
  { id: 'ETEA', label: 'ETEA', fullName: 'Educational Testing & Evaluation Agency (KPK)', maxScore: 200, defaultTarget: 175 },
  { id: 'FBISE', label: 'FBISE', fullName: 'Federal Board (Matric / HSSC)', maxScore: 1100, defaultTarget: 990 },
  { id: 'SAT', label: 'SAT', fullName: 'Digital SAT (LUMS / IBA / Abroad)', maxScore: SAT_SCORE.max, defaultTarget: 1450, minScore: SAT_SCORE.min, scoreStep: SAT_SCORE.step },
] as const;

export function targetTestBounds(primaryTest: string, maxScore: number): ScoreBounds {
  const option = TARGET_TEST_OPTIONS.find((test) => test.id === primaryTest);
  return { min: option?.minScore ?? 1, max: option?.maxScore ?? maxScore, step: option?.scoreStep ?? 1 };
}

/** Keep each user's goal valid under the canonical scale. Legacy MDCAT 200-mark
 * goals retain their percentage ambition when read (no bulk data migration). */
export function normalizeTargetTest(prefs: TargetTestPrefs): TargetTestPrefs {
  const option = TARGET_TEST_OPTIONS.find((test) => test.id === prefs.primaryTest);
  if (!option) return prefs;
  const bounds = targetTestBounds(option.id, option.maxScore);
  const target = option.id === 'MDCAT' && prefs.maxScore === 200 && Number.isFinite(prefs.targetScore)
    ? prefs.targetScore / 200 * bounds.max : prefs.targetScore;
  return { ...prefs, maxScore: bounds.max, targetScore: boundedTarget(target, bounds, option.defaultTarget) };
}

export const PAKISTAN_BOARDS: readonly string[] = [
  'FBISE (Federal Board)',
  'BISE Lahore (Punjab)',
  'BISE Rawalpindi',
  'BISE Multan',
  'BISE Faisalabad',
  'BISE Gujranwala',
  'BISE Karachi (Sindh)',
  'BISE Hyderabad',
  'BISE Peshawar (KPK)',
  'BISE Quetta (Balochistan)',
  'AKUEB (Aga Khan Board)',
  'Cambridge (O / A Levels)',
] as const;

export const PAKISTAN_CITIES: readonly string[] = [
  'Islamabad',
  'Lahore',
  'Karachi',
  'Rawalpindi',
  'Peshawar',
  'Faisalabad',
  'Multan',
  'Quetta',
  'Hyderabad',
  'Gujranwala',
  'Sialkot',
  'Abbottabad',
] as const;

export interface TargetTestPrefs {
  primaryTest: string;
  targetScore: number;
  maxScore: number;
  universities: string[];
}

export interface RegionBoardPrefs {
  board: string;
  city: string;
  language: MentorLanguage;
}

export interface SavedMcqItem {
  id: string;
  question: string;
  subject: string;
  topic: string;
  correctOption: string;
  note?: string;
  kind: 'bookmark' | 'mistake';
  mastered?: boolean;
  savedAt: string;
}

export interface CustomWeakTopicItem {
  id: string;
  subject: string;
  topic: string;
  accuracy?: number;
  note?: string;
}

export interface StudyBuddyPrefs {
  sharingEnabled: boolean;
  partnerType: 'friend' | 'parent' | 'mentor';
  partnerName: string;
  partnerContact: string;
  shareStreak: boolean;
  shareTestScores: boolean;
  shareWeakTopics: boolean;
  shareStudyHours: boolean;
  weeklyDigest: boolean;
  inviteCode: string;
}

export interface AchievementsPrefs {
  week?: string;
  weeklyHoursGoal: number;
  loggedStudyMinutesThisWeek: number;
  totalStudyMinutes: number;
}

export interface StudentCustomizePrefs {
  version: 1;
  studyTools: StudyToolId[];
  memoryEnabled: boolean;
  autoCaptureWeakTopics: boolean;
  memoryItems: StudyMemoryItem[];
  mentorStyle: MentorStylePrefs;
  calendar: StudyCalendarPrefs;
  reminders: StudyRemindersPrefs;
  notesFiles: StudyNotesFilesPrefs;
  targetTest: TargetTestPrefs;
  regionBoard: RegionBoardPrefs;
  customWeakTopics: CustomWeakTopicItem[];
  savedQuestions: SavedMcqItem[];
  achievements: AchievementsPrefs;
  studyBuddy: StudyBuddyPrefs;
  updatedAt?: string;
}

export const DEFAULT_MENTOR_STYLE: MentorStylePrefs = {
  tone: 'friendly',
  depth: 'step-by-step',
  language: 'english',
  useEmoji: true,
  useHeadersLists: true,
  customInstructions: '',
};

export function studyDay(now = new Date()) {
  return new Date(now.getTime()+18000000).toISOString().slice(0,10);
}
export function studyWeek(day = studyDay()) {
  const d = new Date(day+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
export function createDefaultCustomizePrefs(): StudentCustomizePrefs {
  return {
    version: 1,
    studyTools: ['formula_sheet', 'scientific_calculator', 'past_papers'],
    memoryEnabled: true,
    autoCaptureWeakTopics: true,
    memoryItems: [],
    mentorStyle: { ...DEFAULT_MENTOR_STYLE },
    calendar: {
      examName: '',
      examDate: '',
      dailyStudyMinutes: 90,
      studyDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      googleCalendarConnected: false,
      outlookCalendarConnected: false,
      planBlocks: [],
    },
    reminders: {
      dailyPracticeEnabled: false,
      dailyPracticeTime: '20:00',
      streakAlertsEnabled: false,
      streakAlertTime: '21:30',
      revisionRemindersEnabled: false,
      revisionFrequency: 'every_2_days',
      quietHoursEnabled: true,
    },
    notesFiles: {
      googleDriveConnected: false,
      googleDriveAccount: '',
      useNotesInAiMentors: false,
      files: [],
    },
    targetTest: {
      primaryTest: '',
      targetScore: 180,
      maxScore: 200,
      universities: [],
    },
    regionBoard: {
      board: '',
      city: '',
      language: 'english',
    },
    customWeakTopics: [],
    savedQuestions: [],
    achievements: {
      week: studyWeek(),
      weeklyHoursGoal: 12,
      loggedStudyMinutesThisWeek: 0,
      totalStudyMinutes: 0,
    },
    studyBuddy: {
      sharingEnabled: false,
      partnerType: 'friend',
      partnerName: '',
      partnerContact: '',
      shareStreak: true,
      shareTestScores: true,
      shareWeakTopics: false,
      shareStudyHours: true,
      weeklyDigest: false,
      inviteCode: '',
    },
  };
}

function storageKeyFor(uid?: string | null): string {
  return `boardly_customize_prefs_v1_${uid || 'guest'}`;
}

export function mergeWithDefaults(raw: Partial<StudentCustomizePrefs> | null | undefined): StudentCustomizePrefs {
  const base = createDefaultCustomizePrefs();
  if (!raw || typeof raw !== 'object') return base;

  return {
    ...base,
    ...raw,
    studyTools: Array.isArray(raw.studyTools) ? raw.studyTools : base.studyTools,
    memoryItems: Array.isArray(raw.memoryItems) ? raw.memoryItems.filter(m=>m.id!=='mem-level-default'||m.source!=='auto'||m.text!=='FSc / Entry Test student preparing with daily MCQ drills') : [],
    mentorStyle: {
      ...base.mentorStyle,
      ...(raw.mentorStyle || {}),
    },
    calendar: {
      ...base.calendar,
      ...(raw.calendar || {}),
      studyDays: Array.isArray(raw.calendar?.studyDays)
        ? raw.calendar.studyDays
        : base.calendar.studyDays,
      planBlocks: Array.isArray(raw.calendar?.planBlocks)
        ? raw.calendar.planBlocks.map(b=>({...b, completedToday: !!b.completedToday && b.completedOn===studyDay()}))
        : base.calendar.planBlocks,
    },
    reminders: {
      ...base.reminders,
      ...(raw.reminders || {}),
    },
    notesFiles: {
      ...base.notesFiles,
      ...(raw.notesFiles || {}),
      files: Array.isArray(raw.notesFiles?.files) ? raw.notesFiles.files : base.notesFiles.files,
    },
    targetTest: normalizeTargetTest({
      ...base.targetTest,
      ...(raw.targetTest || {}),
      universities: Array.isArray(raw.targetTest?.universities)
        ? raw.targetTest.universities
        : base.targetTest.universities,
    }),
    regionBoard: {
      ...base.regionBoard,
      ...(raw.regionBoard || {}),
    },
    customWeakTopics: Array.isArray(raw.customWeakTopics)
      ? raw.customWeakTopics.map(({accuracy,...topic})=>topic)
      : base.customWeakTopics,
    savedQuestions: Array.isArray(raw.savedQuestions)
      ? raw.savedQuestions
      : base.savedQuestions,
    achievements: {
      ...base.achievements,
      ...(raw.achievements || {}),
    week: studyWeek(), loggedStudyMinutesThisWeek: raw.achievements?.week === studyWeek() ? raw.achievements.loggedStudyMinutesThisWeek : 0,
    },
    studyBuddy: {
      ...base.studyBuddy,
      ...(raw.studyBuddy || {}),
      inviteCode: '',
    },
  };
}

export function readLocalCustomizePrefs(uid?: string | null): StudentCustomizePrefs {
  if (typeof window === 'undefined') return createDefaultCustomizePrefs();
  try {
    const raw = localStorage.getItem(storageKeyFor(uid));
    if (!raw) return createDefaultCustomizePrefs();
    return mergeWithDefaults(JSON.parse(raw) as Partial<StudentCustomizePrefs>);
  } catch {
    return createDefaultCustomizePrefs();
  }
}

export function writeLocalCustomizePrefs(uid: string | null | undefined, prefs: StudentCustomizePrefs): boolean {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(storageKeyFor(uid), JSON.stringify(prefs));
    window.dispatchEvent(new Event('boardly-prefs'));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads preferences from dedicated Firestore subcollection document:
 * `users/{uid}/settings/customize` (never mutates existing user doc fields).
 */
export async function loadCustomizePrefsFromFirestore(
  uid: string
): Promise<StudentCustomizePrefs | null> {
  try {
    const ref = doc(db, 'users', uid, 'settings', 'customize');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const merged = mergeWithDefaults(snap.data() as Partial<StudentCustomizePrefs>);
    const local = readLocalCustomizePrefs(uid);
    if ((local.updatedAt || '') > (merged.updatedAt || '')) return local;
    writeLocalCustomizePrefs(uid, merged);
    return merged;
  } catch {
    return null;
  }
}

/**
 * Persists preferences to dedicated Firestore subcollection `users/{uid}/settings/customize`
 * and updates localStorage cache synchronously.
 */
export async function saveCustomizePrefs(
  uid: string | null | undefined,
  isGuest: boolean,
  prefs: StudentCustomizePrefs
): Promise<boolean> {
  const stamped: StudentCustomizePrefs = {
    ...prefs,
    targetTest: normalizeTargetTest(prefs.targetTest),
    updatedAt: new Date().toISOString(),
  };
  const local = writeLocalCustomizePrefs(uid, stamped);
  if (!uid || isGuest) return local;

  try {
    // Strip large inline previewDataUrls before Firestore write to stay well under document limits
    const firestoreSafe: StudentCustomizePrefs = {
      ...stamped,
      notesFiles: {
        ...stamped.notesFiles,
        files: stamped.notesFiles.files.map((f) => ({
          ...f,
          previewDataUrl:
            f.previewDataUrl && f.previewDataUrl.length <= 24000 ? f.previewDataUrl : undefined,
        })),
      },
    };
    const ref = doc(db, 'users', uid, 'settings', 'customize');
    await setDoc(
      ref,
      {
        ...JSON.parse(JSON.stringify(firestoreSafe)),
        firestoreUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return local;
  } catch {
    return false;
  }
}

export function isDefaultMentorStyle(style: MentorStylePrefs): boolean {
  return (
    style.tone === DEFAULT_MENTOR_STYLE.tone &&
    style.depth === DEFAULT_MENTOR_STYLE.depth &&
    style.language === DEFAULT_MENTOR_STYLE.language &&
    style.useEmoji === DEFAULT_MENTOR_STYLE.useEmoji &&
    style.useHeadersLists === DEFAULT_MENTOR_STYLE.useHeadersLists &&
    style.customInstructions.trim().length === 0
  );
}

export function formatMentorStyleStatus(style: MentorStylePrefs): string {
  if (isDefaultMentorStyle(style)) return 'Default';
  const toneLabel = style.tone === 'friendly' ? 'Friendly' : style.tone === 'strict' ? 'Strict' : 'Simple';
  const langLabel =
    style.language === 'english' ? 'English' : style.language === 'urdu' ? 'Urdu' : 'Roman Urdu';
  if (style.language !== 'english') return `${toneLabel} · ${langLabel}`;
  if (style.depth === 'short') return `${toneLabel} · Short`;
  return toneLabel;
}

export function getDaysUntilExam(examDate: string): number | null {
  if (!examDate) return null;
  const parsed = new Date(`${examDate}T09:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  return Math.ceil((targetDay - startOfToday) / 86400000);
}

export function buildCalendarIcsContent(prefs: StudyCalendarPrefs): string {
  const uidBase = `boardly-${Date.now()}`;
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const escapeValue = (value:string) => value.replaceAll('\\','\\\\').replace(/[\r\n]+/g,' ').replace(/[,;]/g,'\\$&');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Boardly//Student Study Calendar//EN',
    'CALSCALE:GREGORIAN',
  ];

  if (prefs.examDate) {
    const d = prefs.examDate.replace(/-/g, '');
    const title = prefs.examName.trim() || 'Target Exam Day';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidBase}-exam@boardly.cfd`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `SUMMARY:${escapeValue(title)} (Boardly)`,
      `DESCRIPTION:Target exam date scheduled from Boardly Study Calendar.`,
      'END:VEVENT'
    );
  }

  for (const block of prefs.planBlocks) {
    const [hh = '18', mm = '00'] = (block.time || '18:00').split(':');
    const today = new Date();
    const y = today.getFullYear();
    const startDate = new Date(y, today.getMonth(), today.getDate(), Number(hh), Number(mm));
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const selected = days.filter(day=>prefs.studyDays.includes(day));
    if (!selected.length) continue;
    while (startDate <= today || !selected.includes(days[startDate.getDay()])) startDate.setDate(startDate.getDate()+1);
    const endDate = new Date(startDate.getTime() + (block.durationMinutes || 45) * 60000);
    const fmt = (dt: Date) =>
      `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}T${String(dt.getHours()).padStart(2, '0')}${String(dt.getMinutes()).padStart(2, '0')}00`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidBase}-${block.id}@boardly.cfd`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${fmt(startDate)}`,
      `DTEND:${fmt(endDate)}`,
      `RRULE:FREQ=WEEKLY;COUNT=30;BYDAY=${selected.map(d=>d.slice(0,2).toUpperCase()).join(",")}`,
      `SUMMARY:Boardly Study — ${escapeValue(block.subject)}`,
      `DESCRIPTION:${block.durationMinutes} min study session planned on Boardly.`,
      "BEGIN:VALARM","TRIGGER:-PT5M","ACTION:DISPLAY","DESCRIPTION:Study session","END:VALARM",
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
