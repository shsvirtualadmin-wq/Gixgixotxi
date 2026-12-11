export function normalizeTrialPhone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 36 || !/^[+0-9 ().-]+$/.test(value)) return null;
  let phone = value.trim().replace(/[ ().-]/g, '');
  if (/^03\d{9}$/.test(phone)) phone = '+92' + phone.slice(1);
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (phone.startsWith('+92')) return /^\+923\d{9}$/.test(phone) ? phone : null;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

function contactEmailKey(value: string): string {
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  const domain = email.slice(at + 1);
  if (at > 0 && (domain === 'gmail.com' || domain === 'googlemail.com')) {
    return email.slice(0, at).split('+')[0].replaceAll('.', '') + '@gmail.com';
  }
  return email;
}

export type TrialContactKeys = { email: string; phone: string };
export async function mintTrialContactKeys(secret: string, verifiedEmail: string, verifiedPhone: string): Promise<TrialContactKeys> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = async (kind: string, value: string) => Array.from(
    new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('boardly-trial-v1:' + kind + ':' + value))),
    byte => byte.toString(16).padStart(2, '0'),
  ).join('');
  const [email, phone] = await Promise.all([digest('email', contactEmailKey(verifiedEmail)), digest('phone', verifiedPhone)]);
  return { email, phone };
}

export function getTrialContactKey(secret: string | undefined): string {
  if (!secret || !/^[0-9a-f]{64}$/i.test(secret)) throw new Error('Trial contact protection not configured');
  return secret;
}
