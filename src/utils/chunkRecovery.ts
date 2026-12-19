const CHUNK_RELOAD_KEY = 'boardly_chunk_retry_reloaded';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CACHE_BUST_PARAM = '_cb';

export function isChunkLoadError(errOrMsg: unknown): boolean {
  const msg =
    errOrMsg instanceof Error
      ? `${errOrMsg.name} ${errOrMsg.message}`
      : String(errOrMsg || '');
  return /failed to fetch dynamically imported module|chunkloaderror|loading (css )?chunk [\w-]+ failed|importing a module script failed|failed to load module script|error loading dynamically imported module|dynamically imported module|unable to preload css|failed to load stylesheet|unexpected token ['"]?<|mime type of ["']?text\/html/i.test(
    msg
  );
}

// Ignore only a network failure that actually names the optional reminder asset.
export function isOptionalStudyAlertsChunkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return isChunkLoadError(err) && /\bStudyAlerts-[\w-]+\.js(?:\b|$)/.test(msg);
}

export function clearChunkReloadGuard(): void {
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Strips any temporary cache-busting query param (`_cb`) from the address bar
 * once the freshly fetched app bundle has mounted cleanly.
 */
export function clearChunkRecoveryQueryParam(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CACHE_BUST_PARAM)) return;
    url.searchParams.delete(CACHE_BUST_PARAM);
    const cleaned = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', cleaned || '/');
  } catch {
    // ignore invalid URLs
  }
}

/**
 * Unregisters any lingering service workers, clears Cache Storage, and reloads
 * with a cache-busting query parameter so CDN/browser HTTP caches never serve
 * stale HTML referencing old hashed JS/CSS chunks.
 */
export function performCacheBustingReload(force = false): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (!force) {
      const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
      const now = Date.now();
      if (lastReload && now - lastReload < CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    } else {
      sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    }
  } catch {
    if (!force) return false;
  }

  const navigateFresh = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(CACHE_BUST_PARAM, String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  };

  const cleanupTasks: Promise<unknown>[] = [];
  try {
    if ('serviceWorker' in navigator) {
      cleanupTasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
          .catch(() => {})
      );
    }
    if ('caches' in window) {
      cleanupTasks.push(
        caches
          .keys()
          .then((keys) => Promise.all(keys.filter(k => k.startsWith('boardly-shell-')).map(k => caches.delete(k).catch(() => false))))
          .catch(() => {})
      );
    }
  } catch {
    // ignore cleanup errors
  }

  if (cleanupTasks.length > 0) {
    void Promise.race([
      Promise.all(cleanupTasks),
      new Promise((resolve) => setTimeout(resolve, 600)),
    ]).finally(navigateFresh);
  } else {
    navigateFresh();
  }

  return true;
}
