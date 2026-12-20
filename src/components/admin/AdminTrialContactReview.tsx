import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type State = 'open' | 'reviewed' | 'dismissed';
type Case = { id: number; prior_uid: string; attempt_uid: string; matched_email: number; matched_phone: number;
  first_seen_at: number; status: State; resolved_at: number | null };
type Result = { enabled: boolean; cases: Case[]; next: number | null };
const endpoint = '/api/admin/trial-contact-review';
const options = { requireAuth: true, silentErrorToast: true } as const;
const date = new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' });
const button = 'min-h-10 rounded-lg border border-[var(--border)] px-3 text-sm disabled:opacity-50';
export function AdminTrialContactReview({ onAccount }: { onAccount: (uid: string) => void }) {
  const [filter, setFilter] = useState<State>('open');
  const [before, setBefore] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({status:filter});
    if (before !== null) params.set('before',String(before));
    void api.get<Result>(endpoint + '?' + params, options).then(data => {
      if (active) setResult(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  },[filter,before,tick]);

  const refresh = () => { setResult(null); setError(false); setTick(x => x + 1); };
  async function closeCase(id: number, status: Exclude<State,'open'>) {
    setSaving(id);
    setNotice('');
    try {
      await api.post(endpoint, {id,status}, options);
      refresh();
      setNotice(status === 'dismissed' ? 'Case dismissed.' : 'Case marked reviewed. Account access did not change.');
    } catch {
      setNotice('Couldn’t update the case. Please try again.');
    } finally {
      setSaving(null);
    }
  }
  return <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-4" aria-labelledby="trial-review-heading">
    <h2 id="trial-review-heading" className="text-lg font-semibold">Trial contact review</h2>
    <p className="text-sm text-[var(--muted)]">A contact match is a signal, not proof of abuse. Reviewing or dismissing a case never suspends either account.</p>
    <div className="flex flex-wrap gap-2 items-center">
      <label htmlFor="trial-review-status" className="text-sm">Status</label>
      <select id="trial-review-status" className={button + ' bg-[var(--bg)]'} value={filter} disabled={saving !== null}
        onChange={e => { setFilter(e.target.value as State); setBefore(null); refresh(); }}>
        <option value="open">Open</option><option value="reviewed">Reviewed</option><option value="dismissed">Dismissed</option>
      </select>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error ? <div className="flex flex-wrap items-center gap-2">
      <p role="alert">The review queue couldn’t load.</p>
      <button type="button" className={button} onClick={refresh} disabled={saving !== null}>Retry</button>
    </div> : !result ? <p role="status">Loading review queue…</p>
      : !result.enabled ? <p>Trial contact review isn’t enabled here.</p>
      : result.cases.length === 0 ? <p>No {filter} cases.</p>
      : <ul className="space-y-2">{result.cases.map(row => <li key={row.id} className="rounded-xl border border-[var(--border)] p-3 space-y-2">
        <p className="font-semibold">Case #{row.id} · {row.matched_email && row.matched_phone ? 'Email and phone match' : row.matched_email ? 'Email match' : 'Phone match'}</p>
        <p className="text-sm text-[var(--muted)]">{date.format(row.first_seen_at)} PKT</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className={button + ' text-left break-all'} onClick={() => onAccount(row.prior_uid)}>Earlier account: {row.prior_uid}</button>
          <button type="button" className={button + ' text-left break-all'} onClick={() => onAccount(row.attempt_uid)}>Repeat attempt: {row.attempt_uid}</button>
        </div>
        {filter === 'open' && <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={saving !== null} onClick={() => void closeCase(row.id,'reviewed')}>Mark reviewed</button>
          <button type="button" className={button} disabled={saving !== null} onClick={() => void closeCase(row.id,'dismissed')}>Dismiss</button>
        </div>}
      </li>)}</ul>}
    {(before !== null || result?.next) && <div className="flex gap-2">
      {before !== null && <button type="button" className={button} onClick={() => { setBefore(null); refresh(); }}>Newest</button>}
      {result?.next && <button type="button" className={button} onClick={() => { setBefore(result.next); refresh(); }}>Older cases</button>}
    </div>}
  </section>;
}
