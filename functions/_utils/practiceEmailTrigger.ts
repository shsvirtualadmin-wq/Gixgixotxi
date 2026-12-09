export const practiceTriggerPath = '/api/internal/practice-email-run';

export type PracticeTriggerMode = 'dry-run' | 'send';
const encoder = new TextEncoder();
const validSecret = (secret: string) => /^[a-f0-9]{64}$/.test(secret);
const signatureInput = (time: string, mode: PracticeTriggerMode) =>
  encoder.encode(`boardly-practice-v1\nPOST\n${practiceTriggerPath}\n${mode}\n${time}`);

async function importSecret(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signPracticeTrigger(secret: string, time: string, mode: PracticeTriggerMode) {
  if (!validSecret(secret)) throw new Error('Practice scheduler secret not configured');
  const signed = await crypto.subtle.sign('HMAC', await importSecret(secret), signatureInput(time, mode));
  return Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2, '0')).join('');
}
export async function verifyPracticeTrigger(request: Request, secret = '', now = Date.now()) {
  const time = request.headers.get('X-Boardly-Scheduled-At') || '';
  const mode = request.headers.get('X-Boardly-Practice-Mode');
  const signature = request.headers.get('X-Boardly-Practice-Signature') || '';
  if (!validSecret(secret) || !/^\d{13}$/.test(time) || Math.abs(now - Number(time)) > 120_000 ||
    (mode !== 'dry-run' && mode !== 'send') || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const bytes = Uint8Array.from(signature.match(/../g)!, pair => Number.parseInt(pair, 16));
  return await crypto.subtle.verify('HMAC', await importSecret(secret), bytes, signatureInput(time, mode)) ? mode : null;
}
