// Fail closed for bookmarked API URLs and already-open clients from older builds.
export function retiredIntelligenceResponse(request: Request): Response {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify({ ok: false, code: 'FEATURE_RETIRED' }), {
    status: 410,
    headers,
  });
}
