type BankIdentity = { id: string; name: string; slug: string };

const normalize = (value: string | null | undefined) =>
  (value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Older NUST hub links use NUST, while the question bank is stored as nust-net.
const legacyBankAliases: Readonly<Record<string, string>> = { nust: 'nust-net', net: 'nust-net' };

export function findPracticeUniversityBank<T extends BankIdentity>(
  banks: readonly T[], selection: string | null | undefined,
): T | undefined {
  const key = normalize(selection);
  if (!key) return undefined;
  const matches = (bank: T, against: string) =>
    [bank.slug, bank.id, bank.name].some((value) => normalize(value) === against);
  return banks.find((bank) => matches(bank, key)) ||
    (Object.hasOwn(legacyBankAliases, key) ? banks.find((bank) => matches(bank, legacyBankAliases[key])) : undefined);
}

export function selectPracticeUniversityBank<T extends BankIdentity & { mcq_count: number }>(
  banks: readonly T[], explicit: string | null, preferred: string,
): T | null {
  const requested = explicit?.trim();
  if (requested && normalize(requested) !== 'any') {
    // Never replace an explicitly linked exam with the first unrelated live bank.
    return findPracticeUniversityBank(banks, requested) ?? null;
  }

  return findPracticeUniversityBank(banks, preferred) ?? banks.find((bank) => bank.mcq_count > 0) ?? banks[0] ?? null;
}
