const APP_ENTRY_ROOTS = new Set([
  '/admin', '/bookmarks', '/checkout', '/dashboard', '/intro', '/notifications',
  '/commons/new', '/menu', '/onboarding', '/practice', '/profile', '/results', '/saved', '/settings',
  '/superadmin', '/test', '/wallet',
]);

const APP_ENTRY_SUBPATHS = [
  /^\/(?:admin|bookmarks|dashboard|settings|superadmin)\/.+/,
  /^\/profile\/(?:edit|layout)$/,
  /^\/test\/[^/]+(?:\/result)?$/,
  /^\/(?:results|history)\/[^/]+$/,
  /^\/(?:grand-line\/)?tests?\/[^/]+\/(?:run|result|redo|retake)$/,
];

type StaticAssets = { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };

/** Match only application routes, never public profile/resource aliases or static documents. */
export function isAppEntryPath(pathname: string): boolean {
  const path = pathname.replace(/\/$/, '');
  if (path.includes('\\') || /%(?:2f|5c|00)/i.test(path) || /\.[a-z0-9]{1,10}$/i.test(path)) {
    return false;
  }
  return APP_ENTRY_ROOTS.has(path) || APP_ENTRY_SUBPATHS.some((pattern) => pattern.test(path));
}

/** Serve private app shell in place. Query stays in the address bar; the asset binding sees only /. */
export async function appEntryShell(request: Request, assets?: StaticAssets): Promise<Response | null> {
  const url = new URL(request.url);
  if (!assets || !['GET', 'HEAD'].includes(request.method) || !isAppEntryPath(url.pathname)) return null;

  const asset = await assets.fetch(new Request(new URL('/', url.origin), {
    headers: { Accept: 'text/html' },
    redirect: 'manual',
  })).catch(() => null);
  if (asset?.status !== 200 || !asset.headers.get('Content-Type')?.includes('text/html')) return null;
  if (request.method === 'HEAD') await asset.body?.cancel();

  // Whitelist headers: never inherit a cache directive, cookie, or redirect from the static fetch.
  return new Response(request.method === 'HEAD' ? null : asset.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
      'Vary': 'User-Agent',
    },
  });
}
