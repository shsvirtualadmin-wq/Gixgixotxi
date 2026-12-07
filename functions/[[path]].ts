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

  // Normal users: pass straight through to the static SPA unchanged (no redirect, no rewrite)
  return context.next();
}
