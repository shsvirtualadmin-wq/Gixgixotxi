import { getDocs, limit, query, startAfter, type DocumentData, type Query, type QueryDocumentSnapshot } from 'firebase/firestore';

// Use a snapshot cursor (including the document ID tie-breaker). Stop fetching
// as soon as the consumer stops iterating.
export async function* documentPages<T extends DocumentData>(
  source: Query<T>, deadline = Infinity, maxRows = Infinity,
) {
  let cursor: QueryDocumentSnapshot<T> | undefined;
  let remaining = maxRows;
  while (remaining > 0) {
    if (Date.now() >= deadline) throw new Error('Page request timed out');
    const size = Math.min(20, remaining);
    const page = await getDocs(query(source, ...(cursor ? [startAfter(cursor)] : []), limit(size)));
    if (page.empty) return;
    const last = page.docs[page.docs.length - 1];
    if (cursor && cursor.id === last.id) throw new Error('Repeated Firestore cursor');
    yield page.docs;
    if (page.size < size) return;
    cursor = last;
    remaining -= page.size;
  }
}

// Only for complete, explicitly requested reports or filtered aggregates.
// UI feeds have their own cursors and must not call this collector.
export async function collectReportPages<T extends DocumentData>(source: Query<T>, timeoutMs = 30000, maxRows = Infinity) {
  const docs: QueryDocumentSnapshot<T>[] = [];
  for await (const page of documentPages(source, Date.now() + timeoutMs, maxRows)) docs.push(...page);
  return { docs, size: docs.length, empty: !docs.length };
}
