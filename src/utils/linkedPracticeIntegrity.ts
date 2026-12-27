/** Partial multi-provider responses are not a complete question inventory.
 * Keep this check at the UI's read boundary rather than caching partial data. */
export function requireCompleteLinkedResult<T extends { storageComplete?: boolean }>(result: T): T {
  if (result.storageComplete === false) {
    throw new Error('A question store is unavailable. Please try again.');
  }
  return result;
}

export function requireLinkedInventory<T extends { storageComplete?: boolean; subjects: readonly { total: number }[] }>(result: T, expectedCount: number): T {
  requireCompleteLinkedResult(result);
  if (expectedCount > 0 && !result.subjects.some(subject => Number.isSafeInteger(subject.total) && subject.total > 0)) {
    throw new Error('Linked question inventory unavailable.');
  }
  return result;
}
