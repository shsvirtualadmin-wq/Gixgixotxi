import { useEffect, useRef, useState } from 'react';
import type { AdminFactor, AdminVerificationClient } from '@/lib/verifiedAdminMutation';

const labels: Record<AdminFactor, string> = { totp: 'Authenticator app', email: 'Email code', backup: 'Backup code' };

export function AdminVerificationDialog({ client, onFinish }: {
  client: AdminVerificationClient;
  onFinish(verified: boolean): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [methods, setMethods] = useState<AdminFactor[]>([]);
  const [method, setMethod] = useState<AdminFactor>('totp');
  const [masked, setMasked] = useState<string>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(true);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    let active = true;
    client.status().then((status) => {
      if (!active) return;
      if (status.verified) { onFinish(true); return; }
      setMethods(status.methods);
      if (status.methods[0]) setMethod(status.methods[0]);
      setMasked(status.maskedEmail);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not check verification.');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [client, onFinish]);

  const submit = async (send: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (send) { await client.sendCode(); setSent(true); }
      else { await client.verify(method, code.trim()); onFinish(true); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Verification failed. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <dialog ref={dialog} aria-labelledby="admin-verification-heading"
      onCancel={(event) => { event.preventDefault(); if (!busy) onFinish(false); }}
      className="m-auto w-[min(24rem,calc(100%-2rem))] rounded-2xl bg-[var(--card)] text-[var(--text)] border border-[var(--border)] p-5 shadow-xl backdrop:bg-black/60">
      <h2 id="admin-verification-heading" className="text-lg font-semibold">Verify your admin sign-in</h2>
      <p className="my-2 text-sm">Your changes are held here and will continue after verification.</p>
      <form onSubmit={(event) => { event.preventDefault(); void submit(false); }} className="space-y-3">
        {methods.length > 0 && <>
          <label className="block text-sm">Verification method
            <select className="block w-full rounded-lg bg-[var(--card-2)] border border-[var(--border)] p-2"
              value={method} disabled={busy} onChange={(event) => {
                setMethod(event.target.value as AdminFactor); setCode(''); setError('');
              }}>
              {methods.map((option) => <option key={option} value={option}>{labels[option]}</option>)}
            </select>
          </label>
          {method === 'email' && <div className="text-sm">
            <button type="button" className="underline" disabled={busy} onClick={() => void submit(true)}>
              {sent ? 'Resend code' : 'Send code'}{masked ? ` to ${masked}` : ''}
            </button>
            {sent && <span role="status" className="block">Check your inbox for the code.</span>}
          </div>}
          <label className="block text-sm">{labels[method]}
            <input className="block w-full rounded-lg bg-[var(--card-2)] border border-[var(--border)] p-2"
              autoComplete="one-time-code" inputMode={method === 'backup' ? 'text' : 'numeric'}
              value={code} maxLength={method === 'backup' ? 32 : 6} disabled={busy}
              onChange={(event) => setCode(event.target.value)} />
          </label>
        </>}
        {error && <p role="alert" className="text-sm text-[var(--red)]">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" disabled={busy} onClick={() => onFinish(false)}>Cancel</button>
          {methods.length > 0 && <button type="submit" disabled={busy || !code.trim()}
            className="rounded-lg bg-red-700 px-3 py-2 text-white disabled:opacity-50">
            {busy ? 'Please wait…' : 'Verify and continue'}
          </button>}
        </div>
      </form>
    </dialog>
  );
}
