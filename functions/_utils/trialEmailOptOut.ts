const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const validSecret = (secret: string) => /^[a-f0-9]{64}$/.test(secret);
const signData = (payload: string) => encoder.encode('boardly-trial-unsubscribe-v1\n' + payload);

async function signingKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function createTrialEmailOptOutToken(uid: string, start: number, secret: string) {
  if (!validSecret(secret)) throw new Error('Trial email signing is not configured');
  const bytes = encoder.encode(JSON.stringify([uid, start]));
  const payload = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const sig = await crypto.subtle.sign('HMAC', await signingKey(secret), signData(payload));
  return payload + '.' + hex(new Uint8Array(sig));
}

export async function verifyTrialEmailOptOutToken(token: string, secret: string) {
  if (!validSecret(secret) || !/^[a-zA-Z0-9_-]{12,550}\.[a-f0-9]{64}$/.test(token)) return null;
  try {
    const [payload, sig] = token.split('.');
    const bytes = Uint8Array.from(sig.match(/../g)!, (pair) => Number.parseInt(pair, 16));
    if (!await crypto.subtle.verify('HMAC', await signingKey(secret), bytes, signData(payload))) return null;
    const value: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(
      atob(payload.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0))));
    if (!Array.isArray(value) || value.length !== 2 ||
        typeof value[0] !== 'string' || !value[0] || value[0].length > 128 || !Number.isSafeInteger(value[1])) return null;
    return { uid: value[0], startedAt: value[1] as number };
  } catch { return null; }
}
