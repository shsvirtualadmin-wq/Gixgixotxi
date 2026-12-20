export const BANK_CAROUSEL_TAP_HOLD_MS = 4500;
const GLIDE_PX_PER_MS = .044;

/** Reflect at the actual scroll edges instead of jumping back to the first card. */
export function advanceBankCarousel(
  offset: number,
  direction: 1 | -1,
  max: number,
  elapsedMs: number,
): { offset: number; direction: 1 | -1 } {
  if (max < 1) return { offset: 0, direction: 1 };
  const current = Math.max(0, Math.min(max, offset));
  const distance = Math.min(max, Math.max(0, Math.min(40, elapsedMs)) * GLIDE_PX_PER_MS);
  const next = current + distance * direction;
  if (next >= max) return { offset: 2 * max - next, direction: -1 };
  if (next <= 0) return { offset: -next, direction: 1 };
  return { offset: next, direction };
}
