export type PrivateProfileState =
  | { kind: 'restoring' }
  | { kind: 'sign-in' }
  | { kind: 'ready'; uid: string };

/** A private profile needs the current session's UID, not a cached UI sign-in flag. */
export function resolvePrivateProfileState(
  authStatus: 'loading' | 'authenticated' | 'unauthenticated',
  userUid: string | null | undefined,
  profileLoading: boolean,
): PrivateProfileState {
  if (authStatus === 'loading' || (!userUid && profileLoading)) return { kind: 'restoring' };
  if (authStatus !== 'authenticated' || !userUid) return { kind: 'sign-in' };
  return { kind: 'ready', uid: userUid };
}
