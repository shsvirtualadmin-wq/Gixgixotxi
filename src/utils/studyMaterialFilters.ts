export const ALL_MATERIAL_VALUES = 'all';

export function normalizeMaterialClass(value?: string): string {
  const text = (value || '').trim().replace(/[_-]+/g, ' ');
  const ordinal = /^(?:class |grade )?(9|10|11|12)$/i.exec(text);
  if (ordinal) return `Class ${ordinal[1]}`;
  if (/^(?:1st year|first year|hssc i|hssc 1)$/i.test(text)) return 'Class 11';
  if (/^(?:2nd year|second year|hssc ii|hssc 2)$/i.test(text)) return 'Class 12';
  if (/^o ?levels?$/i.test(text)) return 'O Level';
  if (/^a ?levels?$/i.test(text)) return 'A Level';
  if (/^(?:entry|entrance) tests?$/i.test(text)) return 'Entrance Test';
  return !text || /^all(?: classes)?$/i.test(text) ? ALL_MATERIAL_VALUES : text;
}

export function normalizeMaterialBoard(value?: string): string {
  const text = (value || '').trim().replace(/\s+/g, ' ');
  if (!text || /^all(?: boards)?$/i.test(text)) return ALL_MATERIAL_VALUES;
  if (/^(?:fbise|federal(?: board)?)$/i.test(text)) return 'Federal Board';
  for (const board of ['Punjab', 'Sindh', 'KPK', 'Balochistan', 'Aga Khan']) {
    if (text.toLowerCase() === board.toLowerCase() || text.toLowerCase() === `${board.toLowerCase()} board`) return `${board} Board`;
  }
  if (/^cambridge$/i.test(text)) return 'Cambridge';
  if (/^mdcat\s*\/\s*ecat$/i.test(text)) return 'MDCAT / ECAT';
  return text;
}

export function listMaterialFilterValues(values: string[]): string[] {
  const unique = new Map<string, string>();
  for (const value of values) {
    if (value !== ALL_MATERIAL_VALUES && !unique.has(value.toLowerCase())) unique.set(value.toLowerCase(), value);
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export function matchesMaterialFilter(actual: string, selected: string): boolean {
  return selected === ALL_MATERIAL_VALUES || actual.toLowerCase() === selected.toLowerCase();
}
