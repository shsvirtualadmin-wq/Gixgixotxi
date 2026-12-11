const AUTH_ENTRY_PATHS = new Set(['/login', '/signup', '/forgot-password', '/verify-email']);

type StaticAssets = { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };

/** Serve the app at the original auth URL instead of exposing Pages' /index.html -> / redirect. */
export async function authEntryShell(request: Request, assets?: StaticAssets): Promise<Response | null> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  if ((method !== 'GET' && method !== 'HEAD') || !AUTH_ENTRY_PATHS.has(url.pathname) || !assets) {
    return null;
  }

  // Pages requires the canonical, extensionless asset URL. Do not forward
  // credentials, conditionals or verification parameters to the static binding.
  const shell = await assets.fetch(new Request(new URL('/', url.origin), {
    method,
    headers: { Accept: 'text/html' },
    redirect: 'manual',
  })).catch(() => null);
  if (shell?.status !== 200 || !shell.headers.get('Content-Type')?.toLowerCase().includes('text/html')) {
    return null;
  }

  const headers = new Headers(shell.headers);
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (!headers.has('Vary')) headers.set('Vary', 'User-Agent');
  return new Response(method === 'HEAD' ? null : shell.body, { status: 200, headers });
}
