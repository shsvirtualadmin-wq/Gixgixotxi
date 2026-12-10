export type FollowDirection = 'followers' | 'following';

export async function loadProfileFollowCounts(
  load: (direction: FollowDirection) => Promise<number>,
  publish: (direction: FollowDirection, count: number) => void,
): Promise<{ followersCount: number; followingCount: number }> {
  const read = async (direction: FollowDirection) => {
    const count = await load(direction);
    publish(direction, count);
    return count;
  };
  // Keep the other direction alive even if one fails.
  const [followers, following] = await Promise.allSettled([read('followers'), read('following')]);
  if (followers.status === 'rejected') throw followers.reason;
  if (following.status === 'rejected') throw following.reason;
  return { followersCount: followers.value, followingCount: following.value };
}
