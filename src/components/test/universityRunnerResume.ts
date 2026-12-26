import type { D1McqRow } from '@/constants/d1Universities';
import type { ChoiceLetter } from './configureTestHelpers';

export type RunningUniversityQuestion = Pick<D1McqRow,
  'id' | 'university_id' | 'subject' | 'topic' | 'question' | 'option_a' | 'option_b' |
  'option_c' | 'option_d' | 'difficulty'>;

export interface UniversityResume {
  uid: string;
  attemptId: string;
  universityId: string;
  paperId?: string;
  linkedSourceIds?: string[];
  subject: string;
  topic: string;
  startedAt: number;
  deadline: number;
  questions: RunningUniversityQuestion[];
  answers: Record<string, ChoiceLetter>;
  flags: Record<string, boolean>;
  index: number;
  notice: string | null;
}

type RunnerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const key = (uid: string) => `boardly_university_active_v1_${uid}`;
const maxSnapshotCharacters = 1_250_000;
const maxDurationMs = 24 * 60 * 60 * 1000;
const fields = ['id', 'university_id', 'subject', 'topic', 'question', 'option_a',
  'option_b', 'option_c', 'option_d'] as const;

export function universityQuestionForRunner(q: RunningUniversityQuestion): RunningUniversityQuestion {
  const { id, university_id, subject, topic, question, option_a, option_b, option_c, option_d, difficulty } = q;
  return { id, university_id, subject, topic, question, option_a, option_b, option_c, option_d, difficulty };
}

export function readUniversityResume(storage: RunnerStorage, uid: string, now: number): UniversityResume | null {
  try {
    const raw = storage.getItem(key(uid));
    if (!raw || raw.length > maxSnapshotCharacters) return null;
    const x = JSON.parse(raw) as UniversityResume;
    if (
      !x || x.uid !== uid || typeof x.attemptId !== 'string' || !x.attemptId ||
      typeof x.universityId !== 'string' || !x.universityId ||
      typeof x.subject !== 'string' || typeof x.topic !== 'string' ||
      !Number.isFinite(x.startedAt) || !Number.isFinite(x.deadline) ||
      x.startedAt <= 0 || x.startedAt > now || x.deadline <= x.startedAt ||
      x.deadline - x.startedAt > maxDurationMs || now - x.deadline > maxDurationMs ||
      !Array.isArray(x.questions) || !x.questions.length || x.questions.length > 400
    ) return null;
    const linkedSourceIds = x.linkedSourceIds ?? [];
    if (!Array.isArray(linkedSourceIds) || linkedSourceIds.length > 2 || (x.paperId && linkedSourceIds.length) || linkedSourceIds.some(id=>typeof id!=='string'||!id||id===x.universityId) || new Set(linkedSourceIds).size!==linkedSourceIds.length) return null;
    const allowedBanks=new Set([x.universityId,...linkedSourceIds]);
    const ids = new Set<string>();
    const questions: RunningUniversityQuestion[] = [];
    for (const q of x.questions) {
      if (!q || fields.some((f) => typeof q[f] !== 'string') || !q.id ||
        !allowedBanks.has(q.university_id) || ids.has(q.id)) return null;
      ids.add(q.id);
      questions.push(universityQuestionForRunner(q));
    }
    const answers: Record<string, ChoiceLetter> = Object.create(null);
    const flags: Record<string, boolean> = Object.create(null);
    for (const id of ids) {
      const pick = x.answers?.[id];
      if (pick === 'A' || pick === 'B' || pick === 'C' || pick === 'D') answers[id] = pick;
      if (x.flags?.[id] === true) flags[id] = true;
    }
    return {
      uid, attemptId: x.attemptId, universityId: x.universityId, subject: x.subject, topic: x.topic, linkedSourceIds,
      startedAt: x.startedAt, deadline: x.deadline, questions, answers, flags,
      index: Number.isInteger(x.index) ? Math.max(0, Math.min(x.index, questions.length - 1)) : 0,
      ...(typeof x.paperId === 'string' ? { paperId: x.paperId.slice(0, 80) } : {}),
      notice: typeof x.notice === 'string' ? x.notice.slice(0, 300) : null,
    };
  } catch {
    return null;
  }
}

export function writeUniversityResume(storage: RunnerStorage, state: UniversityResume) {
  try {
    const payload = JSON.stringify({ ...state, questions: state.questions.map(universityQuestionForRunner) });
    if (payload.length <= maxSnapshotCharacters) storage.setItem(key(state.uid), payload);
  } catch { /* Storage may be disabled or full; the open attempt still works. */ }
}

export function clearUniversityResume(storage: RunnerStorage, uid: string) {
  try { storage.removeItem(key(uid)); } catch { /* Storage is optional. */ }
}

export function getUniversityResumeStorage(): RunnerStorage | null {
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; } catch { return null; }
}
