import {
  handleMeRolesRequest,
  type TokenVerifierFn,
} from '../../_utils/adminRoleGate';
import { getSharedLocalD1Database, type RewardsEnv } from '../../_utils/firestoreRestAdmin';

export interface MeRolesPagesContext {
  request: Request;
  env: RewardsEnv & Record<string, any>;
  waitUntil?: (promise: Promise<any>) => void;
  tokenVerifierOverride?: TokenVerifierFn;
  adminSdkOverride?: {
    setCustomUserClaims: (uid: string, claims: Record<string, boolean>) => Promise<void>;
    revokeRefreshTokens?: (uid: string) => Promise<void>;
  };
}

export async function onRequest(context: MeRolesPagesContext): Promise<Response> {
  try {
    const env = context.env || ({} as RewardsEnv & Record<string, any>);
    let isLocalOrTest = Boolean(context.tokenVerifierOverride || context.adminSdkOverride);
    if (!isLocalOrTest) {
      try {
        const hostname = new URL(context.request.url).hostname;
        isLocalOrTest = hostname === 'localhost' || hostname === '127.0.0.1';
      } catch {
        isLocalOrTest = false;
      }
    }
    if (!env.DB && isLocalOrTest) {
      env.DB = getSharedLocalD1Database() as any;
    }
    return await handleMeRolesRequest({
      request: context.request,
      env,
      tokenVerifierOverride: context.tokenVerifierOverride,
      adminSdkOverride: context.adminSdkOverride,
    });
  } catch (err: any) {
    console.error('[PagesFunction:/api/me/roles] Unhandled error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        code: 'ME_ROLES_ERROR',
        error: 'Unable to sync account roles right now. Please retry.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

export async function onRequestPost(context: MeRolesPagesContext): Promise<Response> {
  return onRequest(context);
}

export async function onRequestOptions(context: MeRolesPagesContext): Promise<Response> {
  return onRequest(context);
}
