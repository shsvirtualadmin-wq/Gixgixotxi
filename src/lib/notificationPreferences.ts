export interface NotificationPreferences {
  testReminders: boolean;
  commonsActivity: boolean;
  streaksRewards: boolean;
  announcements: boolean;
}

export function parseNotificationPreferences(value: unknown): NotificationPreferences {
  const prefs = value && typeof value === 'object' ? value : {};
  const read = (key: string, legacyKey = key) => {
    const readKey = (name: string): unknown =>
      Object.prototype.hasOwnProperty.call(prefs, name)
        ? (prefs as Record<string, unknown>)[name]
        : undefined;
    const current = readKey(key);
    if (typeof current === 'boolean') return current;
    const legacy = readKey(legacyKey);
    return typeof legacy === 'boolean' ? legacy : true;
  };
  return {
    testReminders: read('testReminders'),
    commonsActivity: read('commonsActivity', 'commonsReplies'),
    streaksRewards: read('streaksRewards', 'streakAlerts'),
    announcements: read('announcements'),
  };
}
