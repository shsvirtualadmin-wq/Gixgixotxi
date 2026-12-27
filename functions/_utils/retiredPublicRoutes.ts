import { notFoundPage } from '../../shared/notFoundPage.js';

// Confirmed old Search Console URLs with no direct replacement.
// Do not generalize this to the SPA: current lessons and signed-in routes can be dynamic.
const RETIRED_PUBLIC_PATHS = new Set([
  '/app',
  '/fsc-matric',
  '/mcqs/biology/human-physiology',
  '/mcqs/physics/waves-and-oscillations',
]);

export function retiredPublicRouteResponse(request: Request): Response | null {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return null;
  const path = new URL(request.url).pathname.replace(/\/+$/, '').toLowerCase();
  if (!RETIRED_PUBLIC_PATHS.has(path)) return null;
  return notFoundResponse(request);
}

export function notFoundResponse(request: Request): Response {
  const method = request.method.toUpperCase();
  return new Response(method === 'HEAD' ? null : notFoundPage, {
    status: 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, follow',
    },
  });
}
