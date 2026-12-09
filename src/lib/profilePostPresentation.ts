interface PostingNameProfile {
  display_name?: string | null;
  displayName?: string | null;
  nickname?: string | null;
}

export function postingName(profile: PostingNameProfile | null | undefined, accountDisplayName?: string | null): string {
  for (const name of [profile?.display_name, profile?.displayName, profile?.nickname, accountDisplayName]) {
    if (typeof name === 'string' && name.trim()) return name.trim();
  }
  return 'Student';
}

export function profilePostTags(tags: unknown, storedTags: unknown): string[] {
  let raw = tags ?? storedTags;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x: unknown) => typeof x === 'string' && x.trim() ? [x.trim()] : []);
}
