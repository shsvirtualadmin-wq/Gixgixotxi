export type PendingFormulaBookmark = { id: string; wasSaved: boolean };

type BookmarkResponse = { bookmarked: boolean; bookmarkedIds: string[] };

export async function runFormulaBookmarkUpdate(
  lock: { current: PendingFormulaBookmark | null },
  operation: PendingFormulaBookmark,
  request: (id: string) => Promise<BookmarkResponse>,
  callbacks: {
    pending: (operation: PendingFormulaBookmark | null) => void;
    success: (result: BookmarkResponse) => void;
    failure: (error: unknown) => void;
  },
) {
  // The toggle endpoint returns the full saved list. Serialize updates so a
  // duplicate click cannot undo a save, or apply an older complete list later.
  if (lock.current) return;
  lock.current = operation;
  callbacks.pending(operation);
  try {
    const result = await request(operation.id);
    callbacks.success(result);
  } catch (error) {
    callbacks.failure(error);
  } finally {
    lock.current = null;
    callbacks.pending(null);
  }
}

export function formulaBookmarkButtonState(
  id: string,
  title: string,
  saved: boolean,
  pending: PendingFormulaBookmark | null,
) {
  const busy = pending?.id === id;
  return {
    busy,
    disabled: Boolean(pending),
    text: busy ? (pending.wasSaved ? 'Removing…' : 'Saving…') : (saved ? 'Saved' : 'Save'),
    label: busy
      ? `${pending.wasSaved ? 'Removing' : 'Saving'} ${title}`
      : `${saved ? 'Unsave' : 'Save'} ${title}`,
  };
}
