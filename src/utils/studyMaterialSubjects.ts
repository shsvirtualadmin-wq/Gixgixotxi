const categories = [
  ['mathematics', 'Mathematics', 'math', 'maths'],
  ['physics', 'Physics', 'phy'],
  ['chemistry', 'Chemistry', 'chem'],
  ['biology', 'Biology', 'bio'],
  ['computer-science', 'Computer Science', 'computer', 'cs', 'computing'],
  ['english', 'English', 'eng'],
  ['urdu', 'Urdu'],
  ['islamiat', 'Islamiat', 'islamiyat', 'islamic studies'],
  ['pakistan-studies', 'Pakistan Studies', 'pak studies', 'pak study', 'pakstudy'],
  ['accounting', 'Accounting', 'accountancy'],
  ['economics', 'Economics', 'econ'],
] as const;

export const STUDY_MATERIAL_SUBJECTS = categories.map(([slug, name]) => ({
  slug, name, shortName: slug === 'pakistan-studies' ? 'Pak Studies' : name,
}));

const normalize = (input?: string | null) =>
  (input || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const aliases = new Map<string, string>(categories.flatMap(([slug, ...names]) =>
  [slug, ...names].map((name): [string, string] => [normalize(name), slug])
));

export function getStudyMaterialSubjectSlug(value?: string | null): string | null {
  return aliases.get(normalize(value)) ?? null;
}

export function classifyStudyMaterialSubject(item: {
  subject?: string | null; title?: string | null; tags?: readonly string[];
}): string | null {
  const stored = getStudyMaterialSubjectSlug(item.subject);
  if (stored) return stored;
  // Legacy uncategorized posts can have an exact subject tag or a named subject in the title.
  // Vague chapter words and partial matches (e.g. "bio" in "biography") are not subject data.
  const title = ` ${normalize(item.title)} `;
  const matches = new Set(
    categories.filter(([, name]) => title.includes(` ${normalize(name)} `)).map(([slug]): string => slug)
  );
  for (const tag of item.tags ?? []) {
    const slug = getStudyMaterialSubjectSlug(tag);
    if (slug) matches.add(slug);
  }
  return matches.size === 1 ? [...matches][0] : null;
}

export function getStudyMaterialSubjectLabel(item: Parameters<typeof classifyStudyMaterialSubject>[0]): string {
  const slug = classifyStudyMaterialSubject(item);
  return STUDY_MATERIAL_SUBJECTS.find((subject) => subject.slug === slug)?.name || item.subject?.trim() || 'General';
}
