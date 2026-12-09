export function publicChapterSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function publicChapterPosition(chapters: readonly string[], slug: string): number {
  // Recognize legacy "...-and-..." and punctuation-stripped URLs, but never guess
  // a chapter from a partial string such as "electro".
  const key = publicChapterSlug(slug);
  const exact = chapters.findIndex((name) => publicChapterSlug(name) === key);
  if (exact >= 0) return exact;
  return chapters.findIndex((name) =>
    [publicChapterSlug(name.replace(/&/g, 'and')), publicChapterSlug(name.replace(/[&/\\#,+()$~%.'":*?<>{}]/g, ''))].includes(key)
  );
}
