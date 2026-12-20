export const BANK_CAROUSEL_DWELL_MS = 6500;

/** Bounce at real scroll edges, skipping cards that share the same clamped snap. */
export function nextBankCarouselSnap(
  positions: readonly number[],
  current: number,
  direction: 1 | -1,
): { index: number; direction: 1 | -1 } | null {
  const origin = positions[current];
  if (origin === undefined) return null;
  const nearestInDirection = (step: 1 | -1) => {
    for (let index = current + step; index >= 0 && index < positions.length; index += step) {
      if (Math.abs(positions[index] - origin) >= 1) return { index, direction: step };
    }
    return null;
  };
  return nearestInDirection(direction) ?? nearestInDirection(direction === 1 ? -1 : 1);
}
