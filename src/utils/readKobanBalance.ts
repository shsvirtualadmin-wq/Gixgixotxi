type BalanceDocument = Record<string, unknown> | null;

function amount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

// Positive wallet balances keep priority over the legacy private user mirror.
// A failed read is not evidence of zero; only completed reads can confirm it.
export async function readKobanBalance(
  walletRequest: Promise<BalanceDocument>,
  userRequest: Promise<BalanceDocument>
): Promise<number | null> {
  const wallet = walletRequest.then(data => ({ data, ok: true }), () => ({ data: null, ok: false }));
  const user = userRequest.then(data => ({ data, ok: true }), () => ({ data: null, ok: false }));
  const walletResult = await wallet;
  const walletBalance = amount(walletResult.data?.balance);
  if (walletBalance !== null && walletBalance > 0) return walletBalance;
  const userResult = await user;
  const userBalance = [amount(userResult.data?.kobans), amount(userResult.data?.kobanBalance)]
    .reduce<number | null>((best, value) => value === null ? best : Math.max(best ?? 0, value), null);
  if (userBalance !== null && userBalance > 0) return userBalance;
  return walletResult.ok && userResult.ok && (walletBalance === 0 || userBalance === 0) ? 0 : null;
}
