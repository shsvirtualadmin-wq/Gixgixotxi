import { STORY_SQL } from './storyLifetime';

export const STUDY_MATERIAL_FEED_TAB = 'material';
export const STUDY_MATERIAL_TYPES = [
  'notes', 'past_paper', 'solved_paper', 'formula_sheet', 'resource_link',
] as const;

const materialTypes = new Set<string>(STUDY_MATERIAL_TYPES);

export function isStudyMaterialPost(post: {
  type?: string | null;
  subject?: string | null;
  tags?: string[];
}): boolean {
  return materialTypes.has(post.type || '') &&
    post.subject?.trim().toLowerCase() !== 'news' &&
    !post.tags?.includes('commons-story');
}

/** Apply before LIMIT so a burst of News cannot crowd out study resources. */
export function buildStudyMaterialFeedPredicate(
  hasColumn: (column: string) => boolean
): string {
  if (!hasColumn('type') || !hasColumn('subject')) return '1 = 0';
  return [
    `type IN (${STUDY_MATERIAL_TYPES.map((type) => `'${type}'`).join(', ')})`,
    "LOWER(TRIM(COALESCE(subject, ''))) <> 'news'",
    ...(hasColumn('tags_json') ? [`NOT ${STORY_SQL}`] : []),
  ].join(' AND ');
}
