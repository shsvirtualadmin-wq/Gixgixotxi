// Confirmed old Search Console URLs with no direct replacement.
// Do not generalize this to the SPA: current lessons and signed-in routes can be dynamic.
const RETIRED_PUBLIC_PATHS = new Set([
  '/app',
  '/fsc-matric',
  '/mcqs/biology/human-physiology',
  '/mcqs/physics/waves-and-oscillations',
]);

const notFoundPage = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, follow"><title>Page not found | Boardly</title>
<style>html{color-scheme:light dark}body{font:1rem system-ui;margin:10vh auto;padding:1.25rem;max-width:36rem;line-height:1.6}a{color:inherit;text-underline-offset:.2em}nav{display:flex;flex-wrap:wrap;gap:1rem}</style>
</head><body><main><p><a href="/">Boardly</a></p><h1>Page not found</h1>
<p>This page is no longer available. You can still browse the current study resources.</p>
<nav aria-label="Study resources"><a href="/mcqs">Browse MCQs</a>
<a href="/material">Study materials</a><a href="/formulas">Formula Vault</a></nav></main></body></html>`;

export function retiredPublicRouteResponse(request: Request): Response | null {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return null;
  const path = new URL(request.url).pathname.replace(/\/+$/, '').toLowerCase();
  if (!RETIRED_PUBLIC_PATHS.has(path)) return null;
  return new Response(method === 'HEAD' ? null : notFoundPage, {
    status: 404,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, follow',
    },
  });
}
