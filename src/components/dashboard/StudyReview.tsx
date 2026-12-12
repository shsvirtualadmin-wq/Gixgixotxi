import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MathText } from '@/components/ui/MathText';
import {
  day,
  readLedger,
  rate,
  level,
  summarize,
  persist,
  applyRun,
  practiceRun,
  type Run,
  type Topic,
  type Ledger,
} from '@/utils/studyReview';
import type { AttemptDoc } from '@/types/index';
const box =
  'glass rounded-2xl p-4 sm:p-5 space-y-3 text-sm min-w-0 text-[var(--text)] [overflow-wrap:anywhere]';
const button =
  'inline-flex items-center justify-center min-h-11 rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-semibold';
const input =
  'block w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] mt-1 px-3 min-h-11 text-base';
function totals(topics: Topic[]) {
  return topics.reduce(
    (t, q) => ({
      ...t,
      right: t.right + q.right,
      total: t.total + q.total,
      skips: t.skips + q.skips,
    }),
    { name: 'All', right: 0, total: 0, skips: 0 },
  );
}
export function QuickReview({ run, saved }: { run: Run; saved: boolean }) {
  const topics = summarize(run.items);
  const all = totals(topics);
  if (!all.total) return null;
  const best = topics.at(-1)!;
  return (
    <section className={box}>
      <h2 className="text-base font-bold">
        Your review · {rate(all)}% correct
      </h2>
      <p>
        {level(all)} · {all.right} of {all.total} graded questions correct
        {run.seconds
          ? ' · ' + Math.round(run.seconds / all.total) + 's per question'
          : ''}
      </p>
      {best !== topics[0] && rate(best) > rate(topics[0]) && (
        <p>
          Best result · {best.name} ({best.right}/{best.total})
        </p>
      )}
      <p>
        {all.right === all.total
          ? 'Full marks. Try a timed set with a different mix of questions.'
          : 'Review ' +
            topics[0].name +
            ' first (' +
            topics[0].right +
            '/' +
            topics[0].total +
            ' correct). ' +
            (all.skips
              ? 'Retry the skipped questions without a timer before your next sprint.'
              : 'Explain each missed answer, then retry it tomorrow.')}
      </p>
      {saved ? (
        <Link
          className="font-semibold underline"
          to="/dashboard/history?study=plan"
        >
          Study plan and mistake vault
        </Link>
      ) : (
        <p>Review could not be saved on this device.</p>
      )}
    </section>
  );
}
function load(uid: string, attempts: AttemptDoc[]) {
  let l = readLedger(uid);
  const latest =
    l.runs.filter((r) => r.id.startsWith('practice:')).at(-1)?.time || 0;
  for (const a of attempts
    .filter((a) => a.status === 'completed')
    .map(practiceRun)
    .filter((a) => a.time > latest)
    .sort((a, b) => a.time - b.time))
    l = applyRun(l, a);
  return l;
}
function readGoal(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') || {};
  } catch {
    return {};
  }
}
export function StudyReview({
  uid,
  attempts,
  name,
}: {
  uid: string;
  attempts: AttemptDoc[];
  name: string;
}) {
  const [ledger, setLedger] = useState(() => load(uid, attempts));
  const [warning, warn] = useState(false);
  const key = 'studyGoal:' + uid;
  const [goal, setGoal] = useState<{
    date?: string;
    program?: string;
    exam?: string;
    done?: string[];
  }>(() => readGoal(key));
  const [answer, pick] = useState<number>();
  const [index, select] = useState(0);
  const [limit, show] = useState(6);
  const [today, setToday] = useState(day());
  useEffect(() => {
    const timer = setInterval(() => setToday(day()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (
      !persist(uid, {
        ...ledger,
        cards: ledger.cards.filter((c) => c.days.length < 2),
      })
    )
      warn(true);
  }, [uid, ledger]);
  function save(next: typeof goal) {
    setGoal(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      warn(true);
    }
  }
  const left = goal.date
    ? Math.round((Date.parse(goal.date) - Date.parse(today)) / 86400000)
    : null;
  const groups = new Map<string, Topic>();
  const runs = ledger.runs.filter((r) => !goal.exam || r.exam === goal.exam);
  for (const r of runs)
    for (const t of r.topics) {
      const old = groups.get(t.name);
      groups.set(t.name, old ? totalsNamed(old, t) : t);
    }
  const topics = [...groups.values()].sort(
    (a, b) => rate(a) - rate(b) || b.total - a.total,
  );
  const last = runs.slice(-2).map((r) => rate(totals(r.topics)));
  const diff = last[1] - last[0];
  const cards = ledger.cards.filter(
    (c) => c.days.length < 2 || answer !== undefined,
  );
  const card = cards[index % cards.length];
  const task = topics.find((t) => rate(t) < 90);
  const tasks = [
    cards.length
      ? 'Retry up to ' + Math.min(5, cards.length) + ' mistakes'
      : 'Review your last set of answers',
    task ? 'Practise ' + task.name : 'Complete a mixed practice set',
    left !== null && left >= 0 && left < 3
      ? 'Revise formulas and rest'
      : 'Complete a timed sprint',
  ];
  function retry(n: number) {
    if (answer !== undefined) return;
    pick(n);
    const next: Ledger = {
      ...ledger,
      cards: cards.map((c) =>
        c !== card
          ? c
          : {
              ...c,
              days: n !== c.correct ? [] : [...new Set([...c.days, today])],
            },
      ),
    };
    setLedger(next);
  }
  function advance() {
    const passed = card.days.length >= 2;
    if (passed)
      setLedger({ ...ledger, cards: ledger.cards.filter((c) => c !== card) });
    else select(index + 1);
    pick(undefined);
  }
  return (
    <div className="space-y-4">
      {warning && (
        <p role="alert">
          Storage is full or unavailable. Changes may be lost on refresh.
        </p>
      )}
      <p className="text-[var(--text-muted)]">
        Saved on this device. Includes graded practice and university tests
        recorded here. Days follow Pakistan time.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0">
          Exam focus
          <select
            className={input}
            value={goal.exam || ''}
            onChange={(e) => save({ ...goal, exam: e.target.value, done: [] })}
          >
            <option value="">All exams</option>
            {[...new Set(ledger.runs.map((r) => r.exam))].map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Exam date
          <input
            className={input}
            type="date"
            value={goal.date || ''}
            onChange={(e) => save({ ...goal, date: e.target.value })}
          />
        </label>
      </div>
      <label className="block">
        University and program goal
        <input
          className={input}
          maxLength={100}
          placeholder="e.g. NUST · Computer Science"
          value={goal.program || ''}
          onChange={(e) => save({ ...goal, program: e.target.value })}
        />
      </label>
      {left !== null && (
        <b>
          {left < 0
            ? 'Exam date passed. Choose your next date.'
            : left === 0
              ? 'Exam today'
              : left + ' days until your exam'}
        </b>
      )}
      {runs.length ? (
        <p>
          {runs.length} tests · {rate(totals(topics))}% correct overall
          {last.length === 2
            ? ' · Latest ' +
              last[1] +
              '% (' +
              (diff > 0 ? '+' : '') +
              diff +
              ' points vs previous test)'
            : ''}
        </p>
      ) : (
        <p>Finish a practice test to see your progress.</p>
      )}
      <h3 className="font-bold">Today’s plan</h3>
      {tasks.map((t) => {
        const id = today + t;
        const done = goal.done?.includes(id) || false;
        return (
          <label key={t} className="flex items-center gap-3 min-h-11">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-[var(--accent)]"
              checked={done}
              onChange={() =>
                save({
                  ...goal,
                  done: [
                    ...(goal.done || []).filter(
                      (x) => x.startsWith(today) && x !== id,
                    ),
                    ...(!done ? [id] : []),
                  ],
                })
              }
            />
            {t}
          </label>
        );
      })}
      {left !== null && left > 0 && (
        <details>
          <summary className="cursor-pointer py-2 font-semibold">
            Upcoming revision
          </summary>
          <p>
            Unfinished daily practice repeats. Topics adjust after each test.
          </p>
          {Array.from({ length: Math.min(6, left) }, (_, i) => {
            const date = new Date(Date.parse(today) + (i + 1) * 86400000);
            const weak = topics.filter((t) => rate(t) < 90);
            const focus = weak[(i + 1) % weak.length];
            return (
              <p key={i} className="py-2 border-b border-[var(--border)]">
                <b>
                  {date.toLocaleDateString('en-GB', {
                    timeZone: 'UTC',
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                  })}
                </b>{' '}
                ·{' '}
                {i + 1 === left
                  ? 'Exam day'
                  : i + 2 === left
                    ? 'Light revision and rest'
                    : focus
                      ? 'Review ' + focus.name + ' and retry mistakes'
                      : 'Timed practice and review'}
              </p>
            );
          })}
        </details>
      )}
      <Link className={button} to="/dashboard/practice">
        Open practice
      </Link>
      <details>
        <summary className="cursor-pointer py-3 font-semibold">
          Topic mastery · {topics.length}
        </summary>
        {topics.slice(0, limit).map((t) => (
          <div key={t.name} className="py-3 border-t border-[var(--border)]">
            <b>{t.name}</b>
            <p>
              {level(t)} · {t.right}/{t.total} correct ({rate(t)}%)
            </p>
            <progress
              className="w-full accent-[var(--accent)]"
              value={t.right}
              max={t.total}
            />
          </div>
        ))}
        {topics.length > limit && (
          <button className={button} onClick={() => show(limit + 10)}>
            More topics
          </button>
        )}
      </details>
      <h3 className="font-bold">Mistake vault · All exams · {cards.length}</h3>
      {!card ? (
        <p>Missed and skipped questions appear here when graded.</p>
      ) : (
        <>
          <p>
            Answer correctly on two different days to clear a question. A miss
            resets it.
          </p>
          <p>
            {card.topic} · {card.days.length}/2 days
          </p>
          <MathText block>{card.question}</MathText>
          {card.options.map((o, i) => (
            <button
              key={i}
              className={button + ' w-full text-start'}
              disabled={answer !== undefined}
              onClick={() => retry(i)}
            >
              <MathText>{o}</MathText>
            </button>
          ))}
          {answer !== undefined && (
            <div role="status" className="space-y-2">
              <b>
                {answer === card.correct ? 'Correct' : 'Review this answer'}
              </b>
              <MathText block>{card.options[card.correct]}</MathText>
              {card.why && <MathText block>{card.why}</MathText>}
            </div>
          )}
          <div className="flex gap-2 flex-wrap">
            <button className={button} onClick={advance}>
              Next question
            </button>
            <button className={button} onClick={() => printBook(name, cards)}>
              Print revision book / PDF
            </button>
          </div>
        </>
      )}
    </div>
  );
}
function totalsNamed(a: Topic, b: Topic) {
  return { ...totals([a, b]), name: a.name };
}
function printBook(name: string, cards: Ledger['cards']) {
  const w = window.open('', '_blank');
  if (!w) return window.alert('Allow pop-ups to print your revision book.');
  w.opener = null;
  const d = w.document;
  d.title = 'Revision book';
  const heading = d.createElement('h1');
  heading.textContent = name + ' · Revision book';
  d.body.append(heading);
  cards.forEach((q, i) => {
    const article = d.createElement('article');
    article.style.cssText =
      'break-inside:avoid;white-space:pre-wrap;overflow-wrap:anywhere;margin-bottom:24px;line-height:1.45';
    article.textContent = [
      i + 1 + '. ' + q.topic,
      q.question,
      ...q.options.map((o, j) => String.fromCharCode(65 + j) + '. ' + o),
      'Answer · ' + q.options[q.correct],
      q.why,
    ].join('\n');
    d.body.append(article);
  });
  w.print();
}
