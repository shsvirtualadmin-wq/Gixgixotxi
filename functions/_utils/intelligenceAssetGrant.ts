const COOKIE = 'boardly_intelligence_asset';
const PATH = '/intelligence-private/';
const MAX_AGE = 75;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type Seed = { BOARDLY_INTELLIGENCE_ASSET_SECRET?: string; OTP_HMAC_SECRET?: string };
export function intelligenceAssetSecret(env?: Seed): string | undefined {
  return env?.BOARDLY_INTELLIGENCE_ASSET_SECRET?.trim() || env?.OTP_HMAC_SECRET?.trim() || undefined;
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}
function signingKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(`boardly/intelligence-assets/v1:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export function clearIntelligenceAssetCookie(): string {
  return `${COOKIE}=; Path=${PATH}; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

export async function issueIntelligenceAssetCookie(request: Request, secret: string): Promise<string> {
  const expires = Math.floor(Date.now()/1000) + MAX_AGE;
  const payload = toBase64(encoder.encode(JSON.stringify([new URL(request.url).origin, expires])));
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret), encoder.encode(payload));
  return `${COOKIE}=${payload}.${toBase64(new Uint8Array(signature))}; Path=${PATH}; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
}

export async function hasIntelligenceAssetGrant(request: Request, secret?: string): Promise<boolean> {
  if (!secret || request.headers.get('Sec-Fetch-Site') === 'cross-site') return false;
  const value = request.headers.get('Cookie')?.split(';').map(field => field.trim())
    .find(field => field.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!value || value.length > 512 || !/^[\w-]+\.[\w-]+$/.test(value)) return false;
  try {
    const [payload, signature] = value.split('.');
    const valid = await crypto.subtle.verify('HMAC', await signingKey(secret), fromBase64(signature), encoder.encode(payload));
    if (!valid) return false;
    const parsed: unknown = JSON.parse(decoder.decode(fromBase64(payload)));
    if (!Array.isArray(parsed) || parsed.length !== 2 || parsed[0] !== new URL(request.url).origin ||
        typeof parsed[1] !== 'number' || !Number.isSafeInteger(parsed[1])) return false;
    const now = Math.floor(Date.now()/1000);
    return parsed[1] > now && parsed[1] <= now + MAX_AGE;
  } catch { return false; }
}
