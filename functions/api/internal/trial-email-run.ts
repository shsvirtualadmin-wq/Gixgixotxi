import { parseServiceAccountFromEnv } from '../../_utils/firestoreRestAdmin';
import { boardlyOrigin } from '../../_utils/practiceEmailCampaign';
import { dispatchTrialEmails, trialEmailEnabled, type TrialEmailEnv } from '../../_utils/trialEmailCampaign';
import { materializeDueTrialInboxNotices } from '../../_utils/trialInboxNotices';
import { trialTriggerPath, verifyTrialTrigger } from '../../_utils/trialEmailTrigger';

const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
});

export async function handleTrialEmailRun(request: Request, env: TrialEmailEnv, now = Date.now(), deps = {
  dispatch: dispatchTrialEmails, inbox: materializeDueTrialInboxNotices, origin: boardlyOrigin,
}) {
  const url = new URL(request.url);
  if (url.origin !== deps.origin || url.pathname !== trialTriggerPath || url.search || request.method !== 'POST') {
    return json({ ok: false }, 404);
  }
  const mode = await verifyTrialTrigger(request, env.PRACTICE_SCHEDULER_SECRET?.trim(), now);
  if (!mode) return json({ ok: false }, 404);
  if (mode === 'dry-run') {
    const database = !!await env.DB?.prepare('SELECT 1 AS ready').first().catch(() => null);
    return json({ ok: true, mode, database, resendConfigured: !!env.RESEND_API_KEY?.trim(),
      firebaseConfigured: !!parseServiceAccountFromEnv(env), sendingEnabled: trialEmailEnabled(env) });
  }
  if (!env.DB) return json({ ok: false, mode }, 503);
  try {
    const inbox = await deps.inbox(env.DB, now);
    if (mode === 'inbox') return json({ ok: true, mode, ...inbox });
    if (!trialEmailEnabled(env) || !parseServiceAccountFromEnv(env)) {
      return json({ ok: false, mode, disabled: true, ...inbox }, 503);
    }
    return json({ ok: true, mode, ...inbox, ...(await deps.dispatch(env, now)) });
  } catch {
    return json({ ok: false }, 503);
  }
}
export const onRequest = (context: { request: Request; env?: TrialEmailEnv }) =>
  handleTrialEmailRun(context.request, context.env || {});
