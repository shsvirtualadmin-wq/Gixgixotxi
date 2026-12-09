// One-time migration: removing the old local lock must not reveal an existing signed-in screen.
const deviceLockKey = (uid: string) => `boardly_device_unlock_v1_${uid}`;
type LocalDeviceStorage = Pick<Storage, 'getItem' | 'removeItem'>;

export function hasRetiredDeviceLock(uid: string, storage: LocalDeviceStorage): boolean {
  try {
    const raw = storage.getItem(deviceLockKey(uid));
    if (!raw) return false;
    const lock = JSON.parse(raw) as { enabled?: boolean; credentialId?: string } | null;
    return lock?.enabled === true && typeof lock.credentialId === 'string' && lock.credentialId.length > 0;
  } catch {
    return false;
  }
}

export async function retireDeviceLockSession(
  uid: string,
  storage: LocalDeviceStorage,
  signOutCurrentBrowser: () => Promise<void>
): Promise<void> {
  await signOutCurrentBrowser();
  try {
    storage.removeItem(deviceLockKey(uid));
  } catch {
    // Successful sign-out is sufficient; storage restrictions need not prevent it.
  }
}
