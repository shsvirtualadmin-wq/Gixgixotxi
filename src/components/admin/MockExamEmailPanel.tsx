import { useState } from 'react';
import { api } from '@/lib/api';
import { pktDatetimeLocalToMs, formatPktDateTime } from '@/utils/grandLineSchedule';
type Kind = 'announcement' | 'last-call' | 'registered';
type Draft = { event: { title: string; startsAt: number; opensAt: number; closesAt: number } | null;
  preview: { subject: string; preheader: string; text: string; html: string } | null;
  campaign?: { state: string; sendAt: number; queued: number } };
export function MockExamEmailPanel({ id }: { id: string }) {
  const [kind, setKind] = useState<Kind>('announcement');
  const [date, setDate] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const path = `/api/admin/mock-exam-email?testId=${encodeURIComponent(id)}&kind=${kind}`;
  const opts = { requireAuth: true, silentErrorToast: true };
  async function load() {
    setBusy(true); setReviewed(false); setMessage('');
    try { setDraft(await api.get<Draft>(path,opts)); }
    catch { setMessage('Could not load this mock email draft.'); }
    finally { setBusy(false); }
  }
  async function save(action: 'schedule' | 'cancel') {
    const sendAt = pktDatetimeLocalToMs(date);
    if (action==='schedule' && (!reviewed || !sendAt || !draft?.event)) return;
    setBusy(true); setMessage('');
    try {
      await api.post(path,{ action, sendAt, ...draft?.event, reviewed },opts);
      await load();
      setMessage(action==='schedule' ? 'Campaign saved. Saving does not send email.' : 'Campaign canceled.');
    } catch { setMessage('Could not save. Check the current mock schedule and preview again.'); }
    finally { setBusy(false); }
  }
  return <details className="rounded-xl border p-3">
    <summary className="cursor-pointer text-sm font-semibold">Mock exam email draft</summary>
    <div className="mt-3 grid gap-2">
      <label>Message type <select value={kind} disabled={busy} onChange={e=>{setKind(e.target.value as Kind);setDraft(null);setReviewed(false);setMessage('');}}>
        <option value="announcement">Registration announcement</option>
        <option value="last-call">Registration last call</option>
        <option value="registered">Registered student reminder</option>
      </select></label>
      <p className="text-xs">Only students who opted into this type of email are eligible.</p>
      <button type="button" disabled={busy} onClick={()=>void load()} className="min-h-11 border rounded-lg">Preview current mock</button>
      {draft && !draft.preview && <p>Publish the mock and set a registration window first.</p>}
      {draft?.preview && <div className="rounded-lg border p-3 text-sm">
        <strong>{draft.preview.subject}</strong>
        <p className="mt-1 text-xs">{draft.preview.preheader}</p>
        <iframe title="Boardly mock exam email preview" sandbox="" srcDoc={draft.preview.html} className="mt-2 min-h-[460px] w-full rounded-lg border bg-white" />
        <details><summary>Plain-text version</summary><pre className="mt-2 whitespace-pre-wrap break-words font-sans">{draft.preview.text}</pre></details>
      </div>}
      {draft?.campaign && <p>Campaign: {draft.campaign.state} · {formatPktDateTime(draft.campaign.sendAt)} · {draft.campaign.queued} accepted by email provider</p>}
      {draft?.campaign?.state==='scheduled' &&
        <button type="button" disabled={busy} className="min-h-11 border rounded-lg" onClick={()=>void save('cancel')}>Cancel schedule</button>}
      {draft?.preview && !draft.campaign && <>
        <label>Send time (PKT) <input type="datetime-local" value={date} disabled={busy} onChange={e=>{setDate(e.target.value);setReviewed(false);}} /></label>
        <label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} /> I reviewed the copy, times and audience.</label>
        <button type="button" disabled={busy || !reviewed || !date} className="min-h-11 border rounded-lg" onClick={()=>void save('schedule')}>Save schedule</button>
      </>}
      {message && <p role="status">{message}</p>}
    </div>
  </details>;
}
