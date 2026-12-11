import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Bell, Check, CircleAlert, Clock3, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SettingsSheet } from '@/components/settings/SettingsSheet';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { useAuth } from '@/contexts/AuthContext';
import { api, type ApiError } from '@/lib/api';
import { BOARDLY_PLANS, type PaidPlanTier, type PlanTier } from '@/lib/planTier';
import { formatPktDateTime } from '@/utils/grandLineSchedule';
import { validateUsernameFormat } from '@/utils/usernameValidation';

export const TRIAL_DAYS: Record<PaidPlanTier, number> = { pro: 14, plus: 14, max: 7 };
const TRIAL_TIERS: PaidPlanTier[] = ['pro', 'plus', 'max'];
const TRIAL_ENDPOINT = '/api/plan-trial';
const statusOptions = { requireAuth: true, silentErrorToast: true } as const;

// Signing in as a guest can remount the pricing route. Keep this one pending
// request and its feedback in this tab's memory, never in browser storage.
type TrialAttempt = { tier: PaidPlanTier; uid: string | null; pending: boolean; message: string };
let trialAttempt: TrialAttempt | null = null;
const attemptListeners = new Set<() => void>();
function setTrialAttempt(value: TrialAttempt | null) {
  trialAttempt = value;
  attemptListeners.forEach((notify) => notify());
}
function subscribeTrialAttempt(notify: () => void) {
  attemptListeners.add(notify);
  return () => { attemptListeners.delete(notify); };
}
const getTrialAttempt = () => trialAttempt;
const getEmptyTrialAttempt = () => null;


interface TrialStatus {
  eligible: boolean;
  reason: 'eligible' | 'already-used' | 'existing-plan';
  effectiveTier: PlanTier;
  serverNowMs?: number;
  emailRemindersAvailable?: boolean;
  trial: null | { tier: PaidPlanTier; startedAt: number; expiresAt: number; active: boolean };
}

function isConfirmedActive(status: TrialStatus | null): status is TrialStatus & {
  trial: NonNullable<TrialStatus['trial']>;
} {
  return Boolean(status?.trial?.active && status.effectiveTier === status.trial.tier &&
    Number.isFinite(status.trial.expiresAt));
}

export function parseTrialSelection(value: string | null): PaidPlanTier | null {
  return value === 'pro' || value === 'plus' || value === 'max' ? value : null;
}

function useTrialStatus(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [snapshot, setSnapshot] = useState<{ uid: string; data: TrialStatus } | null>(null);
  const [errorUid, setErrorUid] = useState<string | null>(null);
  const [check, setCheck] = useState(0);
  useEffect(() => {
    if (!enabled || !uid) return;
    let current = true;
    let expires: number | undefined;
    const update = () => {
      setErrorUid(null);
      void api.get<TrialStatus>(TRIAL_ENDPOINT, statusOptions).then((data) => {
        if (!current) return;
        setSnapshot({ uid, data });
        window.clearTimeout(expires);
        const ms = data.trial?.active ? data.trial.expiresAt - (data.serverNowMs ?? Date.now()) : 0;
        if (ms > 0) expires = window.setTimeout(update, ms + 250);
      }).catch(() => {
        if (current) setErrorUid(uid);
      });
    };
    update();
    window.addEventListener('boardly:plan-trial-changed', update);
    window.addEventListener('focus', update);
    return () => {
      current = false;
      window.clearTimeout(expires);
      window.removeEventListener('boardly:plan-trial-changed', update);
      window.removeEventListener('focus', update);
    };
  }, [enabled, uid, check]);
  return { status: snapshot?.uid === uid ? snapshot?.data ?? null : null, failed: errorUid === uid, retry: () => setCheck((count) => count + 1) };
}

function publishTrialChange() {
  window.dispatchEvent(new Event('boardly:plan-trial-changed'));
  window.dispatchEvent(new Event('boardly:plan-refresh'));
}

export function TrialStartSheet({ tier, onClose }: { tier: PaidPlanTier; onClose: () => void }) {
  const { user, isGuest, authStatus, signInAsGuest } = useAuth();
  const { status, failed, retry } = useTrialStatus(true);
  const [name, setName] = useState('');
  const [emailReminders, setEmailReminders] = useState(false);
  const [result, setResult] = useState<TrialStatus | null>(null);
  const attempt = useSyncExternalStore(subscribeTrialAttempt, getTrialAttempt, getEmptyTrialAttempt);
  const busy = Boolean(attempt?.pending);
  const error = attempt?.tier === tier && attempt.uid === (user?.uid ?? null) ? attempt.message : '';
  const close = () => {
    if (getTrialAttempt()?.pending) return;
    setTrialAttempt(null);
    onClose();
  };
  const usernameId = useId();
  const isSignedIn = Boolean(user?.uid);
  const canEmail = Boolean(isSignedIn && !isGuest && user?.email && user.emailVerified);
  const plan = BOARDLY_PLANS[tier];
  const days = TRIAL_DAYS[tier];
  const current = result ?? status;
  const hasActiveTrial = isConfirmedActive(current);
  const denied = Boolean(current && !current.eligible && !hasActiveTrial);
  const checkingAccount = authStatus === 'loading' || (isSignedIn && !current && !failed);
  const signInPath = '/login?redirect=' + encodeURIComponent('/pricing?trial=' + tier);

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (getTrialAttempt()?.pending || checkingAccount || failed || denied || hasActiveTrial) return;
    let uid = user?.uid ?? null;
    let feedback = '';
    setTrialAttempt({ tier, uid, pending: true, message: '' });
    try {
      if (!isSignedIn) {
        const candidate = name.trim().replace(/^@+/, '');
        const validation = validateUsernameFormat(candidate);
        if (!validation.valid) {
          feedback = validation.reason || 'Enter a valid guest username.';
          return;
        }
        try {
          const guest = await signInAsGuest(candidate);
          uid = guest.uid;
        } catch (err) {
          const code = (err as { code?: string })?.code;
          feedback = code === 'USERNAME_TAKEN' ? 'That username is taken. Try another one.' :
            'Could not make a guest account with that username. Try another username or try again.';
          return;
        }
      }
      try {
        // No token, plan state, or expiry is chosen by this form.
        const saved = await api.post<TrialStatus>(TRIAL_ENDPOINT, { tier, emailReminders: canEmail && emailReminders }, statusOptions);
        setResult(saved);
        if (!isConfirmedActive(saved)) {
          feedback = 'Boardly didn’t confirm that the trial is active. Please check your plan and try again.';
          retry();
          return;
        }
        publishTrialChange();
      } catch (err) {
        const e = err as ApiError;
        if (e.status === 409) {
          const existing = await api.get<TrialStatus>(TRIAL_ENDPOINT, statusOptions).catch(() => null);
          if (existing) {
            setResult(existing);
            if (isConfirmedActive(existing)) publishTrialChange();
            return;
          }
        }
        feedback = 'Couldn’t confirm activation. Nothing was charged. You can try again.';
      }
    } finally {
      setTrialAttempt(feedback ? { tier, uid, pending: false, message: feedback } : null);
    }
  }

  return (
    <SettingsSheet open onClose={close} title={`${plan.shortName} free trial`} showCloseButton>
      <form onSubmit={(event) => void activate(event)} className="space-y-4">
        <div className="flex items-center gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
          <PlanSeal tier={hasActiveTrial ? current.trial.tier : tier} size={54} />
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-[var(--text)]">
              {hasActiveTrial ? `${BOARDLY_PLANS[current.trial.tier].shortName} trial is active` : `Try ${plan.shortName} free for ${days} days`}
            </h3>
            <p className="text-sm text-[var(--text-muted)]">
              {hasActiveTrial ? `Ends ${formatPktDateTime(current.trial.expiresAt)}. No charge when it ends.` : 'No payment details. No automatic renewal.'}
            </p>
          </div>
        </div>

        {hasActiveTrial ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold" role="status"><Check size={17} aria-hidden="true" /> Boardly confirmed your trial is active.</p>
            <Link to="/dashboard" className="btn-primary flex min-h-11 items-center justify-center rounded-2xl px-4 py-3 font-semibold" onClick={close}>Go to dashboard</Link>
          </div>
        ) : denied ? (
          <p className="rounded-2xl border border-[var(--border)] p-4 text-sm" role="status">
            {current?.reason === 'existing-plan'
              ? 'You already have a paid Boardly plan. A trial won’t replace it.'
              : 'This account has already used its free trial.'}
          </p>
        ) : (
          <>
            <ul className="space-y-2 text-sm text-[var(--text-muted)]">
              <li className="flex items-start gap-2"><Clock3 size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Your trial starts when Boardly confirms activation and ends automatically.</li>
              <li className="flex items-start gap-2"><Bell size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Get a daily reminder and an expiry notice in Boardly.</li>
              <li className="flex items-start gap-2"><ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> One trial per account. Guests are welcome.</li>
            </ul>
            {(!isSignedIn || isGuest) && (
              <p className="text-xs text-[var(--text-muted)]">
                Guest trials raise eligible practice and PDF limits. Account-only features such as AI Mentors still require a registered account.
              </p>
            )}
            {!isSignedIn && authStatus !== 'loading' && (
              <div className="space-y-2 rounded-2xl border border-[var(--border)] p-4">
                <label className="block text-sm font-semibold" htmlFor={usernameId}>Choose a guest username</label>
                <input
                  id={usernameId} value={name} maxLength={20} required autoComplete="username" disabled={busy}
                  onChange={(event) => setName(event.target.value)}
                  className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--text)]"
                  placeholder="e.g. student_ahmed"
                />
                <p className="text-xs text-[var(--text-muted)]">
                  Starting as a guest creates a Boardly session on this browser. By continuing, you agree to the <Link className="underline" to="/terms">Terms</Link> and <Link className="underline" to="/privacy">Privacy Policy</Link>. Already have an account? <Link className="underline" to={signInPath}>Sign in</Link>.
                </p>
              </div>
            )}
            {canEmail && (
              <label className="flex min-h-11 items-start gap-2 rounded-2xl border border-[var(--border)] p-3 text-sm">
                <input type="checkbox" className="mt-1" checked={emailReminders} disabled={busy} onChange={(event) => setEmailReminders(event.target.checked)} />
                <span>Also email me daily reminders and an end-of-trial notice.
                  {!status?.emailRemindersAvailable && (
                    <span className="mt-1 block text-xs text-[var(--text-muted)]">Email delivery isn’t active yet. In-app notices are included either way.</span>
                  )}
                </span>
              </label>
            )}
            {(error || failed) && (
              <p className="flex items-start gap-2 rounded-2xl border border-[var(--border)] p-3 text-sm" role="alert">
                <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {error || 'Couldn’t check whether your account can start a trial.'}
              </p>
            )}
            {failed && !busy ? (
              <button type="button" className="btn-primary min-h-11 w-full rounded-2xl px-4" onClick={retry}>Check again</button>
            ) : (
              <button type="submit" disabled={busy || checkingAccount} className="btn-primary min-h-11 w-full rounded-2xl px-4 font-semibold disabled:opacity-60">
                {busy ? 'Activating trial…' : checkingAccount ? 'Checking eligibility…' : `Activate ${days}-day free trial`}
              </button>
            )}
          </>
        )}
      </form>
    </SettingsSheet>
  );
}

export function PlanTrialOptions({ onSelect }: { onSelect: (tier: PaidPlanTier) => void }) {
  const { status } = useTrialStatus(true);
  return (
    <section aria-label="Boardly free trials" className="space-y-3 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5">
      <div className="flex items-center gap-2">
        <Sparkles size={19} className="text-[var(--accent)]" aria-hidden="true" />
        <h2 className="text-lg font-bold text-[var(--text)]">Try a Boardly plan</h2>
      </div>
      {isConfirmedActive(status) ? (
        <p className="text-sm text-[var(--text-muted)]" role="status">
          <strong className="text-[var(--text)]">{BOARDLY_PLANS[status.trial.tier].shortName} trial is active.</strong> Ends {formatPktDateTime(status.trial.expiresAt)}.
        </p>
      ) : status && !status.eligible ? (
        <p className="text-sm text-[var(--text-muted)]">
          {status.reason === 'existing-plan' ? 'You already have a paid plan.' : 'This account has already used its free trial.'}
        </p>
      ) : (
        <>
          <p className="text-sm text-[var(--text-muted)]">One free trial per account, including guests. No card and no renewal.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {TRIAL_TIERS.map((tier) => (
              <button key={tier} type="button" aria-label={`Start ${TRIAL_DAYS[tier]}-day ${BOARDLY_PLANS[tier].shortName} trial`} onClick={() => onSelect(tier)} className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border border-[var(--border)] px-3 py-2 text-start hover:bg-[var(--surface-2)]">
                <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]"><PlanSeal tier={tier} size={24} />{BOARDLY_PLANS[tier].shortName}</span>
                <span className="whitespace-nowrap text-xs text-[var(--text-muted)]">{TRIAL_DAYS[tier]} days free</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
