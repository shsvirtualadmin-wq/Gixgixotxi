import { d1AuthQuotaResponse, isD1DailyQuotaError } from '../_utils/d1QuotaAvailability';
// A superseded browser must lose authenticated Boardly API access immediately,
// independently of when its open tab has a chance to run its next heartbeat.
import {
  DEFAULT_FIREBASE_PROJECT_ID, extractSessionIdFromRequest,
  isVerifiedOwnerEmailToken, verifyFirebaseIdToken, type RewardsEnv, type VerifiedFirebaseToken,
} from '../_utils/firestoreRestAdmin';
import { isSupersededSignIn, readActiveSignIn, signedAuthTime } from '../_utils/singleDeviceSignIn';

type ApiContext = { request: Request; env: RewardsEnv; next(): Promise<Response> };

export async function checkDisplacedBrowser(
  {request, env, next}: ApiContext,
  verify = verifyFirebaseIdToken,
): Promise<Response> {
  if (env?.SINGLE_DEVICE_SIGN_IN !== '1' || request.method === 'OPTIONS') return next();
  const path = new URL(request.url).pathname;
  // This route already checks the policy before claiming a device; do not do the
  // same verification and database read twice on a regular heartbeat.
  if (path.replace(/\/+$/, '') === '/api/auth/sessions/heartbeat') return next();
  const header = request.headers.get('Authorization');
  if (!header?.startsWith('Bearer ') || header.startsWith('Bearer guest_')) return next();

  const error = (status: number, code: string, message: string) => Response.json(
    {ok: false, code, error: message}, {status, headers: {'Cache-Control':'no-store'}},
  );

  try {
    const token: VerifiedFirebaseToken | null = await verify(
      header, env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID, env,
    );
    // Let each endpoint keep its own rules for unsupported or anonymous callers.
    if (token && token.admin !== true && token.superAdmin !== true &&
      !isVerifiedOwnerEmailToken(token.email, token.emailVerified === true, env)) {
      if (!env.DB) return error(503, 'SESSION_CHECK_UNAVAILABLE', 'Could not check the active device. Please try again.');
      const active = await readActiveSignIn(env.DB, token.uid);
      const authTime = signedAuthTime(token);
      if (isSupersededSignIn(active, authTime, extractSessionIdFromRequest(request))) {
        return error(401, 'SESSION_REVOKED', 'This account was signed in on another device.');
      }
      if (active && authTime !== active.auth_time && !path.startsWith('/api/auth/')) {
        return error(409, 'SESSION_DEVICE_PENDING', 'Finishing sign-in verification on this device. Please try again.');
      }
    }
  } catch (cause) {
    if (isD1DailyQuotaError(cause)) return d1AuthQuotaResponse();
    return error(503, 'SESSION_CHECK_UNAVAILABLE', 'Could not check the active device. Please try again.');
  }
  return next();
}

export const onRequest = (context: ApiContext) => checkDisplacedBrowser(context);
