import { parseServiceAccountFromEnv } from '../../_utils/firestoreRestAdmin';
import { boardlyOrigin, dispatchDailyPracticeEmails, practiceCap, practiceSenderEnabled, type PracticeEmailEnv } from '../../_utils/practiceEmailCampaign';
import { practiceTriggerPath, verifyPracticeTrigger } from '../../_utils/practiceEmailTrigger';

type RunEnv = PracticeEmailEnv & { PRACTICE_SCHEDULER_SECRET?: string };
const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
});

export async function handlePracticeEmailRun(request: Request, env: RunEnv, now = Date.now(), deps = {
  dispatch: dispatchDailyPracticeEmails, origin: boardlyOrigin,
}) {
  const url = new URL(request.url);
  if (url.origin !== deps.origin || url.pathname !== practiceTriggerPath || url.search || request.method !== 'POST') {
    return json({ ok: false }, 404);
  }
  const mode = await verifyPracticeTrigger(request, env.PRACTICE_SCHEDULER_SECRET, now);
  if (!mode) return json({ ok: false }, 404);
  if (mode === 'dry-run') {
    // No student records, provider calls, or writes during the scheduler's dry run.
    const database = !!await env.DB?.prepare('SELECT 1 AS ready').first().catch(() => null);
    return json({ ok: true, mode, database, resendConfigured: !!env.RESEND_API_KEY?.trim(),
      firebaseConfigured: !!parseServiceAccountFromEnv(env), sendingEnabled: practiceSenderEnabled(env) && practiceCap(env) > 0 });
  }
  if (!practiceSenderEnabled(env) || !practiceCap(env) || !parseServiceAccountFromEnv(env)) {
    return json({ ok: false, mode, disabled: true }, 503);
  }
  try {
    return json({ ok: true, mode, ...(await deps.dispatch(env, now)) });
  } catch {
    return json({ ok: false }, 503);
  }
}
export const onRequest = (context: { request: Request; env?: RunEnv }) =>
  handlePracticeEmailRun(context.request, context.env || {});
