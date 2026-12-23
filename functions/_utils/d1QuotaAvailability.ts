// Never turn database quota exhaustion into a missing user or an authentication decision.
export const D1_AUTH_QUOTA_CODE = 'D1_QUOTA_EXCEEDED';
export function isD1DailyQuotaError(error: unknown): boolean {
  return /daily row (?:read|write) limit|daily (?:read|write) quota|D1_QUOTA_EXCEEDED/i.test(String((error as Error)?.message || error));
}
export function d1AuthQuotaResponse(now = Date.now()): Response {
  const resetAt = (Math.floor(now / 86_400_000) + 1) * 86_400_000;
  const message = 'Sign-in is temporarily unavailable because Boardly reached its daily database limit. Your account is safe. Please try again after 5:00 AM Pakistan time.';
  return Response.json({ok:false, code:D1_AUTH_QUOTA_CODE, error:message, reason:message, retryAt: new Date(resetAt).toISOString()}, {
    status:503, headers:{'Cache-Control':'no-store','Retry-After':String(Math.max(1,Math.ceil((resetAt-now)/1000)))}
  });
}
