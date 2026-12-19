import { useCallback, useEffect, useRef, useState } from 'react';
import { History, ShieldAlert, ShieldCheck } from 'lucide-react';
import { fetchSecurityEvents, type SecurityEventItem } from '@/services/securityCenterService';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

const RECENT_ATTEMPTS = 5;
const PAGE_SIZE = 20;
const failure = (event: SecurityEventItem) => event.type === 'failed_sign_in';

/** Keep the latest attempts, and never hide a loaded failed attempt in the summary. */
export function selectRecentLoginAttempts(events: SecurityEventItem[]): SecurityEventItem[] {
  let attempts = 0;
  return events.filter((event) => {
    if (event.type !== 'sign_in' && !failure(event)) return false;
    attempts += 1;
    return attempts <= RECENT_ATTEMPTS || failure(event);
  });
}

/** Offset pages may overlap after new logins. Only the same recorded ID is a duplicate. */
export function appendSecurityEvents(
  before: SecurityEventItem[], next: SecurityEventItem[]
): SecurityEventItem[] {
  const byId = new Map(before.map((event) => [event.id, event]));
  for (const event of next) if (!byId.has(event.id)) byId.set(event.id, event);
  return Array.from(byId.values());
}

const dateTime = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
});

function SecurityEventRows({ events, loginOnly }: { events: SecurityEventItem[]; loginOnly: boolean }) {
  return (
    <SettingsGroup label={loginOnly ? 'Recent login attempts' : 'All security activity'} radius="compact">
      {events.map((event) => {
        const date = new Date(event.createdAt);
        const validTime = event.createdAt > 0 && Number.isFinite(date.getTime());
        const detail = event.detail || event.deviceLabel;
        return <SettingsRow
          key={event.id}
          icon={failure(event) ? <ShieldAlert /> : event.type.startsWith('two_factor') ? <ShieldCheck /> : <History />}
          tone={failure(event) ? 'danger' : 'default'}
          label={event.title}
          subtitle={<>{detail && <>{detail} · </>}
            {validTime ? <time dateTime={date.toISOString()}>{dateTime.format(date)}</time> : 'Time unavailable'}</>}
          chevron="none"
        />;
      })}
      {!events.length && <SettingsRow
        icon={<History />}
        label={loginOnly ? 'No login attempts in recent activity' : 'No security events yet'}
        subtitle={loginOnly ? 'Open all activity to look for older events.' : 'Sign-ins and other account security changes will appear here.'}
        chevron="none"
      />}
    </SettingsGroup>
  );
}

const actionClass = 'flex min-h-[44px] w-full items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-sm font-medium text-[var(--text)] disabled:opacity-50';

export function SecurityHistoryPanel() {
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<{ page: number; message: string } | null>(null);
  const activeRequest = useRef(0);

  const load = useCallback(async (requestedPage: number) => {
    const requestId = ++activeRequest.current;
    setBusy(true);
    setError(null);
    try {
      const response = await fetchSecurityEvents(requestedPage, PAGE_SIZE);
      if (activeRequest.current !== requestId) return;
      if (!Array.isArray(response.events) || response.page !== requestedPage) {
        throw new Error('Security activity is temporarily unavailable.');
      }
      setEvents((previous) => appendSecurityEvents(requestedPage === 1 ? [] : previous, response.events));
      setPage(response.page);
      setHasMore(response.hasMore);
    } catch {
      if (activeRequest.current === requestId) {
        setError({ page: requestedPage, message: 'Could not load security activity. Please try again.' });
      }
    } finally {
      if (activeRequest.current === requestId) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(1);
    return () => { activeRequest.current += 1; };
  }, [load]);

  const recent = selectRecentLoginAttempts(events);
  return <div className="space-y-3" aria-busy={busy}>
    {error && <div role="alert" className="space-y-2 text-sm text-[var(--danger)]">
      <p>{error.message}</p>
      <button type="button" className={actionClass} onClick={() => void load(error.page)}>Retry</button>
    </div>}
    {!page ? busy && <p role="status" className="text-sm text-[var(--text-muted)]">Loading security activity…</p> : <>
      <SecurityEventRows events={showAll ? events : recent} loginOnly={!showAll} />
      {(events.length > 0 || hasMore) && <button
        type="button" className={actionClass} aria-expanded={showAll}
        onClick={() => setShowAll((value) => !value)}
      >
        {showAll ? 'Show recent login attempts' : 'View all security activity'}
      </button>}
      {showAll && hasMore && <button
        type="button" className={actionClass} disabled={busy}
        onClick={() => void load(page + 1)}
      >
        {busy ? 'Loading more…' : 'Load older events'}
      </button>}
    </>}
  </div>;
}
