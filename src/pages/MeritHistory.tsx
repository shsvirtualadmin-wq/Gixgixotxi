import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import records from './meritHistory.json';

// Adapted and rounded records credited below. Years refer to intake, not PDF date.
type Group = {
  label: string;
  url: string;
  kind: string;
  rows: (string | number)[][];
};
const history: Record<string, Record<string, Group[]>> = records;
const years = ['2026', '2025', '2024'];
const link =
  'inline-flex items-center gap-1 py-2 text-sm font-semibold text-[var(--accent-text)] underline';
export function MeritHistory({ trackId }: { trackId: string }) {
  const [params, setParams] = useSearchParams();
  const [query, search] = useState('');
  const [limit, show] = useState(12);
  const year = years.find((y) => y === params.get('year')) || years[0];
  const groups = history[trackId]?.[year] || [];
  const term = query.trim().toLowerCase();
  const matches = groups
    .flatMap((g) =>
      g.rows.map(([name, detail, value]) => ({ name, detail, value, g })),
    )
    .filter((r) =>
      term
        .split(/\s+/)
        .every((w) =>
          [r.name, r.detail, r.g.label].join(' ').toLowerCase().includes(w),
        ),
    );
  const sources = [...new Set(matches.slice(0, limit).map((r) => r.g))];
  return (
    <div className="min-w-0 space-y-3 border-b border-[var(--border)] pb-4">
      <h2 className="text-xl font-bold">Merit List</h2>
      <div
        role="group"
        aria-label="Admission year"
        className="grid grid-cols-3 gap-2"
      >
        {years.map((y) => (
          <button
            type="button"
            key={y}
            aria-pressed={y === year}
            className="min-h-11 rounded-full border border-[var(--border)] font-bold aria-pressed:bg-[#cf1521] aria-pressed:text-white"
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('year', y);
              setParams(next, { replace: true });
              show(12);
              search('');
            }}
          >
            {y}
          </button>
        ))}
      </div>
      {groups.length === 0 && (
        <p role="status">
          No verified {year} list is available here. Check the university’s
          admissions records below.
        </p>
      )}
      {groups.some((g) => g.rows.length > 0) && (
        <>
          <p className="text-sm text-[var(--text-muted)]">
            Selected programs for the {year} intake. Compare the same campus,
            category and round across years.
          </p>
          {groups.some((g) => g.kind === 'SailToNUST') && (
            <p>
              Closing rank, not percentage. A smaller number indicates a higher
              position.
            </p>
          )}
          <input
            type="search"
            aria-label="Filter merit records"
            placeholder="Program, campus or round"
            className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              show(12);
            }}
          />
          <p role="status" className="text-sm">
            {matches.length
              ? matches.length + ' matching records'
              : 'No matches. Try a different program or campus.'}
          </p>
          <ul className="divide-y divide-[var(--border)]">
            {matches.slice(0, limit).map(({ name, detail, value, g }, i) => (
              <li
                key={i}
                className="flex flex-wrap items-start justify-between gap-2 py-3"
              >
                <div className="min-w-0 flex-1 basis-36 [overflow-wrap:anywhere]">
                  <b>{name}</b>
                  <p className="text-sm text-[var(--text-muted)]">{detail}</p>
                  <p className="text-xs mt-1">
                    {g.label} · {g.kind} [{sources.indexOf(g) + 1}]
                  </p>
                </div>
                <strong className="tabular-nums text-[var(--accent-text)]">
                  {g.kind === 'SailToNUST' ? '#' + value : value + '%'}
                </strong>
              </li>
            ))}
          </ul>
          {matches.length > limit && (
            <button
              type="button"
              className="w-full min-h-11 rounded-xl border border-[var(--border)] font-semibold"
              onClick={() => show(limit + 24)}
            >
              Show more
            </button>
          )}
          <details>
            <summary className="py-2 cursor-pointer font-semibold">
              Sources for displayed records
            </summary>
            {sources.map((g, i) => (
              <div key={i}>
                <a
                  href={g.url}
                  target="_blank"
                  rel="noreferrer"
                  className={link}
                >
                  [{i + 1}] {g.label} · {g.rows[0][0]}{' '}
                  <ExternalLink size={14} />
                </a>
              </div>
            ))}
          </details>
          {groups.some((g) => g.kind === 'Apna Merit') && (
            <p className="text-xs">
              Data ©{' '}
              <a className="underline" href="https://apnamerit.com/data/">
                Apna Merit
              </a>{' '}
              ·{' '}
              <a
                className="underline"
                href="https://creativecommons.org/licenses/by/4.0/"
              >
                CC BY 4.0
              </a>{' '}
              · Filtered, reformatted and rounded.
            </p>
          )}
        </>
      )}
      {groups
        .filter((g) => !g.rows.length)
        .map((g) => (
          <div key={g.url}>
            <a href={g.url} target="_blank" rel="noreferrer" className={link}>
              {year} · {g.label}
              <ExternalLink size={16} />
            </a>
          </div>
        ))}
    </div>
  );
}
