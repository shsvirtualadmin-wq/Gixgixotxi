export const STORY_LIFETIME = 24 * 60 * 60 * 1000;

type StorySource = {
  type?: string;
  tags?: string[];
  createdAt: unknown;
  isHidden?: boolean;
};

export function storyExpiresAt(post: StorySource): number {
  const value = post.createdAt;
  const start = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(start) ? start + STORY_LIFETIME : 0;
}

export function isStoryPost(post: StorySource): boolean {
  return post.type === 'story' || !!post.tags?.includes('commons-story');
}

export function isLiveStory(post: StorySource, now: number): boolean {
  return !post.isHidden && isStoryPost(post) && storyExpiresAt(post) > now;
}

// Only explicit stories expire. Ordinary formula sheets and user hashtags are permanent.
export const STORY_SQL = `(COALESCE(type, '') = 'story' OR instr(COALESCE(tags_json, ''), '"commons-story"') > 0)`;
