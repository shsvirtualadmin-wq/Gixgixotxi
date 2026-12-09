import { BOARDLY_PLANS, type PlanTier } from './planTier';

export const FORMULA_PDF_WINDOW_MS = 60 * 60 * 1000;

export function formulaPdfQuotaStatus(planTier: PlanTier, timestamps: number[], nowMs: number) {
  const limit = BOARDLY_PLANS[planTier].limits.pdfDownloadsPerHour;
  const used = timestamps.length;
  const left = Math.max(0, limit - used);
  // If a plan was downgraded within the hour, several older downloads may
  // have to expire before another slot is available.
  const nextTimestamp = limit > 0 && left === 0 ? timestamps[used - limit] : undefined;
  const nextInMin = nextTimestamp === undefined
    ? 0
    : Math.max(1, Math.ceil((nextTimestamp + FORMULA_PDF_WINDOW_MS - nowMs) / 60_000));

  return { planTier, limit, used, left, nextInMin, timestamps, windowMs: FORMULA_PDF_WINDOW_MS };
}
