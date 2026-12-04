const CHUNK_RELOAD_KEY = 'boardly_chunk_retry_reloaded';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CACHE_BUST_PARAM = '_r';

export function isChunkLoadError(errOrMsg: unknown): boolean {
  const msg =
    errOrMsg instanceof Error
      ? `${errOrMsg.name} ${errOrMsg.message}`
      : String(errOrMsg || '');
  return /failed to fetch dynamically imported module|chunkloaderror|loading chunk [\w-]+ failed|importing a module script failed|error loading dynamically imported module|unable to preload css|dynamically imported module/i.test(
    msg
  );
}

/**
 * Strips the temporary cache-buster query param (`_r`) after a successful chunk recovery reload
 * so the browser URL stays clean.
 */
export function clearChunkRecoveryQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CACHE_BUST_PARAM)) return;
    url.searchParams.delete(CACHE_BUST_PARAM);
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', cleanUrl || '/');
  } catch {
    // ignore URL/history errors
  }
}

export function clearChunkReloadGuard(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Performs a cache-busting reload that bypasses stale CDN/browser-cached index.html files
 * referencing deleted hashed JS chunks from an older deploy.
 *
 * When `force` is false, guards against reload loops via a 15s sessionStorage cooldown.
 * When `force` is true (e.g., user clicked "Reload" / "Try Again"), always performs a fresh reload.
 */
export function performCacheBustingReload(force = false): boolean {
  if (typeof window === 'undefined') return false;

  try {
    if (!force) {
      const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
      const now = Date.now();
      if (lastReload && now - lastReload <= CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    } else {
      sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    }
  } catch {
    if (!force) return false;
  }

  const navigateWithCacheBust = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(CACHE_BUST_PARAM, String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  };

  // Best-effort clear any legacy Cache Storage / Service Workers before reloading HTML
  const cleanupTasks: Promise<unknown>[] = [];
  try {
    if ('caches' in window) {
      cleanupTasks.push(
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
          .catch(() => {})
      );
    }
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      cleanupTasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
          .catch(() => {})
      );
    }
  } catch {
    // ignore cleanup errors
  }

  if (cleanupTasks.length === 0) {
    navigateWithCacheBust();
    return true;
  }

  // Wait briefly for cache cleanup (capped at 400ms so reload is never delayed)
  let navigated = false;
  const finish = () => {
    if (navigated) return;
    navigated = true;
    navigateWithCacheBust();
  };
  setTimeout(finish, 400);
  void Promise.all(cleanupTasks).finally(finish);
  return true;
}
