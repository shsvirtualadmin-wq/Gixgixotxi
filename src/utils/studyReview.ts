import type { AttemptDoc } from '@/types/index';
import { entryTestCriterionIndex, type AdmissionRoute } from '@/constants/admissionAggregates';
import { achievableTarget } from '@/constants/entryTestScoreScales';

export function targetScore(
  route: AdmissionRoute,
  points: (number | null)[],
  target: number,
) {
  const index = entryTestCriterionIndex(route);
  if (
    index < 0 ||
    points.length !== route.criteria.length ||
    !(target > 0 && target <= 100) ||
    points.some((p, i) => i !== index && p === null)
  )
    return;
  const [label, weight, scale] = route.criteria[index];
  if (!scale) return;
  const other = points.reduce<number>(
    (sum, n, i) => sum + (i === index ? 0 : (n ?? 0)),
    0,
  );
  const step = scale.step ?? (['percentage', 'percentile'].includes(scale.kind) ? 0.01 : 1);
  const needed = achievableTarget(((target - other) * scale.max) / weight, { ...scale, step });
  // Keep an impossible target above the maximum so the UI can identify it.
  const preciseNeeded = Number(needed.toFixed(8));
  return {
    label,
    needed: preciseNeeded,
    maximum: scale.max,
    kind: scale.kind,
    gap: points[index] === null ? null : target - other - points[index]!,
  };
}
export type Item = {
  id: string;
  topic: string;
  question: string;
  options: string[];
  correct: number;
  picked: number;
  why?: string;
};
export type Run = {
  id: string;
  exam: string;
  time: number;
  items: Item[];
  seconds?: number;
};
export type Topic = {
  name: string;
  total: number;
  right: number;
  skips: number;
};
export type Card = Item & { days: string[]; since: number };
export type Ledger = {
  runs: { id: string; exam: string; time: number; topics: Topic[] }[];
  cards: Card[];
};
export const day = (time = Date.now()) =>
  new Date(time + 18000000).toISOString().slice(0, 10);
export const rate = (t: Topic) => Math.round((100 * t.right) / t.total);
export const level = (t: Topic) =>
  t.total < 5
    ? 'Early estimate'
    : rate(t) >= 90
      ? 'Mastered'
      : rate(t) >= 80
        ? 'Strong'
        : rate(t) >= 65
          ? 'Improving'
          : rate(t) >= 45
            ? 'Developing'
            : 'Needs attention';
export function summarize(items: Item[]) {
  const map = new Map<string, Topic>();
  for (const q of items) {
    let t = map.get(q.topic) ?? { name: q.topic, total: 0, right: 0, skips: 0 };
    t.total++;
    if (q.correct === q.picked) t.right++;
    if (q.picked < 0) t.skips++;
    map.set(q.topic, t);
  }
  return [...map.values()].sort(
    (a, b) => rate(a) - rate(b) || b.total - a.total,
  );
}
export function practiceRun(a: AttemptDoc): Run {
  return {
    id: 'practice:' + a.id,
    exam: a.university || a.subject || 'Practice',
    seconds: a.timeTakenSeconds,
    time:
      typeof a.submittedAt === 'string'
        ? Date.parse(a.submittedAt)
        : (a.submittedAt?.seconds || a.createdAt?.seconds || 0) * 1000,
    items: (a.questions || []).flatMap((q, i) => {
      const correct = q.correct ?? q.correctIndex ?? -1;
      if (
        q.isUnavailable ||
        !q.id ||
        !q.options ||
        !Number.isInteger(correct) ||
        correct < 0 ||
        correct >= q.options.length
      )
        return [];
      return [
        {
          id: 'p:' + q.id,
          topic:
            [q.subject, q.chapter].filter(Boolean).join(' · ') || 'General',
          question: q.q || q.stem || '',
          options: q.options,
          correct,
          picked: a.userAnswers?.[String(i)] ?? -1,
          why: q.explain || q.explanation,
        },
      ];
    }),
  };
}
export function applyRun(l: Ledger, r: Run) {
  if (!r.items.length || l.runs.some((x) => x.id === r.id)) return l;
  const cards = new Map(l.cards.map((c) => [c.id, c]));
  for (const item of r.items) {
    const old = cards.get(item.id);
    if (old && old.since > r.time) continue;
    if (item.correct !== item.picked)
      cards.set(item.id, { ...item, since: r.time, days: [] });
    else if (old && r.time > old.since && !old.days.includes(day(r.time))) {
      const days = [...old.days, day(r.time)];
      if (days.length >= 2) cards.delete(item.id);
      else cards.set(item.id, { ...old, days });
    }
  }
  return {
    runs: [
      ...l.runs,
      { id: r.id, time: r.time, exam: r.exam, topics: summarize(r.items) },
    ].sort((a, b) => a.time - b.time),
    cards: [...cards.values()],
  };
}
export function readLedger(uid: string): Ledger {
  try {
    const l = JSON.parse(localStorage.getItem('study:v1:' + uid) || 'null');
    if (l?.runs && l?.cards) return l;
  } catch {
    // A malformed or inaccessible local ledger must never prevent studying.
    return { runs: [], cards: [] };
  }
  return { runs: [], cards: [] };
}
export function persist(uid: string, l: Ledger) {
  try {
    localStorage.setItem('study:v1:' + uid, JSON.stringify(l));
    return true;
  } catch {
    return false;
  }
}
export function remember(uid: string | undefined, r: Run) {
  if (!uid) return false;
  const before = readLedger(uid);
  const after = applyRun(before, r);
  return before === after || persist(uid, after);
}
