import worker, { Env } from '../../../cloudflare/worker';
import { d1BindingMissingResponse, hasD1Binding } from '../../_utils/d1BindingGuard';

export async function onRequest(context: {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<any>) => void;
}): Promise<Response> {
  try {
    if (context.request.method !== 'OPTIONS' && !hasD1Binding(context.env)) {
      console.error('[PagesFunction:/api/announcements/*] D1 binding missing (env.DB is undefined).');
      return d1BindingMissingResponse(context.request);
    }
    return await worker.fetch(context.request, context.env || ({} as Env), context as any);
  } catch (err: any) {
    console.error('[PagesFunction:/api/announcements/*] Unhandled error:', err);
    return new Response(
      JSON.stringify({
        ok: false,
        success: false,
        code: 'ANNOUNCEMENTS_FUNCTION_ERROR',
        error: 'Unable to load announcements right now. Please try again.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
