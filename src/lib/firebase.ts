import { initializeApp, getApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
} from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import {
  TARGET_PROJECT_ID,
  TARGET_DATABASE_ID,
  TARGET_AUTH_DOMAIN,
  TARGET_API_KEY,
  TARGET_STORAGE_BUCKET,
  TARGET_MESSAGING_SENDER_ID,
  TARGET_APP_ID,
  firebaseConfig,
} from './firebaseConfig';

export {
  TARGET_PROJECT_ID,
  TARGET_DATABASE_ID,
  TARGET_AUTH_DOMAIN,
  TARGET_API_KEY,
  TARGET_STORAGE_BUCKET,
  TARGET_MESSAGING_SENDER_ID,
  TARGET_APP_ID,
  firebaseConfig,
};

// Log fatal Firestore errors (e.g. quota exhaustion, permission denied) so issues are diagnosable
try {
  setLogLevel('error');
} catch {
  // Ignore if Firestore logger cannot be configured
}

// Single shared Firebase App instance used by both Auth and Firestore
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
export const functions = getFunctions(app);

function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    // Accessing window.top throws SecurityError in cross-origin iframes
    return true;
  }
}

// Initialize Firestore with auto-detected transport (fast WebChannel streaming with automatic
// buffering-proxy fallback to long-polling). Use IndexedDB multi-tab cache in top-level browser
// windows, and memory cache in embedded/cross-origin iframes to avoid IndexedDB primary-lease
// contention and storage-partitioning stalls on reload.
export const db = (() => {
  const canUsePersistentCache =
    typeof window !== 'undefined' &&
    typeof indexedDB !== 'undefined' &&
    !isEmbeddedIframe();

  const baseSettings = {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true,
  };

  if (canUsePersistentCache) {
    try {
      return initializeFirestore(
        app,
        {
          ...baseSettings,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        } as unknown as Parameters<typeof initializeFirestore>[1],
        TARGET_DATABASE_ID
      );
    } catch {
      // Fall through to memoryLocalCache below
    }
  }

  try {
    return initializeFirestore(
      app,
      {
        ...baseSettings,
        localCache: memoryLocalCache(),
      } as unknown as Parameters<typeof initializeFirestore>[1],
      TARGET_DATABASE_ID
    );
  } catch (err) {
    console.warn('[Firebase] initializeFirestore failed, falling back to getFirestore:', err);
    return TARGET_DATABASE_ID === '(default)'
      ? getFirestore(app)
      : getFirestore(app, TARGET_DATABASE_ID);
  }
})();

if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
  console.log(`USING DATABASE: ${TARGET_DATABASE_ID}`);

  if (typeof window !== 'undefined') {
    const authProj = auth.app.options.projectId;
    const dbProj = db.app.options.projectId;
    const authDomain = auth.app.options.authDomain;
    const origin = window.location.origin;

    console.log(
      `%c[Firebase Runtime Config] authDomain: ${authDomain} | projectId: ${authProj} | databaseId: ${TARGET_DATABASE_ID} | origin: ${origin}`,
      'background: #0f172a; color: #38bdf8; font-size: 13px; font-weight: bold; padding: 4px 8px; border-radius: 4px;'
    );

    if (authDomain === 'auth.boardly.cfd') {
      console.log(
        `%c[Auth Domain Verified] authDomain is verified as: ${authDomain}`,
        'color: #10b981; font-weight: bold;'
      );
    } else {
      console.warn(
        `%c[Auth Domain Alert] authDomain is "${authDomain}" (expected: auth.boardly.cfd)`,
        'color: #f59e0b; font-weight: bold;'
      );
    }

    if (authProj !== dbProj) {
      console.error(
        `%c[FIREBASE CONFIG MISMATCH] auth projectId (${authProj}) !== db projectId (${dbProj})`,
        'background: #7f1d1d; color: #fecaca; font-size: 14px; font-weight: bold; padding: 4px 8px; border-radius: 4px;'
      );
    }
  }
}

export { getApp, getAuth };
