/** Never turn a temporary provider/projection outage into an authoritative smaller bank. */
export function requireCompleteUniversityCatalogue<T extends { storageComplete?: boolean; linkedCountsComplete?: boolean }>(payload: T): T {
  if (payload.storageComplete === false || payload.linkedCountsComplete === false) {
    throw new Error('Question bank counts are temporarily unavailable. Please retry.');
  }
  return payload;
}
