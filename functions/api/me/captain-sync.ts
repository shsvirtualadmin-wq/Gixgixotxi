import {
  handleCaptainRoleSyncRequest,
  type TokenVerifierFn,
} from '../../_utils/adminRoleGate';
import { getSharedLocalD1Database, type RewardsEnv } from '../../_utils/firestoreRestAdmin';
import {
  d1BindingMissingResponse,
  hasD1Binding,
  isLocalDevOrTestRequest,
} from '../../_utils/d1BindingGuard';

export interface CaptainRoleSyncPagesContext {
  request: Request;
  env: RewardsEnv & Record<string, any>;
  waitUntil?: (promise: Promise<any>) => void;
  tokenVerifierOverride?: TokenVerifierFn;
  adminSdkOverride?: {
    setCustomUserClaims: (uid: string, claims: Record<string, boolean>) => Promise<void>;
    revokeRefreshTokens?: (uid: string) => Promise<void>;
  };
}

export async function onRequest(context: CaptainRoleSyncPagesContext): Promise<Response> {
  try {
    const env = context.env || ({} as RewardsEnv & Record<string, any>);
    const isLocalOrTest = isLocalDevOrTestRequest(
      context.request,
      Boolean(context.tokenVerifierOverride || context.adminSdkOverride)
    );
    if (!hasD1Binding(env) && context.request.method !== 'OPTIONS') {
      if (isLocalOrTest) {
        env.DB = getSharedLocalD1Database() as any;
      } else {
        console.error('[PagesFunction:/api/me/captain-sync] D1 binding missing (env.DB is undefined).');
        return d1BindingMissingResponse(context.request);
      }
    }
    return await handleCaptainRoleSyncRequest({
      request: context.request,
      env,
      tokenVerifierOverride: context.tokenVerifierOverride,
      adminSdkOverride: context.adminSdkOverride,
    });
  } catch (err: any) {
    console.error('[PagesFunction:/api/me/captain-sync] Unhandled error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        code: 'CAPTAIN_SYNC_ERROR',
        error: 'Unable to sync Nakama Captain status right now. Please retry.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

export async function onRequestPost(context: CaptainRoleSyncPagesContext): Promise<Response> {
  return onRequest(context);
}

export async function onRequestOptions(context: CaptainRoleSyncPagesContext): Promise<Response> {
  return onRequest(context);
}
