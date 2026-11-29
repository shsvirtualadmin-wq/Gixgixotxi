import worker, { Env } from '../../../cloudflare/worker';

export async function onRequest(context: {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<any>) => void;
}): Promise<Response> {
  try {
    return await worker.fetch(context.request, context.env || ({} as Env), context as any);
  } catch (err: any) {
    console.error('[PagesFunction:/api/questions/*] Unhandled error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        code: 'QUESTIONS_FUNCTION_ERROR',
        error: 'Unable to load questions right now. Please try again.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
