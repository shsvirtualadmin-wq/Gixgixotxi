import { BOARDLY_PLANS } from '../../src/lib/planTier';

export const TRIAL_NOTICE_PREFIX = 'boardly_trial_';
export const TRIAL_DAY_MS = 86_400_000;
export const TRIAL_EMAIL_RETRY_WINDOW_MS = 23 * 3_600_000;
export type TrialNoticeKind = 'daily' | 'expired';

export type TrialNoticeSource = {
  uid: string;
  tier: 'max' | 'pro' | 'plus';
  started_at: number;
  expires_at: number;
};

export type TrialNotice = {
  id: string;
  kind: TrialNoticeKind;
  subject: string;
  title: string;
  message: string;
  dueAt: number;
};

const expiryFormat = new Intl.DateTimeFormat('en-PK', {
  timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short',
});

export function getDueTrialNotices(trial: TrialNoticeSource, now: number): TrialNotice[] {
  const { uid, tier, started_at: start, expires_at: end } = trial;
  const plan = BOARDLY_PLANS[tier]?.shortName;
  if (!plan || !uid || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      end <= start || end - start > 14 * TRIAL_DAY_MS || now < start) return [];
  const expiry = expiryFormat.format(end) + ' PKT';
  const notices: TrialNotice[] = [];
  for (let n = 1; start + n * TRIAL_DAY_MS < end && start + n * TRIAL_DAY_MS <= now; n++) {
    notices.push({
      id: `${TRIAL_NOTICE_PREFIX}${uid}:${start}:day-${n}`,
      kind: 'daily',
      title: `Your Boardly ${plan} trial is active`,
      subject: `Your Boardly ${plan} trial is active`,
      message: `Your trial ends on ${expiry}. No payment will be taken when it ends.`,
      dueAt: start + n * TRIAL_DAY_MS,
    });
  }
  if (end <= now) notices.push({
    id: `${TRIAL_NOTICE_PREFIX}${uid}:${start}:expired`,
    kind: 'expired',
    title: `Your Boardly ${plan} trial ended`,
    subject: `Your Boardly ${plan} trial ended`,
    message: `Your trial access ended on ${expiry}. You were not charged for the trial. To continue with paid features, choose a plan when you're ready.`,
    dueAt: end,
  });
  return notices;
}

// Only the latest currently meaningful message can be sent by email.
// No catch-up bundle after a pause and no "active" emails after expiry.
export function latestTrialEmail(trial: TrialNoticeSource, now: number): TrialNotice | null {
  const current = getDueTrialNotices(trial, now).at(-1);
  return current && now - current.dueAt < TRIAL_EMAIL_RETRY_WINDOW_MS ? current : null;
}
