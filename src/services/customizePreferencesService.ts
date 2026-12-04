import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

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
    description: 'Trig, logs, powers, and constants panel during MCQ drills.',
  },
  {
    id: 'dictionary',
    name: 'Dictionary',
    description: 'Instant definitions & synonyms for English & MDCAT vocabulary.',
  },
  {
    id: 'past_papers',
    name: 'Past Papers',
    description: 'Solved board & university entry test papers inside your toolkit.',
    route: '/material',
  },
  {
    id: 'focus_timer',
    name: 'Focus Timer',
    description: 'Pomodoro 25/5 and exam-paced sprint timer for distraction-free study.',
  },
  {
    id: 'flashcards',
    name: 'Flashcards',
    description: 'Spaced-repetition active recall cards for reactions, dates & bio terms.',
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
}

export const TARGET_TEST_OPTIONS: readonly TargetTestOption[] = [
  { id: 'MDCAT', label: 'MDCAT', fullName: 'Medical & Dental College Admission Test', maxScore: 200, defaultTarget: 185 },
  { id: 'ECAT', label: 'ECAT', fullName: 'Engineering College Admission Test (UET)', maxScore: 400, defaultTarget: 320 },
  { id: 'NUST NET', label: 'NUST NET', fullName: 'NUST Entry Test (Engineering / CS / Business)', maxScore: 200, defaultTarget: 165 },
  { id: 'FAST-NUCES', label: 'FAST-NUCES', fullName: 'FAST National University Admission Test', maxScore: 100, defaultTarget: 82 },
  { id: 'USAT', label: 'USAT', fullName: 'HEC Undergraduate Studies Admission Test', maxScore: 100, defaultTarget: 85 },
  { id: 'TCAT', label: 'TCAT', fullName: 'Technical & Engineering Admission Test', maxScore: 100, defaultTarget: 80 },
  { id: 'GIKI', label: 'GIKI', fullName: 'GIK Institute Admission Test', maxScore: 200, defaultTarget: 160 },
  { id: 'NUMS', label: 'NUMS', fullName: 'National University of Medical Sciences', maxScore: 150, defaultTarget: 138 },
  { id: 'ETEA', label: 'ETEA', fullName: 'Educational Testing & Evaluation Agency (KPK)', maxScore: 200, defaultTarget: 175 },
  { id: 'FBISE', label: 'FBISE', fullName: 'Federal Board (Matric / HSSC)', maxScore: 1100, defaultTarget: 990 },
  { id: 'SAT', label: 'SAT', fullName: 'Digital SAT (LUMS / IBA / Abroad)', maxScore: 1600, defaultTarget: 1450 },
] as const;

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
  accuracy: number;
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

function generateShortInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'BDL-';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function createDefaultCustomizePrefs(): StudentCustomizePrefs {
  return {
    version: 1,
    studyTools: ['formula_sheet', 'scientific_calculator', 'past_papers'],
    memoryEnabled: true,
    autoCaptureWeakTopics: true,
    memoryItems: [
      {
        id: 'mem-level-default',
        category: 'study_level',
        text: 'FSc / Entry Test student preparing with daily MCQ drills',
        source: 'auto',
        updatedAt: new Date().toISOString(),
      },
    ],
    mentorStyle: { ...DEFAULT_MENTOR_STYLE },
    calendar: {
      examName: '',
      examDate: '',
      dailyStudyMinutes: 90,
      studyDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      googleCalendarConnected: false,
      outlookCalendarConnected: false,
      planBlocks: [
        { id: 'blk-1', subject: 'Physics', time: '17:00', durationMinutes: 45, completedToday: false },
        { id: 'blk-2', subject: 'Chemistry', time: '19:30', durationMinutes: 45, completedToday: false },
      ],
    },
    reminders: {
      dailyPracticeEnabled: true,
      dailyPracticeTime: '20:00',
      streakAlertsEnabled: true,
      streakAlertTime: '21:30',
      revisionRemindersEnabled: false,
      revisionFrequency: 'every_2_days',
      quietHoursEnabled: true,
    },
    notesFiles: {
      googleDriveConnected: false,
      googleDriveAccount: '',
      useNotesInAiMentors: true,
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
      weeklyDigest: true,
      inviteCode: generateShortInviteCode(),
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
    memoryItems: Array.isArray(raw.memoryItems) ? raw.memoryItems : base.memoryItems,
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
        ? raw.calendar.planBlocks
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
    targetTest: {
      ...base.targetTest,
      ...(raw.targetTest || {}),
      universities: Array.isArray(raw.targetTest?.universities)
        ? raw.targetTest.universities
        : base.targetTest.universities,
    },
    regionBoard: {
      ...base.regionBoard,
      ...(raw.regionBoard || {}),
    },
    customWeakTopics: Array.isArray(raw.customWeakTopics)
      ? raw.customWeakTopics
      : base.customWeakTopics,
    savedQuestions: Array.isArray(raw.savedQuestions)
      ? raw.savedQuestions
      : base.savedQuestions,
    achievements: {
      ...base.achievements,
      ...(raw.achievements || {}),
    },
    studyBuddy: {
      ...base.studyBuddy,
      ...(raw.studyBuddy || {}),
      inviteCode: raw.studyBuddy?.inviteCode || base.studyBuddy.inviteCode,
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

export function writeLocalCustomizePrefs(uid: string | null | undefined, prefs: StudentCustomizePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(storageKeyFor(uid), JSON.stringify(prefs));
  } catch {
    // Ignore quota or storage restriction errors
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
): Promise<void> {
  const stamped: StudentCustomizePrefs = {
    ...prefs,
    updatedAt: new Date().toISOString(),
  };
  writeLocalCustomizePrefs(uid, stamped);

  if (!uid || isGuest) return;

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
        ...firestoreSafe,
        firestoreUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('[CustomizePrefs] Could not sync to Firestore settings/customize:', err);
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
      `SUMMARY:${title} (Boardly)`,
      `DESCRIPTION:Target exam date scheduled from Boardly Study Calendar.`,
      'END:VEVENT'
    );
  }

  for (const block of prefs.planBlocks) {
    const [hh = '18', mm = '00'] = (block.time || '18:00').split(':');
    const today = new Date();
    const y = today.getFullYear();
    const startDate = new Date(y, today.getMonth(), today.getDate(), Number(hh), Number(mm));
    const endDate = new Date(startDate.getTime() + (block.durationMinutes || 45) * 60000);
    const fmt = (dt: Date) =>
      `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}T${String(dt.getHours()).padStart(2, '0')}${String(dt.getMinutes()).padStart(2, '0')}00`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidBase}-${block.id}@boardly.cfd`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${fmt(startDate)}`,
      `DTEND:${fmt(endDate)}`,
      `RRULE:FREQ=DAILY;COUNT=30`,
      `SUMMARY:Boardly Study — ${block.subject}`,
      `DESCRIPTION:Daily ${block.durationMinutes} min study session planned on Boardly.`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
