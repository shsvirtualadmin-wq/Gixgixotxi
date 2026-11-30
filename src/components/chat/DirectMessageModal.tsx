import React, { useEffect, useState } from 'react';
import { t as translate, getActiveResolvedLanguage, getLanguageMeta } from '@/i18n';
import {
  subscribeOutgoingChatRequests,
  type ChatRequest,
} from '@/services/chatService';
import { MessagesHomeView } from './v2/MessagesHomeView';
import { ChatRoomView } from './v2/ChatRoomView';
import { ChatErrorBoundary } from './v2/ChatErrorBoundary';
import { resolveTimestampMs } from './v2/chatSettingsStore';

export interface TargetChatUser {
  uid: string;
  displayName: string;
  username?: string | null;
  avatar?: string | null;
  equippedAvatar?: string | null;
  frame?: string | null;
  equippedFrame?: string | null;
  role?: string;
  customRole?: string | null;
  photoURL?: string | null;
  proBadge?: any;
  lastMessageText?: string;
  lastMessageSenderId?: string;
  lastMessageAtMs?: number;
}

export interface DirectMessageModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional target user if opened from a profile's Message button */
  targetUser?: TargetChatUser | null;
  /** Alias for targetUser used by ProfileView */
  partner?: TargetChatUser | null;
  /** Initial tab when opened ('chat' | 'requests') */
  initialTab?: 'chat' | 'requests';
  /** Callback when request status changes so parent ProfileView can refresh button state */
  onPermissionChange?: () => void;
}

export interface FullScreenConversationViewProps {
  partner: TargetChatUser;
  conversationId?: string | null;
  onBack: () => void;
  onPermissionChange?: () => void;
  onNavigateProfile?: () => void;
}

export interface MessagesDashboardContentProps {
  initialTab?: 'chat' | 'requests';
  initialPartner?: TargetChatUser | null;
  initialConversationId?: string | null;
  initialRequestId?: string | null;
  onPermissionChange?: () => void;
  onCloseModal?: () => void;
}

export function formatRelativeTime(ms?: number, ts?: any): string {
  const timestamp = resolveTimestampMs(ms, ts);
  if (!timestamp) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return translate('common.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return translate('common.minutesAgo', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return translate('common.hoursAgo', { count: diffHr });
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return translate('common.daysAgo', { count: diffDays });
  const locale = getLanguageMeta(getActiveResolvedLanguage()).intlLocale;
  return new Date(timestamp).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
  });
}

export function formatBubbleTime(ms?: number, ts?: any): string {
  const timestamp = resolveTimestampMs(ms, ts);
  if (!timestamp) return translate('common.justNow');
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  const locale = getLanguageMeta(getActiveResolvedLanguage()).intlLocale;
  return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

export function formatDateDividerLabel(ms?: number, ts?: any): string {
  const timestamp = resolveTimestampMs(ms, ts);
  if (!timestamp) return translate('common.today');
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return translate('common.today');

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  if (timestamp >= startOfToday) return translate('common.today');
  if (timestamp >= startOfYesterday) return translate('common.yesterday');

  const locale = getLanguageMeta(getActiveResolvedLanguage()).intlLocale;
  return date.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

export function useOutgoingChatRequests(
  uid: string | null | undefined,
  retryNonce = 0,
  onError?: (err: any) => void
): ChatRequest[] {
  const [requests, setRequests] = useState<ChatRequest[]>([]);

  useEffect(() => {
    if (!uid) {
      setRequests([]);
      return;
    }
    return subscribeOutgoingChatRequests(uid, setRequests, onError);
  }, [uid, retryNonce, onError]);

  return requests;
}

export const FullScreenConversationView: React.FC<FullScreenConversationViewProps> = ({
  partner,
  conversationId,
  onBack,
  onPermissionChange,
  onNavigateProfile,
}) => {
  return (
    <ChatErrorBoundary
      chatLabel={partner?.displayName || 'this chat'}
      backLabel="Back to chats"
      onBack={onBack}
      resetKey={conversationId || partner?.uid || 'dm'}
    >
      <ChatRoomView
        partner={partner}
        conversationId={conversationId}
        onBack={onBack}
        onPermissionChange={onPermissionChange}
        onNavigateProfile={onNavigateProfile}
      />
    </ChatErrorBoundary>
  );
};

export const MessagesDashboardContent: React.FC<MessagesDashboardContentProps> = ({
  initialTab = 'chat',
  initialPartner = null,
  initialConversationId = null,
  initialRequestId = null,
  onPermissionChange,
  onCloseModal,
}) => {
  return (
    <MessagesHomeView
      initialTab={initialTab}
      initialPartner={initialPartner}
      initialConversationId={initialConversationId}
      initialRequestId={initialRequestId}
      onPermissionChange={onPermissionChange}
      onCloseModal={onCloseModal}
    />
  );
};

export const DirectMessageModal: React.FC<DirectMessageModalProps> = ({
  isOpen,
  onClose,
  targetUser,
  partner,
  initialTab = 'chat',
  onPermissionChange,
}) => {
  if (!isOpen) return null;

  const resolvedTarget = partner || targetUser || null;

  if (resolvedTarget) {
    return (
      <ChatErrorBoundary
        chatLabel={resolvedTarget?.displayName || 'this chat'}
        backLabel="Back to chats"
        onBack={onClose}
        resetKey={resolvedTarget?.uid || 'dm-modal'}
      >
        <ChatRoomView
          partner={resolvedTarget}
          onBack={onClose}
          onPermissionChange={onPermissionChange}
          onNavigateProfile={onClose}
        />
      </ChatErrorBoundary>
    );
  }

  return (
    <MessagesHomeView
      initialTab={initialTab}
      onPermissionChange={onPermissionChange}
      onCloseModal={onClose}
    />
  );
};

export default DirectMessageModal;
