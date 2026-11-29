import { t as translate, getActiveResolvedLanguage, getLanguageMeta } from '@/i18n';

export const CHAT_THEME_COLORS = [
  '#d71921',
  '#2f6bff',
  '#7c3aed',
  '#16a34a',
  '#f97316',
  '#2d2d2b',
] as const;

export const CHAT_FONT_OPTIONS = [
  { label: 'Default', value: '' },
  { label: 'Doto', value: '"Doto","Courier New",monospace' },
  { label: 'Serif', value: 'Georgia,serif' },
  { label: 'Mono', value: '"Courier New",monospace' },
] as const;

export const DISAPPEARING_OPTIONS = [
  { ms: 0, label: 'Off' },
  { ms: 60_000, label: '1 minute' },
  { ms: 86_400_000, label: '24 hours' },
  { ms: 604_800_000, label: '7 days' },
] as const;

export const STICKER_LIST = [
  '👍',
  '❤️',
  '😂',
  '😮',
  '🔥',
  '🙏',
  '🎉',
  '💡',
  '📚',
  '😴',
  '🤯',
  '✅',
] as const;

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥'] as const;

export const MUTE_OPTIONS = [
  { label: '1 hour', durationMs: 60 * 60 * 1000 },
  { label: '8 hours', durationMs: 8 * 60 * 60 * 1000 },
  { label: 'Until I turn it back on', durationMs: Number.MAX_SAFE_INTEGER },
] as const;

export const REPORT_REASONS = [
  'Spam or scam',
  'Bullying or harassment',
  'Inappropriate content',
  'Something else',
] as const;

export interface ChatUserSettings {
  nick: string;
  myNick: string;
  disappearingMs: number;
  themeColor: string;
  fontFamily: string;
  readReceipts: boolean;
  showActiveStatus: boolean;
  mutedUntil: number; // 0 = not muted, MAX_SAFE_INTEGER = indefinitely
  restricted: boolean;
  blocked: boolean;
  statusEmoji: string;
}

export interface LocalReplyQuote {
  text: string;
  senderIsMe: boolean;
}

export interface LocalMediaItem {
  id: string;
  url: string;
  kind: 'image' | 'file';
  name: string;
  sizeBytes?: number;
  createdAtMs: number;
}

export interface LocalSystemNote {
  id: string;
  text: string;
  createdAtMs: number;
}

export interface ChatLocalMeta {
  reactions: Record<string, string>; // msgId -> emoji
  replies: Record<string, LocalReplyQuote>; // msgId -> quote
  deletedIds: string[]; // locally deleted msgIds
  expiresAt: Record<string, number>; // msgId -> expiresAtMs
  mediaByMsgId: Record<string, LocalMediaItem>; // msgId -> image/file preview
  systemNotes: LocalSystemNote[];
}

export const DEFAULT_CHAT_SETTINGS: ChatUserSettings = {
  nick: '',
  myNick: '',
  disappearingMs: 0,
  themeColor: '#d71921',
  fontFamily: '',
  readReceipts: true,
  showActiveStatus: true,
  mutedUntil: 0,
  restricted: false,
  blocked: false,
  statusEmoji: '',
};

const DEFAULT_META: ChatLocalMeta = {
  reactions: {},
  replies: {},
  deletedIds: [],
  expiresAt: {},
  mediaByMsgId: {},
  systemNotes: [],
};

const SETTINGS_EVENT = 'boardly:msg-settings-changed';

function settingsStorageKey(uid: string): string {
  return `boardly_msg_v2_settings_${uid || 'anon'}`;
}

function metaStorageKey(uid: string): string {
  return `boardly_msg_v2_meta_${uid || 'anon'}`;
}

export function getNameHue(name: string): number {
  const safe = String(name || 'B');
  let h = 0;
  for (const c of safe) {
    h = (h * 31 + c.charCodeAt(0)) % 360;
  }
  return h;
}

export function getNameInitial(name: string): string {
  const clean = String(name || '').trim();
  return clean ? clean[0].toUpperCase() : '?';
}

export function readAllChatSettings(uid: string): Record<string, ChatUserSettings> {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(settingsStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getChatSettings(uid: string, convId: string): ChatUserSettings {
  if (!uid || !convId) return { ...DEFAULT_CHAT_SETTINGS };
  const all = readAllChatSettings(uid);
  const existing = all[convId];
  const merged: ChatUserSettings = {
    ...DEFAULT_CHAT_SETTINGS,
    ...(existing && typeof existing === 'object' ? existing : {}),
  };
  if (merged.mutedUntil > 0 && merged.mutedUntil < Date.now()) {
    merged.mutedUntil = 0;
  }
  return merged;
}

export function updateChatSettings(
  uid: string,
  convId: string,
  patch: Partial<ChatUserSettings>
): ChatUserSettings {
  const next: ChatUserSettings = {
    ...getChatSettings(uid, convId),
    ...patch,
  };
  if (typeof window !== 'undefined' && uid && convId) {
    try {
      const all = readAllChatSettings(uid);
      all[convId] = next;
      window.localStorage.setItem(settingsStorageKey(uid), JSON.stringify(all));
      window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: { uid, convId } }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function isChatMuted(settings: ChatUserSettings): boolean {
  return settings.mutedUntil > Date.now();
}

export function subscribeChatSettingsChange(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(SETTINGS_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SETTINGS_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export function getChatLocalMeta(uid: string, convId: string): ChatLocalMeta {
  if (typeof window === 'undefined' || !uid || !convId) {
    return {
      reactions: {},
      replies: {},
      deletedIds: [],
      expiresAt: {},
      mediaByMsgId: {},
      systemNotes: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(metaStorageKey(uid));
    if (!raw) return { ...DEFAULT_META, reactions: {}, replies: {}, deletedIds: [], expiresAt: {}, mediaByMsgId: {}, systemNotes: [] };
    const parsed = JSON.parse(raw);
    const entry = parsed?.[convId];
    if (!entry || typeof entry !== 'object') {
      return { reactions: {}, replies: {}, deletedIds: [], expiresAt: {}, mediaByMsgId: {}, systemNotes: [] };
    }
    return {
      reactions: entry.reactions && typeof entry.reactions === 'object' ? entry.reactions : {},
      replies: entry.replies && typeof entry.replies === 'object' ? entry.replies : {},
      deletedIds: Array.isArray(entry.deletedIds) ? entry.deletedIds : [],
      expiresAt: entry.expiresAt && typeof entry.expiresAt === 'object' ? entry.expiresAt : {},
      mediaByMsgId: entry.mediaByMsgId && typeof entry.mediaByMsgId === 'object' ? entry.mediaByMsgId : {},
      systemNotes: Array.isArray(entry.systemNotes) ? entry.systemNotes : [],
    };
  } catch {
    return { reactions: {}, replies: {}, deletedIds: [], expiresAt: {}, mediaByMsgId: {}, systemNotes: [] };
  }
}

export function updateChatLocalMeta(
  uid: string,
  convId: string,
  updater: (prev: ChatLocalMeta) => ChatLocalMeta
): ChatLocalMeta {
  const prev = getChatLocalMeta(uid, convId);
  const next = updater(prev);
  if (typeof window !== 'undefined' && uid && convId) {
    try {
      const raw = window.localStorage.getItem(metaStorageKey(uid));
      const all = raw ? JSON.parse(raw) : {};
      all[convId] = next;
      window.localStorage.setItem(metaStorageKey(uid), JSON.stringify(all));
      window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: { uid, convId } }));
    } catch {
      // Ignore storage quota errors (e.g., large base64 images)
    }
  }
  return next;
}

export function formatDisappearingLabel(ms: number): string {
  const found = DISAPPEARING_OPTIONS.find((o) => o.ms === ms);
  return found ? found.label : 'Off';
}

export function resolveTimestampMs(ms?: number, ts?: any): number {
  if (typeof ms === 'number' && ms > 0) return ms;
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function formatListTimestamp(ms?: number, ts?: any): string {
  const timestamp = resolveTimestampMs(ms, ts);
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const sevenDaysAgo = startOfToday - 6 * 86_400_000;
  const locale = getLanguageMeta(getActiveResolvedLanguage()).intlLocale;

  if (timestamp >= startOfToday) {
    return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  }
  if (timestamp >= startOfYesterday) {
    return translate('common.yesterday');
  }
  if (timestamp >= sevenDaysAgo) {
    return date.toLocaleDateString(locale, { weekday: 'short' });
  }
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Downscales a picked image file to a crisp JPEG/WebP data URL so it can be
 * displayed smoothly in bubbles and Shared Media without exceeding storage limits.
 */
export function compressImageToDataUrl(file: File, maxDim = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result || ''));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        } catch {
          resolve(String(reader.result || ''));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
