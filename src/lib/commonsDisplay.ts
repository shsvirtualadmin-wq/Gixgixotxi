import { COMMONS_POST_TYPES, type CommonsPostType } from '../types/commons';

export function commonsViewerFlag(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : undefined;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return undefined;
}

export function commonsCommentText(...fields: unknown[]): string {
  return fields.find((value): value is string => typeof value === 'string' && value.trim() !== '') ?? '';
}

export function commonsPostBadge(type: string, isNews: boolean): string {
  // Preserve display labels for old records without exposing legacy types in the composer.
  if (type === 'doubt') return 'Doubt';
  if (type === 'past_paper') return 'Past Paper';
  if (type === 'formula_sheet') return 'Formulas';
  if (type === 'study_tip') return 'Study Tip';
  if (isNews) return 'News';
  return Object.hasOwn(COMMONS_POST_TYPES, type)
    ? COMMONS_POST_TYPES[type as CommonsPostType].badgeLabel
    : 'Notes';
}
