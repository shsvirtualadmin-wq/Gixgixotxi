import { CommunityMerit, hasReports } from './CommunityMerit';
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

  const year =
    years.find((y) => y === params.get('year')) ||
    years.find(
      (y) =>
        hasReports(trackId, y) ||
        history[trackId]?.[y]?.some((g) => g.rows.length),
    ) ||
    years.find((y) => history[trackId]?.[y]?.length) ||
    years[0];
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
  const programs = new Map<string, typeof matches>();
  for (const row of matches) {
    const name = String(row.name);
    if (!programs.has(name)) programs.set(name, []);
    programs.get(name)!.push(row);
  }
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
            className="min-h-11 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] font-bold tabular-nums aria-pressed:bg-[var(--surface-2)] aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent-text)] motion-safe:transition-colors"
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('year', y);
              setParams(next, { replace: true });

              search('');
            }}
          >
            {y}
          </button>
        ))}
      </div>
      <CommunityMerit key={year} track={trackId} year={year} />
      {groups.length === 0 && !hasReports(trackId, year) && (
        <p role="status">
          No verified {year} list is available here. Check the university’s
          admissions records below.
        </p>
      )}
      {groups.some((g) => g.rows.length > 0) && (
        <>
          <p className="text-sm text-[var(--text-muted)]">
            Open a program to see its {year} campus and round details. Only
            published or reported records are shown. Missing programs have no
            verified cutoff here.
          </p>
          {groups.some((g) => g.kind === 'SailToNUST') && (
            <p>
              Closing rank, not percentage. A smaller number indicates a higher
              position.
            </p>
          )}
          {trackId === 'fast-nuces' && (
            <p className="text-sm">
              FAST cutoffs vary by entry test. The figures below combine
              different routes and cannot be used as a single eligibility
              threshold.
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
            }}
          />
          <p role="status" className="text-sm">
            {matches.length
              ? programs.size + ' programs · ' + matches.length + ' records'
              : 'No matches. Try another program or campus.'}
          </p>
          <div className="divide-y divide-[var(--border)]">
            {[...programs]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, rows]) => (
                <Program key={year + name + term} name={name} rows={rows} />
              ))}
          </div>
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

type RecordRow = { detail: string | number; value: string | number; g: Group };
function Program({ name, rows }: { name: string; rows: RecordRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const grouped = new Map<string, RecordRow[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.detail, row.g.label, row.g.url]);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(row);
  }
  const format = (row: RecordRow) =>
    row.g.kind === 'SailToNUST' ? '#' + row.value : row.value + '%';
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full min-h-12 flex-wrap items-center justify-between gap-2 py-3 text-start"
      >
        <strong className="min-w-0 flex-[1_1_10rem] [overflow-wrap:anywhere]">{name}</strong>
        <span className="shrink-0 text-sm font-semibold text-[var(--accent-text)]">
          {rows.length === 1 ? format(rows[0]) : rows.length + ' records'}{' '}
          <span aria-hidden>{expanded ? '−' : '+'}</span>
        </span>
      </button>
      {expanded && (
        <ul className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-3">
          {[...grouped].map(([key, items]) => {
            const { detail, g } = items[0];
            return (
              <li key={key} className="py-3 text-sm">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  {detail}
                </p>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                  <span>{g.label}</span>
                  <strong className="min-w-0 text-base tabular-nums [overflow-wrap:anywhere] text-[var(--accent-text)]">
                    {items.map(format).join(' · ')}
                  </strong>
                </div>
                <a
                  className={link}
                  href={g.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {g.kind} · Source <ExternalLink size={14} />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
