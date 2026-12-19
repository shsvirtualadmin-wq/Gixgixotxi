interface ArenaAggregate {
  uid: string;
  totalScore: number;
  totalQuestions: number;
}

export const ARENA_GLOBAL_LEADERBOARD_SQL: string;
export function isRankableArenaScore(score: unknown, total: unknown): boolean;
export function compareArenaAggregates(a: ArenaAggregate, b: ArenaAggregate): number;
