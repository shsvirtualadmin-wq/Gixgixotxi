import { notFoundResponse } from './retiredPublicRoutes';
import { canonicalMcqPath, isStaticAssetPathname } from './crawlerLinkPreview';

type Assets = { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
type Manifest = { patterns: string[]; pages: string[] };
type Context = { request: Request; env: { ASSETS?: Assets }; next: () => Promise<Response> };

function matches(path: string, pattern: string): boolean {
  const expression = pattern.split('/').map(part =>
    part === '*' ? '.*' : part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  ).join('/');
  return new RegExp(`^${expression}/?$`, 'i').test(path);
}

/** Only recognized React routes may use Pages' HTTP-200 SPA fallback. */
export async function routeRequest(context: Context): Promise<Response | null> {
  const { request, env } = context;
  const url = new URL(request.url);
  // Leave API dispatch, static documents, and non-navigation methods unchanged.
  if (!['GET', 'HEAD'].includes(request.method) || url.pathname.startsWith('/api/') ||
      isStaticAssetPathname(url.pathname) || /^\/(?:assets|og|fonts|ai|email|\.well-known)\//.test(url.pathname)) {
    return null;
  }

  // This asset is emitted by the same build as the app, not an independent route allowlist.
  // Fetch only a fixed, credential-free URL; never forward auth or user query strings.
  let manifest: Manifest;
  try {
    const response = await env.ASSETS?.fetch(new Request(new URL('/_route-manifest.json', url.origin), {
      headers: { Accept: 'application/json' },
    }));
    if (!response?.ok) throw new Error('Route manifest unavailable');
    manifest = await response.json() as Manifest;
    if (!Array.isArray(manifest.pages) || !Array.isArray(manifest.patterns)) throw new Error('Invalid route manifest');
  } catch {
    // A missing build artifact is not evidence that a valid page does not exist.
    return new Response('Temporarily unavailable. Please try again.', {
      status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
    });
  }

  let path: string;
  try { path = decodeURI(url.pathname); } catch { return notFoundResponse(request); }
  const clean = path.replace(/\/+$/, '') || '/';
  if (manifest.pages.some(page => page.toLowerCase() === clean.toLowerCase())) return null;
  if (manifest.patterns.some(pattern => !pattern.includes(':') && !pattern.includes('*') && matches(clean, pattern))) return null;
  // Syllabus-backed public pages have a finite catalog: a matching URL shape alone is not enough.
  if (/^\/(?:mcqs|subjects|practice)\//i.test(clean) && !canonicalMcqPath(clean)) return notFoundResponse(request);
  if (manifest.patterns.some(pattern => matches(clean, pattern))) return null;
  return notFoundResponse(request);
}
