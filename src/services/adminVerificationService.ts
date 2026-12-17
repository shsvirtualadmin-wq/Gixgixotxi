import { getStoredTrustedDeviceToken } from '@/lib/api';
import { auth } from '@/lib/firebase';
import { runVerifiedAdminMutation, type AdminFactor, type RequestAdminVerification } from '@/lib/verifiedAdminMutation';

export async function fetchVerifiedAdminMutation(path: string, payload: unknown, prompt?: RequestAdminVerification) {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Sign in to continue.');
  const serialized = JSON.stringify(payload);
  const adminFetch = async (url: string, body?: string, forceRefresh = false) => {
    if (auth.currentUser !== actor) throw new Error('Your admin account changed. Start the action again.');
    const token = await actor.getIdToken(forceRefresh);
    if (auth.currentUser !== actor) throw new Error('Your admin account changed. Start the action again.');
    const trustedDevice = getStoredTrustedDeviceToken();
    const response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(trustedDevice ? { 'X-Trusted-Device': trustedDevice } : {}),
      },
      body,
    });
    return { response, body: await response.json().catch(() => null) };
  };
  const checked = async (url: string, input?: unknown) => {
    const result = await adminFetch(url, input === undefined ? undefined : JSON.stringify(input));
    if (!result.response.ok || result.body?.ok !== true) {
      throw new Error(result.body?.error || 'Admin verification is temporarily unavailable.');
    }
    return result.body;
  };
  return runVerifiedAdminMutation({
    send: (forceRefresh) => adminFetch(path, serialized, forceRefresh),
    verify: prompt ? () => prompt({
      async status() {
        const result = await checked('/api/auth/admin-verification');
        const methods = Array.isArray(result.methods)
          ? result.methods.filter((method: unknown): method is AdminFactor => method === 'totp' || method === 'email' || method === 'backup')
          : [];
        return { verified: result.verified === true, methods, maskedEmail: result.maskedEmail };
      },
      async sendCode() { await checked('/api/auth/send-code', { purpose: 'login', adminStepUp: true }); },
      async verify(method, code) {
        const result = await checked('/api/auth/2fa/verify', { method, code, adminStepUp: true });
        if (result.verified !== true) throw new Error('Your admin verification did not complete. Try again.');
      },
    }) : undefined,
  });
}
