import worker, { Env } from '../cloudflare/worker';
import { onRequest as onApiRequest } from './api/[[path]]';
import {
  d1BindingMissingResponse,
  hasD1Binding,
  isLocalDevOrTestRequest,
} from './_utils/d1BindingGuard';

async function nextWithNoStoreHtml(next: () => Promise<Response>): Promise<Response> {
  const res = await next();
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('text/html')) {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export async function onRequest(context: {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<any>) => void;
  next: () => Promise<Response>;
}): Promise<Response> {
  const url = new URL(context.request.url);
  if (url.pathname === '/ads.txt') {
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
  if (
    url.pathname.startsWith('/commons/post/') ||
    url.pathname.startsWith('/material/')
  ) {
    const ua = context.request.headers.get('user-agent') || '';
    const isBot =
      /(googlebot|bingbot|yandex|baiduspider|twitterbot|facebookexternalhit|rogerbot|linkedinbot|embedly|quora link preview|showyoubot|outbrain|pinterest|slackbot|vkShare|W3C_Validator|whatsapp|telegrambot|discordbot)/i.test(
        ua
      );
    if (isBot) {
      const res = await worker.fetch(context.request, context.env || ({} as Env), context as any);
      if (res.status !== 404) {
        return res;
      }
    }
    return nextWithNoStoreHtml(context.next);
  }
  return nextWithNoStoreHtml(context.next);
}
