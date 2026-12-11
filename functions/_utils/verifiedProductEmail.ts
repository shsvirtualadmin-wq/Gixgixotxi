import { normalizeValidEmail } from '../../src/lib/emailRecipientResolver';

export interface ProductEmailEnv {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}
export type ProductEmailResult = 'queued' | 'failed' | 'skipped';

// Called only from server-side product events after persistence and identity checks.
export async function sendVerifiedProductEmail(
  env: ProductEmailEnv,
  message: { to: string; subject: string; text: string; html?: string; key: string; headers?: Record<string, string> },
  fetcher: typeof fetch = fetch,
): Promise<ProductEmailResult> {
  const to = normalizeValidEmail(message.to);
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!to) return 'skipped';
  if (!apiKey) return 'failed';
  const from = env.EMAIL_FROM?.trim() || 'Boardly <no-reply@boardly.cfd>';
  try {
    const res = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': message.key,
      },
      body: JSON.stringify({ from, to: [to], subject: message.subject, text: message.text, ...(message.html ? { html: message.html } : {}), ...(message.headers ? { headers: message.headers } : {}) }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return 'failed';
    const result = await res.json().catch(() => null) as { id?: unknown } | null;
    return typeof result?.id === 'string' && result.id ? 'queued' : 'failed';
  } catch {
    return 'failed';
  }
}
