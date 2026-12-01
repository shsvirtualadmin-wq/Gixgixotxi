import { Env, handleHealthCheck } from '../../cloudflare/worker';
import { logServiceAccountProjectAlignmentOnce } from '../_utils/firestoreRestAdmin';

export async function onRequest(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  try {
    const firebaseAuthAlignment = logServiceAccountProjectAlignmentOnce(
      context.env as Record<string, any> | undefined,
      '/api/health'
    );
    const res = await handleHealthCheck(context.request, context.env || {});
    const contentType = res.headers.get('Content-Type') || '';
    if (contentType.includes('application/json') && res.status === 200) {
      const data = await res.clone().json().catch(() => null);
      if (data && typeof data === 'object') {
        const headers = new Headers(res.headers);
        return new Response(
          JSON.stringify({
            ...data,
            firebaseAuthAlignment: {
              ok: firebaseAuthAlignment.ok,
              projectMatched: firebaseAuthAlignment.projectMatched,
              expectedProjectId: firebaseAuthAlignment.expectedProjectId,
              serviceAccountProjectId: firebaseAuthAlignment.serviceAccountProjectId,
              secretSource: firebaseAuthAlignment.secretSource,
              code: firebaseAuthAlignment.code,
            },
          }),
          { status: res.status, headers }
        );
      }
    }
    return res;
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
