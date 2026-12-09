import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { GlassCard, Pill } from '@/components/admin/AdminGlassPrimitives';
import { getStoredTrustedDeviceToken } from '@/lib/api';
import type { KnowledgeAction, KnowledgeViewEntry } from '@/lib/boardlyIntelligence/learningKnowledge';

type KnowledgeUser = { getIdToken: () => Promise<string> };
type View = { revision: number; canManage: boolean; entries: KnowledgeViewEntry[] };
type Edit = { id?: string; title: string; text: string; source: string; confirmed: boolean };
const EMPTY: Edit = { title: '', text: '', source: '', confirmed: false };
const actionClass = 'ag-ios-btn ag-ios-btn--secondary min-h-11';
const fieldClass = 'ag-input w-full min-h-11 px-3 py-2';

export function KnowledgeReviewPanel({ user }: { user: KnowledgeUser }) {
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<Edit>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<KnowledgeAction | null>(null);
  const job = useRef<AbortController | null>(null);
  const generation = useRef(0);

  const request = useCallback(async (action?: KnowledgeAction, revision?: number) => {
    if (job.current || (action && revision === undefined)) return;
    const marker = generation.current;
    const controller = new AbortController();
    job.current = controller;
    const timeout = window.setTimeout(() => {
      controller.abort();
      if (job.current === controller) {
        job.current = null;
        setView(null);
        setError('The server did not confirm this request. Reload references before retrying.');
        setBusy(false);
      }
    }, 12000);
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      const token = await user.getIdToken();
      if (controller.signal.aborted || marker !== generation.current) return;
      const trusted = getStoredTrustedDeviceToken();
      const response = await fetch('/api/admin/intelligence-knowledge', {
        method: action ? 'POST' : 'GET',
        credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
        headers: {
          Accept: 'application/json', Authorization: `Bearer ${token}`,
          ...(trusted ? { 'X-Trusted-Device': trusted } : {}),
          ...(action ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(action ? { body: JSON.stringify({ action, revision }) } : {}),
      });
      if (controller.signal.aborted || marker !== generation.current) return;
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted || marker !== generation.current) return;
      if (!response.ok || !data?.ok || !Array.isArray(data.entries) ||
          !Number.isSafeInteger(data.revision) || typeof data.canManage !== 'boolean') {
        if ([401, 403, 409].includes(response.status)) setView(null);
        setError(typeof data?.error === 'string' ? data.error : 'The private reference service could not confirm this request.');
        return;
      }
      setView({ revision: data.revision, canManage: data.canManage, entries: data.entries });
      if (action?.kind === 'submit' || action?.kind === 'revise') {
        setDraft(EMPTY);
        setStatus('Draft saved for review.');
      } else if (action) {
        setReview(null);
        setStatus('Reference decision saved.');
      }
    } catch {
      if (!controller.signal.aborted && marker === generation.current) {
        setView(null);
        setError('The server could not confirm this request. Reload references before retrying.');
      }
    } finally {
      window.clearTimeout(timeout);
      if (job.current === controller) { job.current = null; setBusy(false); }
    }
  }, [user]);

  useEffect(() => {
    void request();
    return () => {
      generation.current += 1;
      job.current?.abort();
      job.current = null;
    };
  }, [request]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!view || !draft.confirmed) return;
    const fields = {
      title: draft.title, text: draft.text, source: draft.source,
      sourceConfirmed: true as const,
    };
    void request(draft.id ? { kind: 'revise', id: draft.id, ...fields } : { kind: 'submit', ...fields }, view.revision);
  };

  return <GlassCard padding="md" className="min-w-0 space-y-3">
    <h2 className="text-lg font-semibold">Shared references</h2>
    <p className="text-sm">Verified admins can draft a short source-backed reference. A superadmin must review it before it becomes approved. This is an admin-only library, not model training. Do not enter private student information.</p>
    <div className="min-w-0 space-y-3" aria-busy={busy}>
      {error && <p role="alert" className="text-sm text-[var(--sa-bd)]">{error}</p>}
      {status && <p role="status" className="text-sm">{status}</p>}
      <button type="button" className={actionClass} onClick={() => void request()} disabled={busy}>Reload references</button>
      {view && <>
        <form className="grid min-w-0 gap-3" onSubmit={submit}>
          <h3 className="font-semibold">{draft.id ? 'Revise a reference' : 'Submit a reference draft'}</h3>
          <label className="grid gap-1 text-sm">Title
            <input className={fieldClass} maxLength={100} required value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Reference text
            <textarea className={fieldClass} maxLength={900} required rows={4} value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Source URL or Boardly path
            <input className={fieldClass} maxLength={560} required value={draft.source} placeholder="https://source.org/article" onChange={e => setDraft({ ...draft, source: e.target.value })} />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input className="mt-1" type="checkbox" required checked={draft.confirmed} onChange={e => setDraft({ ...draft, confirmed: e.target.checked })} />
            <span>I checked the source and have permission to share this excerpt. It contains no private student data.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={actionClass} type="submit" disabled={busy || !draft.confirmed}>{draft.id ? 'Save as draft' : 'Submit draft'}</button>
            {draft.id && <button className={actionClass} type="button" onClick={() => setDraft(EMPTY)} disabled={busy}>Cancel edit</button>}
          </div>
        </form>
        <div className="space-y-2">
          <h3 className="font-semibold">References</h3>
          {!view.entries.length && <p className="text-sm">No references are visible yet.</p>}
          {view.entries.map(entry => <article key={entry.id} className="ag-flat-card min-w-0 space-y-2 p-3">
            <div className="flex flex-wrap items-center gap-2"><h4 className="font-semibold break-all">{entry.title}</h4>
              <Pill tone={entry.state === 'approved' ? 'success' : 'neutral'}>{entry.state}</Pill>
              <span className="text-xs">Revision {entry.version}</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm">{entry.text}</p>
            <p className="break-all text-xs">Source: {entry.source}</p>
            <div className="flex flex-wrap gap-2">
              {entry.canRevise && <button type="button" className={actionClass} disabled={busy} onClick={() => {
                setReview(null);
                setDraft({ id: entry.id, title: entry.title, text: entry.text, source: entry.source, confirmed: false });
              }}>Revise</button>}
              {view.canManage && entry.state !== 'revoked' && <button type="button" className={actionClass} disabled={busy} onClick={() => {
                setReview({ id: entry.id, kind: entry.state === 'draft' ? 'approve' : 'revoke' });
              }}>{entry.state === 'draft' ? 'Approve' : 'Revoke'}</button>}
              {view.canManage && entry.history?.map(past => <button key={past.version} className={actionClass} type="button" disabled={busy} onClick={() => setReview({
                kind: 'rollback', id: entry.id, version: past.version,
              })}>Restore v{past.version} ({past.state})</button>)}
            </div>
            {review && 'id' in review && review.id === entry.id && <div className="space-y-2 text-sm">
              <p>{review.kind === 'approve' ? 'Confirm that you manually verified the source and accuracy.' :
                review.kind === 'rollback' ? 'Restore this earlier version, including its approval state?' :
                'Revoke this approved reference? It will no longer be available for retrieval.'}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={actionClass} disabled={busy} onClick={() => void request(review, view.revision)}>Confirm decision</button>
                <button type="button" className={actionClass} disabled={busy} onClick={() => setReview(null)}>Cancel decision</button>
              </div>
            </div>}
          </article>)}
        </div>
      </>}
    </div>
  </GlassCard>;
}
export default KnowledgeReviewPanel;
