import type { AppNotification } from '../services/notificationService';
import { stripMarkdown } from './stripMarkdown';

export type InboxReadMode = 'all' | 'unread';

export function searchNotificationInbox(
  items: readonly AppNotification[],
  mode: InboxReadMode,
  query: string
): AppNotification[] {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase();
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (mode === 'unread' && item.read) return false;
    if (words.length === 0) return true;
    const text = normalize([item.title, item.message, item.authorName, item.publishedBy]
      .filter(Boolean).map((value) => stripMarkdown(value ?? '')).join(' '));
    return words.every((word) => text.includes(word));
  });
}
