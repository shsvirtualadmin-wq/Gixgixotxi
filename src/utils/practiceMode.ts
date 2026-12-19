export type PracticeMode = 'quick' | 'mock' | 'drill';

export function resolvePracticeMode(search: URLSearchParams): {
  mode: PracticeMode;
  openLegacyDrill: boolean;
} {
  const selected = search.get('practiceMode');
  if (selected === 'quick' || selected === 'mock' || selected === 'drill') {
    return { mode: selected, openLegacyDrill: false };
  }

  const openLegacyDrill = Boolean(search.get('subject') || search.get('mode') === 'drill');
  return { mode: openLegacyDrill ? 'drill' : 'quick', openLegacyDrill };
}

export function selectPracticeModeInSearch(search: URLSearchParams, mode: PracticeMode) {
  const next = new URLSearchParams(search);
  next.set('practiceMode', mode);
  return next;
}
