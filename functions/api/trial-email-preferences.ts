import type { RewardsEnv } from '../_utils/firestoreRestAdmin';
import { verifyTrialEmailOptOutToken } from '../_utils/trialEmailOptOut';

type Env = RewardsEnv & { PRACTICE_SCHEDULER_SECRET?: string };
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
function page(body: string, status = 200) {
  return new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boardly trial emails</title><main><h1>Boardly trial emails</h1>' + body + '</main></html>',
    { status, headers });
}
export async function onRequest({ request, env }: { request: Request; env: Env }) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';
  if (url.pathname !== '/api/trial-email-preferences' || (request.method !== 'POST' && request.method !== 'GET')) {
    return page('<p>This link is unavailable.</p>', 404);
  }
  const item = await verifyTrialEmailOptOutToken(token, env.PRACTICE_SCHEDULER_SECRET?.trim() || '');
  if (!item || !env.DB) return page('<p>This link is unavailable.</p>', 404);
  if (request.method === 'GET') {
    // Validated token is base64url + hex, so safe for this HTML attribute.
    return page(`<form method="post" action="/api/trial-email-preferences?token=${token}"><p>Stop daily trial reminders and the trial expiry email. This does not end your trial.</p><button>Stop trial emails</button></form>`);
  }
  try {
    const result = await env.DB.prepare(`UPDATE boardly_plan_trials SET email_reminders = 0
      WHERE uid = ?1 AND started_at = ?2 AND transferred_to_uid IS NULL`).bind(item.uid, item.startedAt).run();
    if (!result.success) throw new Error('Write failed');
    return page('<p>Trial emails are off. Your trial and in-app notices are unchanged.</p>');
  } catch {
    return page('<p>Could not update your email preferences. Please try again.</p>', 503);
  }
}
