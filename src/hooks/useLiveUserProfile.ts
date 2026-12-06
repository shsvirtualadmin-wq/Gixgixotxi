import { useEffect, useState } from 'react';
import {
  getCachedPublicProfile,
  requestPublicProfile,
  subscribePublicProfile,
  type PublicProfile,
} from '@/services/publicProfileService';

/**
 * Resolves and subscribes to a user's live public profile (including real current plan & role)
 * using microtask-coalesced batching (zero N+1 queries across feeds, comments, chat, and leaderboards).
 */
export function useLiveUserProfile(uid?: string | null): {
  profile: PublicProfile | null;
  loaded: boolean;
} {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  const shouldFetch = Boolean(cleanUid && cleanUid !== 'anonymous' && !cleanUid.startsWith('guest_'));

  const [state, setState] = useState<{
    uid: string;
    profile: PublicProfile | null;
    loaded: boolean;
  }>(() => {
    if (!shouldFetch) {
      return { uid: cleanUid, profile: null, loaded: true };
    }
    const cached = getCachedPublicProfile(cleanUid);
    return {
      uid: cleanUid,
      profile: cached,
      loaded: cached !== null,
    };
  });

  useEffect(() => {
    if (!shouldFetch) {
      setState({ uid: cleanUid, profile: null, loaded: true });
      return;
    }

    let cancelled = false;
    const cached = getCachedPublicProfile(cleanUid);
    setState({
      uid: cleanUid,
      profile: cached,
      loaded: cached !== null,
    });

    const unsub = subscribePublicProfile(cleanUid, (updated) => {
      if (!cancelled) {
        setState({ uid: cleanUid, profile: updated, loaded: true });
      }
    });

    if (!cached) {
      void requestPublicProfile(cleanUid).then((fetched) => {
        if (!cancelled) {
          setState((prev) => ({
            uid: cleanUid,
            profile: fetched ?? prev.profile,
            loaded: true,
          }));
        }
      });
    }

    return () => {
      cancelled = true;
      unsub();
    };
  }, [cleanUid, shouldFetch]);

  if (state.uid !== cleanUid) {
    const cached = shouldFetch ? getCachedPublicProfile(cleanUid) : null;
    return { profile: cached, loaded: !shouldFetch || cached !== null };
  }

  return { profile: state.profile, loaded: state.loaded };
}

export default useLiveUserProfile;
