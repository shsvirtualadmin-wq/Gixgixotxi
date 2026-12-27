import type { D1UniversityRow, D1McqRow } from '../constants/d1Universities';
import { paperKey, type PaperBankSubject } from '../constants/universityTracks';
import { linkedSourcePlans, restrictLinkedInventory, type LinkedSourceInventory } from './linkedPracticeBanks';
import { combinedPracticeSubjects } from './combinedPractice';

export type MasterySourceScope = { universityId: string; subject: string; topic: string; count: number };
export type LinkedMasteryInventory = { bank: D1UniversityRow; sources: LinkedSourceInventory[]; subjects: PaperBankSubject[] };

/** Same bank compatibility policy as dashboard and quick practice; exact raw labels
 * are retained for each source so a chapter never silently widens its query. */
export async function linkedMasteryInventory(
  bank: D1UniversityRow, banks: D1UniversityRow[], load: (id: string) => Promise<PaperBankSubject[]>, includeLinked = true,
): Promise<LinkedMasteryInventory> {
  const subjects = await load(bank.id);
  const native = { bank, subjects, total: subjects.reduce((n, s) => n + s.total, 0) };
  const donors = await Promise.all((includeLinked ? linkedSourcePlans(bank, subjects, banks) : []).map(async plan =>
    restrictLinkedInventory(plan, await load(plan.bank.id))));
  const sources = [native, ...donors.filter(source => source.total > 0)];
  return { bank, sources, subjects: combinedPracticeSubjects(sources) };
}

export function masteryChapterScopes(inventory: LinkedMasteryInventory, subject: string, topic: string): MasterySourceScope[] {
  const seen = new Set<string>();
  return inventory.sources.flatMap(source => source.subjects.flatMap(s =>
    paperKey(s.subject) === paperKey(subject) ? s.topics.flatMap(t => {
      const key = JSON.stringify([source.bank.id, s.subject, t.topic]);
      if (paperKey(t.topic) !== paperKey(topic) || seen.has(key) || !Number.isSafeInteger(t.count) || t.count <= 0) return [];
      seen.add(key);
      return [{ universityId: source.bank.id, subject: s.subject, topic: t.topic, count: t.count }];
    }) : []));
}

export function validateMasteryRows(rows: D1McqRow[], scopes: MasterySourceScope[], expected: number, practice = false): boolean {
  const seen = new Set<string>();
  return rows.length === expected && rows.every(q => {
    if (!q || !q.id || seen.has(q.id) || !q.question?.trim() ||
      [q.option_a, q.option_b, q.option_c, q.option_d].some(x => typeof x !== 'string' || !x.trim()) ||
      (practice && !/^[ABCD]$/.test(String(q.correct_answer || '').trim().toUpperCase())) ||
      !scopes.some(scope => scope.universityId === q.university_id &&
        scope.subject === (q.subject || 'General') && scope.topic === (q.topic || 'General'))) return false;
    seen.add(q.id);
    return true;
  });
}

/** Repeated delivery of a launch ID produces the same ordered selection as long
 * as the exact inventory is unchanged, without persisting full MCQ content. */
export function masterySeedRandom(seed: string): () => number {
  let state = 2166136261;
  for (let i=0; i<seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
