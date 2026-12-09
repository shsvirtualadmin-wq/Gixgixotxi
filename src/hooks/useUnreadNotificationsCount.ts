import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  getNotificationStoreSnapshot,
  subscribeToUnreadNotifications,
} from '@/services/notificationService';

export function useUnreadNotificationsCount(): number {
  const { user } = useAuth();
  const userId = user?.uid ?? '';
  const [unread, setUnread] = useState(() => ({
    userId,
    count: getNotificationStoreSnapshot(userId).unreadCount,
  }));

  useEffect(() => {
    if (!userId) {
      setUnread({ userId: '', count: 0 });
      return;
    }
    return subscribeToUnreadNotifications(userId, (count) => {
      setUnread({ userId, count });
    });
  }, [userId]);

  // Effects subscribe after rendering; never show the previous account's badge.
  return unread.userId === userId ? unread.count : 0;
}
