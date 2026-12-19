export type CustomizeSubSectionId =
  | 'customize'
  | 'customize-study-tools'
  | 'customize-memory'
  | 'customize-mentor-style'
  | 'customize-study-calendar'
  | 'customize-reminders'
  | 'customize-notes-files'
  | 'customize-target-test'
  | 'customize-region-board'
  | 'customize-weak-topics'
  | 'customize-saved-questions'
  | 'customize-achievements'
  | 'customize-study-buddy';

export const CUSTOMIZE_HUB_SECTIONS: ReadonlySet<string> = new Set<CustomizeSubSectionId>([
  'customize',
  'customize-study-tools',
  'customize-memory',
  'customize-mentor-style',
  'customize-study-calendar',
  'customize-reminders',
  'customize-notes-files',
  'customize-target-test',
  'customize-region-board',
  'customize-weak-topics',
  'customize-saved-questions',
  'customize-achievements',
  'customize-study-buddy',
]);

export function isCustomizeHubSection(section: string): section is CustomizeSubSectionId {
  return CUSTOMIZE_HUB_SECTIONS.has(section);
}
