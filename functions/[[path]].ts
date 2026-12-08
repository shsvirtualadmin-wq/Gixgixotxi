import worker, { Env } from '../cloudflare/worker';
import { onRequest as onApiRequest } from './api/[[path]]';
import {
  d1BindingMissingResponse,
  hasD1Binding,
  isLocalDevOrTestRequest,
} from './_utils/d1BindingGuard';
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

  if (url.pathname.startsWith('/api/')) {
    return onApiRequest(context as any);
  }

  if (url.pathname === '/sitemap.xml') {
    if (!hasD1Binding(context.env) && !isLocalDevOrTestRequest(context.request)) {
      console.error('[PagesFunction:/sitemap.xml] D1 binding missing (env.DB is undefined).');
      return d1BindingMissingResponse(context.request);
    }
    return worker.fetch(context.request, context.env || ({} as Env), context as any);
  }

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

  // Normal users: pass through to static assets, with clean HTTP 200 SPA fallback for non-asset routes
  const response = await context.next();
  if (
    (method === 'GET' || method === 'HEAD') &&
    response.status === 404 &&
    !isStaticAssetPathname(url.pathname) &&
    context.env?.ASSETS &&
    typeof context.env.ASSETS.fetch === 'function'
  ) {
    const indexUrl = new URL('/index.html', url.origin);
    const indexResponse = await context.env.ASSETS.fetch(
      new Request(indexUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'text/html' },
      })
    ).catch(() => null);

    if (indexResponse && indexResponse.ok) {
      const headers = new Headers(indexResponse.headers);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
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

  return response;
}
