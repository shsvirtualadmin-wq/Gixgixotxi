import { buildCorsHeaders } from '../../src/config/cloudflareConfig';

/**
 * Checks whether a real Cloudflare D1 database binding (`env.DB`) is present.
 */
export function hasD1Binding(env?: { DB?: any } | null): boolean {
  return Boolean(env?.DB && typeof env.DB.prepare === 'function');
}

/**
 * Returns true only for localhost dev or unit-test runs where an explicit test
 * override or Node test runner is active. Never returns true on Cloudflare Pages
 * production or preview deployments.
 */
export function isLocalDevOrTestRequest(
  request?: Request,
  hasTestOverride = false
): boolean {
  if (hasTestOverride) return true;
  if (
    typeof process !== 'undefined' &&
    process.env &&
    (process.env.VITEST || process.env.NODE_ENV === 'test')
  ) {
    return true;
  }
  if (!request) return false;
  try {
    const host = new URL(request.url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Standardized HTTP 503 JSON response returned by Cloudflare Pages Functions
 * when `env.DB` is undefined instead of crashing or returning empty lists.
 */
export function d1BindingMissingResponse(
  request?: Request,
  extraHeaders?: Record<string, string>
): Response {
  const cors = buildCorsHeaders(request?.headers?.get('Origin'));
  return new Response(
    JSON.stringify({
      ok: false,
      success: false,
      code: 'D1_BINDING_MISSING',
      error:
        'D1 binding missing: Cloudflare D1 database binding "DB" (boardly-posts-db) is not configured on this environment.',
    }),
    {
      status: 503,
      headers: {
        ...cors,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        ...(extraHeaders || {}),
      },
    }
  );
}
