/** Shared official score bounds for admission aggregates and saved study goals.
 * These are score scales, not raw adaptive SAT question counts. */
export const MDCAT_SCORE = { min: 0, max: 180, step: 1 } as const;
export const SAT_SCORE = { min: 400, max: 1600, step: 10 } as const;

export type ScoreBounds = Readonly<{ min: number; max: number; step: number }>;

export function isValidDiscreteScore(score: number, bounds: ScoreBounds): boolean {
  return Number.isFinite(score) && score >= bounds.min && score <= bounds.max &&
    Math.abs((score - bounds.min) / bounds.step - Math.round((score - bounds.min) / bounds.step)) < 1e-8;
}

/** Round upwards to an achievable goal, rather than recommend a lower score. */
export function achievableTarget(score: number, bounds: ScoreBounds): number {
  return Math.max(bounds.min, bounds.min + Math.ceil((score - bounds.min) / bounds.step - 1e-8) * bounds.step);
}

/** Normalize saved or manually edited target scores to the accepted official range. */
export function boundedTarget(score: number, bounds: ScoreBounds, fallback: number): number {
  return Math.min(bounds.max, achievableTarget(Number.isFinite(score) ? score : fallback, bounds));
}
