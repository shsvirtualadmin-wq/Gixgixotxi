import { useState } from 'react';
// Keep self-reported offers out of the cutoff dataset used by programFit.
type Thread = {
  context: string;
  url: string;
  unit: 'aggregate' | 'rank';
  offers: [string, number[]][];
};
const reports: Record<string, Record<string, Thread[]>> = {
  'fast-nuces': {
    '2026': [
      {
        context: 'Islamabad · 29 July · Test route unspecified',
        url: 'https://www.reddit.com/r/FASTNU/comments/1v9r77r/everyone_who_was_selected_in_the_latest_list_for/',
        unit: 'aggregate',
        offers: [
          ['Computer Science (CS)', [72.04, 73.1]],
          ['Artificial Intelligence (AI)', [73.05]],
          ['Cyber Security (CYS)', [69.93]],
          ['Software Engineering (SE)', [70.68]],
        ],
      },
      {
        context: 'Lahore · 29 July · NU test',
        url: 'https://www.reddit.com/r/FASTNU/comments/1v9q6vx/lets_think_rationally_is_there_anyone_who_has/',
        unit: 'aggregate',
        offers: [['Software Engineering (SE)', [73.55]]],
      },
    ],
  },
  'air-university': {
    '2026': [
      {
        context: '27 July · Campus unspecified',
        url: 'https://www.reddit.com/r/AirUniversity/comments/1v863mi/offer_letters/',
        unit: 'aggregate',
        offers: [
          ['Computer Engineering', [76.25]],
          ['Computer Science (CS) · Evening', [80.3]],
        ],
      },
    ],
  },
  giki: {
    '2026': [
      {
        context: 'Engineering and computing',
        url: 'https://www.reddit.com/r/giki/comments/1v2lxoy/got_into_electrical_engineering_what_about_yall/',
        unit: 'rank',
        offers: [
          ['Computer Science (CS)', [801, 1004]],
          ['Mechanical Engineering', [1231]],
        ],
      },
    ],
  },
  pieas: {
    '2026': [
      {
        context: 'July offers',
        url: 'https://www.reddit.com/r/PIEAS/comments/1v5c032/closing_merit_position/',
        unit: 'rank',
        offers: [
          ['Computer and Information Sciences (CIS)', [357]],
          ['Electrical Engineering (EE)', [361]],
          ['Physics', [411]],
        ],
      },
    ],
  },
};

export function hasReports(track: string, year: string) {
  return !!reports[track]?.[year]?.length;
}

export function CommunityMerit({
  track,
  year,
}: {
  track: string;
  year: string;
}) {
  const [query, setQuery] = useState('');
  const threads = reports[track]?.[year];
  if (!threads) return null;
  const words = query.trim().toLowerCase().split(/\s+/);
  const filtered = threads
    .map((t) => ({
      ...t,
      offers: t.offers.filter(([name]) =>
        words.every((w) => (name + ' ' + t.context).toLowerCase().includes(w)),
      ),
    }))
    .filter((t) => t.offers.length);
  return (
    <section className="space-y-3 text-sm">
      <h3 className="text-base font-bold">Community estimates · {year}</h3>
      <p className="text-[var(--text-muted)]">
        Students shared these offers on Reddit. Ranges show the lowest and
        highest reported values. A single report shows one offer. These small,
        unverified samples cannot establish closing merit or eligibility.
      </p>
      <p>
        {threads[0].unit === 'rank'
          ? 'Merit positions · Smaller numbers indicate higher positions.'
          : 'Admission aggregates · Compare only the same campus and test route.'}
      </p>
      <input
        type="search"
        aria-label="Filter community offers"
        placeholder="Program or campus"
        className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!filtered.length && <p role="status">No matching reports.</p>}
      {filtered.map((t) => {
        const format = (v: number) =>
          t.unit === 'rank' ? '#' + v : v.toFixed(2) + '%';
        return (
          <div
            key={t.url}
            className="rounded-2xl border border-[var(--border)] p-3"
          >
            <h4 className="font-semibold">{t.context}</h4>
            <ul className="divide-y divide-[var(--border)]">
              {t.offers.map(([name, values]) => (
                <li
                  key={name}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <span>{name}</span>
                  <span className="tabular-nums">
                    <strong className="text-[var(--accent-text)]">
                      {values.length === 1
                        ? format(values[0])
                        : format(Math.min(...values)) +
                          '–' +
                          format(Math.max(...values))}
                    </strong>{' '}
                    · {values.length}{' '}
                    {values.length === 1 ? 'report' : 'reports'}
                  </span>
                </li>
              ))}
            </ul>
            <a
              className="inline-block py-2 font-semibold text-[var(--accent-text)] underline"
              href={t.url}
              target="_blank"
              rel="noreferrer"
            >
              View Reddit discussion
            </a>
          </div>
        );
      })}
    </section>
  );
}
