import { Env, handleHealthCheck } from '../../cloudflare/worker';

export async function onRequest(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  try {
    return await handleHealthCheck(context.request, context.env || {});
  } catch (err: any) {
    console.error('[PagesFunction:/api/health] Unhandled error:', err);
    return new Response(
      JSON.stringify({
        status: 'error',
        success: false,
        error: err?.message || 'Health check failed.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
