export const profileLevels = [
  { level: 1, name: 'Starter', asset: 'starter', mcqs: 0, posts: 0 },
  { level: 2, name: 'Explorer', asset: 'explorer', mcqs: 20, posts: 1 },
  { level: 3, name: 'Learner', asset: 'learner', mcqs: 60, posts: 2 },
  { level: 4, name: 'Contributor', asset: 'contributor', mcqs: 120, posts: 4 },
  { level: 5, name: 'Scholar', asset: 'scholar', mcqs: 220, posts: 7 },
  { level: 6, name: 'Achiever', asset: 'achiever', mcqs: 360, posts: 11 },
  { level: 7, name: 'Expert', asset: 'expert', mcqs: 550, posts: 16 },
  { level: 8, name: 'Boardly Elite', asset: 'boardly-elite', mcqs: 800, posts: 22 },
] as const;

export type ProfileLevel = (typeof profileLevels)[number];

export function profileLevelForCounts(solved: number, posts: number): ProfileLevel {
  for (let i = profileLevels.length - 1; i > 0; i--) {
    const level = profileLevels[i];
    if (solved >= level.mcqs && posts >= level.posts) return level;
  }
  return profileLevels[0];
}

export const profileLevelMaxAnswers = 256;
export type ProfileLevelAnswer = { id: string; picked: string };
export type ProfileLevelBank = 'university' | 'practice';
export type ProfileLevelSummary = {
  level: number;
  solved?: number;
  posts?: number;
};
