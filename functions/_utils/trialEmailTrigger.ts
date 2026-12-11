export const trialTriggerPath = '/api/internal/trial-email-run';

export type TrialTriggerMode = 'dry-run' | 'inbox' | 'send';
const encoder = new TextEncoder();
const validSecret = (secret: string) => /^[a-f0-9]{64}$/.test(secret);
const signatureInput = (time: string, mode: TrialTriggerMode) =>
  encoder.encode(`boardly-trial-email-v1\nPOST\n${trialTriggerPath}\n${mode}\n${time}`);

async function importSecret(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signTrialTrigger(secret: string, time: string, mode: TrialTriggerMode) {
  if (!validSecret(secret)) throw new Error('Trial scheduler secret not configured');
  const signed = await crypto.subtle.sign('HMAC', await importSecret(secret), signatureInput(time, mode));
  return Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2, '0')).join('');
}
export async function verifyTrialTrigger(request: Request, secret = '', now = Date.now()) {
  const time = request.headers.get('X-Boardly-Scheduled-At') || '';
  const mode = request.headers.get('X-Boardly-Trial-Mode');
  const signature = request.headers.get('X-Boardly-Trial-Signature') || '';
  if (!validSecret(secret) || !/^\d{13}$/.test(time) || Math.abs(now - Number(time)) > 120_000 ||
    (mode !== 'dry-run' && mode !== 'inbox' && mode !== 'send') || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const bytes = Uint8Array.from(signature.match(/../g)!, pair => Number.parseInt(pair, 16));
  return await crypto.subtle.verify('HMAC', await importSecret(secret), bytes, signatureInput(time, mode)) ? mode : null;
}
