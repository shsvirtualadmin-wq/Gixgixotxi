import { auth } from '@/lib/firebase';
import {
  profileLevelMaxAnswers, type ProfileLevelAnswer, type ProfileLevelBank, type ProfileLevelSummary,
} from '@/lib/profileLevels';

export const profileLevelUpdated = 'boardly-profile-level-updated';

// Never persist private progress to disk. A warm revisit of the same signed-in
// profile can render it immediately while the server refreshes it.
let ownProgress: { uid: string; info: ProfileLevelSummary; fetchedAt: number } | null = null;
export function getCachedOwnProfileLevel(uid: string): ProfileLevelSummary | null {
  if (auth.currentUser?.uid !== uid || ownProgress?.uid !== uid) return null;
  return Date.now() - ownProgress.fetchedAt < 5 * 60_000 ? ownProgress.info : null;
}

export async function fetchProfileLevel(uid: string, own: boolean, signal: AbortSignal): Promise<ProfileLevelSummary> {
  const token = own && auth.currentUser?.uid === uid ? await auth.currentUser.getIdToken() : null;
  if (own && !token) throw new Error('Sign in to see level progress');
  const res = await fetch(own ? '/api/profile-level' : `/api/profile-level?uid=${encodeURIComponent(uid)}`, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Level progress unavailable');
  const data = await res.json();
  if (!data.ok || !Number.isInteger(data.level) || data.level < 1 || data.level > 8 ||
      (own && (!Number.isSafeInteger(data.solved) || data.solved < 0 ||
        !Number.isSafeInteger(data.posts) || data.posts < 0))) throw new Error('Invalid level');
  const info = { level: data.level, ...(own ? { solved: data.solved, posts: data.posts } : {}) };
  if (own && !signal.aborted && auth.currentUser?.uid === uid) ownProgress = { uid, info, fetchedAt: Date.now() };
  return info;
}

export async function recordProfileLevelAnswers(
  uid: string | undefined,
  bank: ProfileLevelBank,
  answers: readonly ProfileLevelAnswer[],
): Promise<void> {
  const me = auth.currentUser;
  if (!uid || me?.uid !== uid || me.isAnonymous || uid.startsWith('guest_')) return;
  const filtered = answers.filter(({id, picked}) => /^[A-Za-z0-9_.:-]{1,160}$/.test(id) && picked && picked.length <= 1500);
  if (!filtered.length) return;
  try {
    const token = await me.getIdToken();
    if (auth.currentUser?.uid !== uid) return;
    for (let i = 0; i < filtered.length; i += profileLevelMaxAnswers) {
      const body = JSON.stringify({ bank, answers: filtered.slice(i, i + profileLevelMaxAnswers) });
      const size = new TextEncoder().encode(body).byteLength;
      if (size > 128 * 1024) {
        const part = filtered.slice(i, i + profileLevelMaxAnswers);
        const middle = Math.ceil(part.length / 2);
        await recordProfileLevelAnswers(uid, bank, part.slice(0,middle));
        await recordProfileLevelAnswers(uid, bank, part.slice(middle));
        continue;
      }
      const request: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body,
        keepalive: size <= 48 * 1024,
      };
      const res = await fetch('/api/profile-level', request)
        .catch(() => fetch('/api/profile-level', { ...request, keepalive: false }));
      // One non-keepalive retry can overcome a browser exhausted keepalive quota;
      // the ledger is idempotent, so duplicate sends are safe.
      if (!res.ok) return;
    }
    window.dispatchEvent(new Event(profileLevelUpdated));
  } catch {
    // The core test submission must not fail because its optional badge sync failed.
  }
}


export async function checkProfileLevelAward(uid = auth.currentUser?.uid): Promise<void> {
  const me = auth.currentUser;
  if (!uid || me?.uid !== uid || me.isAnonymous || uid.startsWith('guest_')) return;
  try {
    const token = await me.getIdToken();
    if (auth.currentUser?.uid !== uid) return;
    const res = await fetch('/api/profile-level', {
      method:'POST', keepalive:true,
      headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
      body: JSON.stringify({ checkAward:true }),
    });
    if (res.ok) window.dispatchEvent(new Event(profileLevelUpdated));
  } catch {
    // Do not block posts on badge acknowledgement.
  }
}
