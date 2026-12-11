import { useEffect, useId, useState, useSyncExternalStore, type CSSProperties, type FormEvent } from 'react';
import { Bell, Check, CircleAlert, Clock3, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SettingsSheet } from '@/components/settings/SettingsSheet';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { useAuth } from '@/contexts/AuthContext';
import { api, getBearerToken, type ApiError } from '@/lib/api';
import { BOARDLY_PLANS, type PaidPlanTier, type PlanTier } from '@/lib/planTier';
import { formatPktDateTime } from '@/utils/grandLineSchedule';
import { validateUsernameFormat } from '@/utils/usernameValidation';

export const TRIAL_DAYS: Record<PaidPlanTier, number> = { pro: 14, plus: 14, max: 7 };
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
  reason: 'eligible' | 'already-used' | 'existing-plan' | 'previously-paid';
  effectiveTier: PlanTier;
  serverNowMs?: number;
  entitlementExpiresAtMs?: number | null;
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

const statusReads = new Map<string, Promise<TrialStatus>>();
const supportCodes: Record<string, string> = {
  TRIAL_SESSION_UNVERIFIED:'T01',
  TRIAL_PROFILE_UNAVAILABLE:'T02',
  TRIAL_PAYMENT_HISTORY_UNAVAILABLE:'T03',
  TRIAL_ACTIVATION_HISTORY_UNAVAILABLE:'T04',
  TRIAL_PLAN_STORE_UNAVAILABLE:'T05',
};
function getTrialStatus(uid: string, isGuest: boolean) {
  const pending = statusReads.get(uid);
  if (pending) return pending;
  const read = api.get<TrialStatus>(TRIAL_ENDPOINT, statusOptions).catch(async (error: ApiError) => {
    if (error.code !== 'TRIAL_SESSION_UNVERIFIED' || isGuest) throw error;
    const token = await getBearerToken(true);
    if (!token || token.startsWith('guest_')) throw error;
    return api.get<TrialStatus>(TRIAL_ENDPOINT, { ...statusOptions, headers: {Authorization:'Bearer ' + token} });
  }).finally(() => { statusReads.delete(uid); });
  statusReads.set(uid, read);
  return read;
}

export function useTrialStatus(enabled = true) {
  const { user, authStatus, isGuest } = useAuth();
  const uid = user?.uid;
  const [snapshot, setSnapshot] = useState<{ uid: string; data: TrialStatus } | null>(null);
  const [failure, setFailure] = useState<{ uid: string; code?: string } | null>(null);
  const [check, setCheck] = useState(0);
  useEffect(() => {
    if (!enabled || !uid || authStatus !== 'authenticated') return;
    let current = true;
    let expires: number | undefined;
    const update = () => {
      setFailure(null);
      void getTrialStatus(uid, isGuest).then((data) => {
        if (!current) return;
        setSnapshot({ uid, data });
        window.clearTimeout(expires);
        const serverNow = data.serverNowMs ?? Date.now();
        const nextExpiry = Math.min(...[data.trial?.active ? data.trial.expiresAt : null, data.entitlementExpiresAtMs]
          .filter((end): end is number => typeof end === 'number' && end > serverNow));
        if (Number.isFinite(nextExpiry)) expires = window.setTimeout(update, Math.min(nextExpiry - serverNow + 250, 2_147_000_000));
      }).catch((error: ApiError) => {
        if (current) setFailure({uid, code: error?.code});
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
  }, [enabled, uid, check, authStatus, isGuest]);
  const status = snapshot?.uid === uid ? snapshot?.data ?? null : null;
  const failed = Boolean(uid && failure?.uid === uid);
  const supportCode = failed && failure?.code ? supportCodes[failure.code] ?? null : null;
  return {
    status,
    failed,
    supportCode,
    offerTrial: authStatus === 'unauthenticated' || Boolean(!failed && status?.eligible),
    checking: authStatus === 'loading' || Boolean(uid && !status && !failed),
    retry: () => { setFailure(null); setCheck((count) => count + 1); },
  };
}

function publishTrialChange() {
  window.dispatchEvent(new Event('boardly:plan-trial-changed'));
  window.dispatchEvent(new Event('boardly:plan-refresh'));
}

export function TrialStartSheet({ tier, onClose }: { tier: PaidPlanTier; onClose: () => void }) {
  const { user, isGuest, authStatus, signInAsGuest } = useAuth();
  const { status, failed, retry, supportCode } = useTrialStatus(true);
  const [name, setName] = useState('');
  const [contactEmail, setContactEmail] = useState(user?.emailVerified ? user.email ?? '' : '');
  const [phone, setPhone] = useState('');
  const emailId = useId();
  const phoneId = useId();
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
  const canEmail = Boolean(isSignedIn && !isGuest && user?.emailVerified && status?.emailRemindersAvailable &&
    user.email?.toLowerCase() === contactEmail.trim().toLowerCase());
  const contactClass = 'min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base text-[var(--text)]';
  const email = contactEmail.trim();
  const contactPhone = phone.trim();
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
    if (!email || !contactPhone) return;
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
        const saved = await api.post<TrialStatus>(TRIAL_ENDPOINT, { tier, email, phone: contactPhone, emailReminders: canEmail && emailReminders }, statusOptions);
        setResult(saved);
        if (!isConfirmedActive(saved)) {
          feedback = 'Boardly didn’t confirm that the trial is active. Please check your plan and try again.';
          retry();
          return;
        }
        publishTrialChange();
      } catch (err) {
        const e = err as ApiError;
        if (e.code === 'TRIAL_CONTACT_ALREADY_USED') {
          feedback = 'These verified contact details aren’t eligible for another free trial. Your account is still active.';
          return;
        }
        if (e.code === 'TRIAL_CONTACT_VERIFICATION_REQUIRED' || e.code === 'TRIAL_CONTACT_MISMATCH') {
          feedback = 'A free trial requires the verified email and mobile number on your Boardly account.';
          return;
        }
        if (e.status === 409) {
          const existing = await api.get<TrialStatus>(TRIAL_ENDPOINT, statusOptions).catch(() => null);
          if (existing) {
            setResult(existing);
            if (isConfirmedActive(existing)) publishTrialChange();
            return;
          }
        }
        feedback = e.status === 400 && e.data?.field === 'phone'
          ? 'Enter a valid phone number, including your country code if outside Pakistan.'
          : e.status === 400 && e.data?.field === 'email'
            ? 'Enter a valid email address.'
            : 'Couldn’t confirm activation. Nothing was charged. You can try again.';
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
              : current?.reason === 'previously-paid'
                ? 'Free trials are only for people who have never subscribed to a paid Boardly plan.'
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
            {!failed && !checkingAccount && (
              <div className="space-y-3 rounded-2xl border border-[var(--border)] p-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold" htmlFor={emailId}>Email address</label>
                  <input id={emailId} type="email" autoComplete="email" required maxLength={254} disabled={busy}
                    value={contactEmail} onChange={(event) => {
                      setContactEmail(event.target.value);
                      setEmailReminders(false);
                    }} className={contactClass} />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold" htmlFor={phoneId}>Phone number</label>
                  <input id={phoneId} type="tel" autoComplete="tel" required maxLength={32} disabled={busy}
                    value={phone} onChange={(event) => setPhone(event.target.value)}
                    className={contactClass} placeholder="03XX XXXXXXX or +country code" />
                </div>
                <p className="text-xs text-[var(--text-muted)]">Both are required to activate your trial. No card or payment is needed.</p>
              </div>
            )}
            {canEmail && (
              <label className="flex min-h-11 items-start gap-2 rounded-2xl border border-[var(--border)] p-3 text-sm">
                <input type="checkbox" className="mt-1" checked={emailReminders} disabled={busy} onChange={(event) => setEmailReminders(event.target.checked)} />
                <span>Also email me daily reminders and an end-of-trial notice.
                </span>
              </label>
            )}
            {(error || failed) && (
              <p className="flex items-start gap-2 rounded-2xl border border-[var(--border)] p-3 text-sm" role="alert">
                <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {error || (supportCode === 'T01' ? 'Your sign-in couldn’t be verified. Try signing in again.' : 'Couldn’t check whether your account can start a trial.')}
                {failed && supportCode && <span className="text-xs text-[var(--text-muted)]">({supportCode})</span>}
              </p>
            )}
            {failed && !busy ? (
              <button type="button" className="btn-primary min-h-11 w-full rounded-2xl px-4" onClick={retry}>Check again</button>
            ) : (
              <button type="submit" disabled={busy || checkingAccount || !email || !contactPhone} className="btn-primary min-h-11 w-full rounded-2xl px-4 font-semibold disabled:opacity-60">
                {busy ? 'Activating trial…' : checkingAccount ? 'Checking eligibility…' : `Activate ${days}-day free trial`}
              </button>
            )}
          </>
        )}
      </form>
    </SettingsSheet>
  );
}

export function PlanTrialCardAction({
  tier, onSelect, style, checkOnly = false, checking = false,
}: {
  tier: PaidPlanTier;
  onSelect: (tier: PaidPlanTier) => void;
  style?: CSSProperties;
  checkOnly?: boolean;
  checking?: boolean;
}) {
  const plan = BOARDLY_PLANS[tier];
  const days = TRIAL_DAYS[tier];
  return (
    <button type="button" disabled={checking} aria-busy={checking} onClick={() => onSelect(tier)}
      className="flex min-h-[48px] w-full items-center justify-center rounded-[14px] px-3 text-[15px] font-bold text-white transition-opacity hover:opacity-95 disabled:opacity-70"
      style={style}>
      {checking ? 'Checking trial eligibility…' : checkOnly ? 'Check trial eligibility' : `Try ${plan.shortName} free for ${days} days`}
    </button>
  );
}
