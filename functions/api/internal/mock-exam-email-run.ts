import { dispatchMockEmail, mockEmailEnabled, type MockEmailEnv } from '../../_utils/mockExamEmail';
import { mockTriggerPath, verifyMockTrigger } from '../../_utils/mockEmailTrigger';
import { parseServiceAccountFromEnv } from '../../_utils/firestoreRestAdmin';
const headers = { 'Cache-Control':'private, no-store','X-Robots-Tag':'noindex' };
const json = (data:unknown,status=200) => Response.json(data,{status,headers});
export async function handleMockEmailRun(request:Request, env:MockEmailEnv, now = Date.now(), dispatch = dispatchMockEmail) {
  const url = new URL(request.url);
  if (url.origin !== 'https://boardly.cfd' || url.pathname !== mockTriggerPath || url.search || request.method !== 'POST') return json({ok:false},404);
  const mode = await verifyMockTrigger(request,env.PRACTICE_SCHEDULER_SECRET?.trim(),now);
  if (!mode) return json({ok:false},404);
  try {
    if (mode === 'dry-run') return json({ok:true,mode,database:!!await env.DB?.prepare('SELECT 1').first(),enabled:mockEmailEnabled(env)});
    if (!env.DB || !mockEmailEnabled(env) || !parseServiceAccountFromEnv(env)) return json({ok:false,disabled:true},503);
    return json({ok:true,mode,...await dispatch(env,now)});
  } catch { return json({ok:false},503); }
}
export const onRequest = (context:{request:Request;env:MockEmailEnv}) => handleMockEmailRun(context.request,context.env);
