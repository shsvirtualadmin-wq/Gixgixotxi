export type AdminFactor = 'totp' | 'email' | 'backup';
export type RequestAdminVerification = (submit: AdminVerificationClient) => Promise<boolean>;
export interface AdminVerificationClient {
  status(): Promise<{ verified: boolean; methods: AdminFactor[]; maskedEmail?: string }>;
  sendCode(): Promise<void>;
  verify(method: AdminFactor, code: string): Promise<void>;
}

export class AdminVerificationCancelled extends Error {}
type AdminResult = { response: Response; body: any };

// The caller captures the exact, serialized action before asking for a factor.
// Only auth failures known to occur before a write can replay that action.
export async function runVerifiedAdminMutation(options: {
  send(forceRefresh: boolean): Promise<AdminResult>;
  verify?: () => Promise<boolean>;
}): Promise<AdminResult> {
  let result = await options.send(false);
  let refreshed = false;
  if (result.response.status === 401 && result.body?.code === 'INVALID_TOKEN') {
    refreshed = true;
    result = await options.send(true);
  }
  if (result.response.status === 403 && result.body?.code === 'ADMIN_VERIFICATION_REQUIRED' && options.verify) {
    if (!await options.verify()) throw new AdminVerificationCancelled();
    result = await options.send(!refreshed);
    if (result.response.status === 401 && result.body?.code === 'INVALID_TOKEN' && refreshed) {
      result = await options.send(true);
    }
  }
  return result;
}
