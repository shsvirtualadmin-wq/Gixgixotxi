// Use the same Cloudflare binding order when issuing and checking trusted devices.
export function resolveConfiguredAuthHmacSecret(env?: {
  OTP_HMAC_SECRET?: string;
  EMAIL_VERIFICATION_SECRET?: string;
  INTERNAL_EMAIL_SECRET?: string;
}): string | undefined {
  const local = typeof process !== 'undefined' ? process.env : undefined;
  return [env?.OTP_HMAC_SECRET, env?.EMAIL_VERIFICATION_SECRET, env?.INTERNAL_EMAIL_SECRET,
    local?.OTP_HMAC_SECRET, local?.EMAIL_VERIFICATION_SECRET, local?.INTERNAL_EMAIL_SECRET]
    .map(value => value?.trim()).find(Boolean);
}
