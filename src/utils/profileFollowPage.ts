// The profile counter and list can draw from different storage generations.
// A missing source is not an empty source, and a page is not a total.
export function resolveProfileFollowPage<Cursor, User>(
  owner: string,
  api: { ids: string[]; users: User[]; aliasMap: Record<string, string>; excludedAliasIds: string[]; nextOffset: number | null } | null,
  edges: { ids: string[]; next: Cursor | null } | null,
  cursor: { offset: number | null; after?: Cursor | null },
) {
  const firstPage = cursor.offset === 0 && cursor.after === undefined;
  const ids = new Set(api?.ids ?? []);
  for (const raw of edges?.ids ?? []) {
    const canonical = Object.hasOwn(api?.aliasMap ?? {}, raw) ? api!.aliasMap[raw] : raw;
    if (canonical !== owner && !api?.excludedAliasIds.includes(canonical)) ids.add(canonical);
  }
  const partial = (cursor.offset !== null && !api) || (cursor.after !== null && !edges);
  const exactTotal = firstPage && api && edges && api.nextOffset === null && edges.next === null
    ? ids.size
    : null;
  return {
    ids: [...ids],
    users: api?.users ?? [],
    exactTotal,
    partial,
    next: {
      offset: api ? api.nextOffset : cursor.offset,
      after: edges ? edges.next : cursor.after,
    },
  };
}
