// The caller must pass its verified role, never a profile/billing badge.
export function isOfficialArenaAnswerKeyAllowed(requested, verifiedAdmin) {
  return requested === true && verifiedAdmin === true;
}
