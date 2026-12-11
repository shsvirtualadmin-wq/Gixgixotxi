import { useEffect, useId, useState } from 'react';
import { requestPracticeEmailPreference } from '@/components/profile/PracticeEmailPreference';

export function PracticeEmailConsent({ uid }: { uid: string }) {
  const titleId = useId();
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [optedIn, setOptedIn] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void requestPracticeEmailPreference(uid, undefined, controller.signal, true)
      .then((status) => {
        if (!controller.signal.aborted) setShow(status.available && status.showPrompt === true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [uid]);

  async function choose(choice: true | 'skip') {
    setSaving(true);
    setError(false);
    try {
      const status = await requestPracticeEmailPreference(uid, choice, undefined, true);
      if (choice === true && !status.subscribed) throw new Error('Subscription not saved');
      setOptedIn(choice === true);
      setShow(false);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!show && !optedIn) return null;

  return (
    <section aria-labelledby={titleId} className="mx-auto mb-4 w-full max-w-3xl rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 text-[var(--text)]">
      <h2 id={titleId} className="text-base font-semibold">Practice reminder emails</h2>
      {optedIn ? (
        <p role="status" className="mt-1 text-sm text-[var(--text-muted)]">You’re opted in. You can change this anytime in your profile.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Get up to one email a day to remind you to practice when email delivery is available. Optional, and you can unsubscribe anytime.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={saving} onClick={() => void choose(true)}
              className="min-h-11 rounded-xl bg-[#b91926] px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">
              Get practice emails
            </button>
            <button type="button" disabled={saving} onClick={() => void choose('skip')}
              className="min-h-11 rounded-xl border border-[var(--border)] px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">
              No thanks
            </button>
          </div>
          {error && <p role="alert" className="mt-2 text-sm">Couldn’t save your choice. Try again.</p>}
        </>
      )}
    </section>
  );
}
