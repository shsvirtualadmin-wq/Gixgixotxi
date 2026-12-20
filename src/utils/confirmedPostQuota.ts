import { buildDailyPostQuotaStatus, getDailyPostWindow, type DailyPostQuotaStatus } from '../config/postLimits';

export type ConfirmedPostQuota = Pick<DailyPostQuotaStatus, 'plan' | 'usedToday' | 'dateKey'>;

export function readConfirmedPostQuota(value: Partial<DailyPostQuotaStatus> | null | undefined, nowMs = Date.now()): ConfirmedPostQuota | null {
  if (!value || !value.plan || !['free', 'pro', 'plus', 'max'].includes(value.plan) ||
      typeof value.usedToday !== 'number' || !Number.isSafeInteger(value.usedToday) || value.usedToday < 0 ||
      value.dateKey !== getDailyPostWindow(nowMs).dateKey) return null;
  return { plan: value.plan, usedToday: value.usedToday, dateKey: value.dateKey };
}

export function quotaForAccount(
  snapshot: (ConfirmedPostQuota & { uid: string }) | null,
  uid: string | null,
  nowMs: number,
): DailyPostQuotaStatus | null {
  if (!uid || snapshot?.uid !== uid) return null;
  const confirmed = readConfirmedPostQuota(snapshot, nowMs);
  return confirmed ? buildDailyPostQuotaStatus({ ...confirmed, nowMs }) : null;
}
