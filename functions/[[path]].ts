import worker, { Env } from '../cloudflare/worker';
import { appEntryShell } from './_utils/appEntryShell';
import { authEntryShell } from './_utils/authEntryShell';
import { retiredPublicRouteResponse } from './_utils/retiredPublicRoutes';
import { onRequest as onApiRequest } from './api/[[path]]';
import {
  handleCrawlerPreviewRequest,
  isSocialCrawlerUserAgent,
  isStaticAssetPathname,
} from './_utils/crawlerLinkPreview';

export async function onRequest(context: {
  request: Request;
  env: Env & { ASSETS?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> } };
  waitUntil: (promise: Promise<any>) => void;
  next: () => Promise<Response>;
}): Promise<Response> {
  const url = new URL(context.request.url);

  if (url.pathname === '/ads.txt' || url.pathname === '/robots.txt') {
    return context.next();
  }

  // Serve the same complete guide HTML to readers and social crawlers.
  if (url.pathname === '/guides' || url.pathname.startsWith('/guides/')) return context.next();

  if (url.pathname.startsWith('/api/')) {
    return onApiRequest(context as any);
  }

  if (url.pathname === '/sitemap.xml') {
    // The static sitemap includes public subjects and editorial pages. Keep live D1 post URLs too.
    const built = await context.next();
    if (context.request.method !== 'GET' || !context.env.DB) return built;
    try {
      const live = await worker.fetch(context.request, context.env, context as any);
      if (!live.ok) return built;
      if (!built.ok || !built.headers.get('content-type')?.includes('xml')) return live;
      const [base, dynamic] = await Promise.all([built.clone().text(), live.text()]);
      const existing = new Set(base.match(/<loc>[^<]+<\/loc>/g));
      const additions = (dynamic.match(/<url>[\s\S]*?<\/url>/g) || []).filter(entry => {
        const loc = entry.match(/<loc>[^<]+<\/loc>/)?.[0];
        return loc && !existing.has(loc);
      });
      return new Response(base.replace('</urlset>', () => additions.join('\n') + '\n</urlset>'), {
        headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' }
      });
    } catch {
      return built;
    }
  }

  const retiredPage = retiredPublicRouteResponse(context.request);
  if (retiredPage) return retiredPage;

  // Server-side rich link previews for social crawlers ONLY.
  // Normal users bypass this completely and receive the untouched SPA via context.next().
  const method = context.request.method.toUpperCase();
  if (
    (method === 'GET' || method === 'HEAD') &&
    !isStaticAssetPathname(url.pathname) &&
    isSocialCrawlerUserAgent(context.request.headers.get('user-agent'))
  ) {
    return handleCrawlerPreviewRequest(context);
  }

  const authPage = await authEntryShell(context.request, context.env?.ASSETS);
  if (authPage) return authPage;

  const appPage = await appEntryShell(context.request, context.env?.ASSETS);
  if (appPage) return appPage;

  // Root middleware has already rejected unknown routes. Only recognized app routes may use the SPA fallback.
  const response = await context.next();

  if (isStaticAssetPathname(url.pathname)) {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (response.status === 404 || contentType.includes('text/html')) {
      return new Response(method === 'HEAD' ? null : 'Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }
    return response;
  }

  if (
    (method === 'GET' || method === 'HEAD') &&
    response.status === 404 &&
    context.env?.ASSETS &&
    typeof context.env.ASSETS.fetch === 'function'
  ) {
    const indexUrl = new URL('/', url.origin);
    const indexResponse = await context.env.ASSETS.fetch(
      new Request(indexUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'text/html' },
      })
    ).catch(() => null);

    if (indexResponse && indexResponse.ok) {
      const headers = new Headers(indexResponse.headers);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      headers.set('Pragma', 'no-cache');
      headers.set('Expires', '0');
      headers.set('Vary', 'User-Agent');
      return new Response(method === 'HEAD' ? null : indexResponse.body, {
        status: 200,
        statusText: 'OK',
        headers,
      });
    }
  }

  const responseContentType = (response.headers.get('content-type') || '').toLowerCase();
  if (
    (method === 'GET' || method === 'HEAD') &&
    (responseContentType.includes('text/html') || url.pathname === '/' || url.pathname === '/index.html')
  ) {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    headers.set('Pragma', 'no-cache');
    headers.set('Expires', '0');
    headers.set('Vary', 'User-Agent');
    return new Response(method === 'HEAD' ? null : response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return response;
}
