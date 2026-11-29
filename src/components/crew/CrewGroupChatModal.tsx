import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type BoardlyCrew,
  type CrewChatMessage,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import { CrewPresetAvatar } from './CrewAvatar';
import { UnifiedChatRoom, type UnifiedChatMessage } from '@/components/chat/v2/UnifiedChatRoom';
import { ChatIcon } from '@/components/chat/v2/ChatIcons';
import { compressImageToDataUrl, formatFileSize } from '@/components/chat/v2/chatSettingsStore';
import type { ChatMessageMedia } from '@/services/userStickersService';
import { formatChatPreview, sanitizeMediaCaption } from '@/utils/chatMediaPreview';

const CREW_ONLINE_WINDOW_MS = 5 * 60 * 1000;
const CREW_TYPING_WINDOW_MS = 8 * 1000;

interface CrewGroupChatModalProps {
  open: boolean;
  crew: BoardlyCrew;
  currentUid: string;
  isPlus: boolean;
  /** True for crew captain/admin (senders can always delete their own messages too) */
  canDeleteMessages: boolean;
  messages: CrewChatMessage[];
  hasOlder: boolean;
  loadingOlder: boolean;
  readStates: Record<string, CrewReadState>;
  onClose: () => void;
  onLoadOlder: () => Promise<void>;
  onSendText: (
    text: string,
    replyTo?: { id: string; text: string; senderName?: string } | null
  ) => Promise<void>;
  onSendMedia: (
    media: ChatMessageMedia,
    replyTo?: { id: string; text: string; senderName?: string } | null,
    caption?: string
  ) => Promise<void>;
  onTypingChange: (typing: boolean) => void;
  onDeleteMessage: (msgId: string) => Promise<void>;
  onRequireUpgrade: () => void;
  onOpenGifStudio: (mode?: 'make' | 'draw' | 'mine') => void;
  onCopyCode?: (code: string) => void;
  onToast?: (msg: string) => void;
  pickerRefreshSignal?: number;
}

/**
 * Crew chat built on the single shared UnifiedChatRoom (same flat header, bubbles,
 * sticky date pill, DM composer, long-press menu, and Emoji/GIF/Sticker picker as DMs)
 * while preserving Crew-only extras (sender name + avatar, member count, crew info).
 */
export const CrewGroupChatModal: React.FC<CrewGroupChatModalProps> = ({
  open,
  crew,
  currentUid,
  isPlus,
  canDeleteMessages,
  messages,
  hasOlder,
  loadingOlder,
  readStates,
  onClose,
  onLoadOlder,
  onSendText,
  onSendMedia,
  onTypingChange,
  onDeleteMessage,
  onRequireUpgrade,
  onOpenGifStudio,
  onCopyCode,
  onToast,
  pickerRefreshSignal = 0,
}) => {
  const [entered, setEntered] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [viewportStyle, setViewportStyle] = useState<React.CSSProperties>({});

  useEffect(() => {
    if (!open) {
      setEntered(false);
      setInfoOpen(false);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Mobile soft-keyboard visualViewport tracking (identical to DM)
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      setViewportStyle({
        height: `${vv.height}px`,
        top: `${vv.offsetTop}px`,
      });
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [open]);

  // Escape closes crew info first, then chat
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (infoOpen) {
        setInfoOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, infoOpen, onClose]);

  const now = Date.now();

  const onlineUids = useMemo(() => {
    const set = new Set<string>([currentUid]);
    for (const m of crew.members) {
      const rs = readStates[m.uid];
      if (rs && rs.onlineAtMs > 0 && now - rs.onlineAtMs <= CREW_ONLINE_WINDOW_MS) {
        set.add(m.uid);
      }
    }
    return set;
  }, [crew.members, readStates, currentUid, now]);

  const onlineCount = Math.max(1, onlineUids.size);

  const typingNames = useMemo(() => {
    const names: string[] = [];
    for (const rs of Object.values(readStates)) {
      if (rs.uid === currentUid) continue;
      if (rs.typingAtMs > 0 && now - rs.typingAtMs <= CREW_TYPING_WINDOW_MS) {
        names.push(rs.displayName || 'Someone');
      }
    }
    return names;
  }, [readStates, currentUid, now]);

  // Determine latest read timestamp among other members for blue ✓✓ ticks
  const maxOtherReadMs = useMemo(() => {
    let max = 0;
    for (const rs of Object.values(readStates)) {
      if (rs.uid === currentUid) continue;
      if (rs.lastReadAtMs > max) max = rs.lastReadAtMs;
    }
    return max;
  }, [readStates, currentUid]);

  // Map CrewChatMessage -> UnifiedChatMessage
  const unifiedMessages: UnifiedChatMessage[] = useMemo(() => {
    return messages.map((m) => {
      const isMe = m.senderId === currentUid;
      const resolvedMedia: ChatMessageMedia | null = m.media
        ? m.media
        : m.sticker?.url
        ? {
            kind: 'sticker',
            url: m.sticker.url,
            name: m.sticker.name || 'Sticker',
            stickerId: m.sticker.id,
          }
        : m.gif
        ? {
            kind: 'gif',
            url: m.gif.kind === 'file' ? m.gif.url : `boardly-gif://${m.gif.id}`,
            name: m.gif.kind === 'make' ? m.gif.text : 'GIF',
            gif: m.gif,
          }
        : null;

      return {
        id: m.id,
        senderId: m.senderId,
        senderName: m.senderName || 'Student',
        isMe,
        kind: 'msg',
        text: m.text || '',
        createdAtMs: m.createdAtMs,
        deliveryStatus:
          isMe && (maxOtherReadMs >= m.createdAtMs || crew.members.length <= 1)
            ? 'read'
            : 'sent',
        media: resolvedMedia,
        gif: m.gif || null,
        replyTo: m.replyTo
          ? {
              id: m.replyTo.id,
              text: formatChatPreview({ text: m.replyTo.text }),
              senderName: m.replyTo.senderName,
              senderIsMe: false,
            }
          : null,
        senderAvatarNode: !isMe ? (
          <CrewPresetAvatar
            seed={m.senderId}
            avatarKey={m.senderAvatarKey}
            avatarVariant={m.senderAvatarVariant}
            size={28}
          />
        ) : undefined,
      };
    });
  }, [messages, currentUid, maxOtherReadMs, crew.members.length]);

  const handlePhotoSelected = useCallback(
    async (file: File, caption?: string) => {
      try {
        const dataUrl = await compressImageToDataUrl(file);
        const cleanCaption = sanitizeMediaCaption(caption, 'image');
        await onSendMedia(
          {
            kind: 'image',
            url: dataUrl,
          },
          null,
          cleanCaption
        );
      } catch {
        onToast?.('Could not attach photo');
      }
    },
    [onSendMedia, onToast]
  );

  const handleDocSelected = useCallback(
    async (file: File) => {
      const sizeLabel = formatFileSize(file.size);
      await onSendText(`📄 ${file.name}${sizeLabel ? ` (${sizeLabel})` : ''}`);
    },
    [onSendText]
  );

  const memberCount = Math.max(crew.members.length, crew.memberCount || 0);
  const subtitle = `${memberCount} member${memberCount === 1 ? '' : 's'} · ${onlineCount} online`;

  return (
    <UnifiedChatRoom
      open={open}
      entered={entered}
      ariaLabel={`${crew.name} crew chat`}
      title={crew.name}
      subtitle={subtitle}
      subtitleOnline={onlineCount > 1}
      headerAvatar={
        <CrewPresetAvatar
          seed={crew.id}
          avatarKey={crew.avatarKey}
          avatarVariant={crew.avatarVariant}
          size={36}
        />
      }
      headerActions={
        <button
          type="button"
          className="msg-rb msg-hb"
          aria-label="Crew info"
          onClick={() => setInfoOpen(true)}
        >
          <ChatIcon name="info" size={20} />
        </button>
      }
      onBack={onClose}
      onHeaderClick={() => setInfoOpen(true)}
      viewportStyle={viewportStyle}
      messages={unifiedMessages}
      emptyMessage="No messages yet. Say hi to your crew."
      hasOlder={hasOlder}
      loadingOlder={loadingOlder}
      onLoadOlder={() => void onLoadOlder()}
      showSenderNames
      typingNames={typingNames}
      showReadReceipts
      isPlus={isPlus}
      canDeleteMessage={(m) => m.isMe || canDeleteMessages}
      onRequireUpgrade={onRequireUpgrade}
      onOpenGifStudio={onOpenGifStudio}
      onSendText={(text, replyTo) =>
        onSendText(
          text,
          replyTo
            ? { id: replyTo.id, text: replyTo.text, senderName: replyTo.senderName }
            : null
        )
      }
      onSendMedia={(media, replyTo) =>
        onSendMedia(
          media,
          replyTo
            ? { id: replyTo.id, text: replyTo.text, senderName: replyTo.senderName }
            : null
        )
      }
      onTypingChange={onTypingChange}
      onDeleteMessage={onDeleteMessage}
      onPhotoFileSelected={handlePhotoSelected}
      onDocFileSelected={handleDocSelected}
      onToast={onToast}
      pickerRefreshSignal={pickerRefreshSignal}
      extraPortals={
        infoOpen ? (
          <div
            className="msg-lp-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`${crew.name} info`}
            onClick={() => setInfoOpen(false)}
          >
            <div className="msg-crew-info-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="msg-stk-creator-hd">
                <b>Crew Info</b>
                <button
                  type="button"
                  className="msg-csb-btn"
                  aria-label="Close crew info"
                  onClick={() => setInfoOpen(false)}
                >
                  <ChatIcon name="x" size={18} />
                </button>
              </div>

              <div className="msg-crew-info-hero">
                <CrewPresetAvatar
                  seed={crew.id}
                  avatarKey={crew.avatarKey}
                  avatarVariant={crew.avatarVariant}
                  size={60}
                />
                <h3>{crew.name}</h3>
                <p>
                  {crew.track} · {subtitle}
                </p>
                {crew.code ? (
                  <button
                    type="button"
                    className="msg-crew-code-btn"
                    onClick={() => {
                      if (onCopyCode) {
                        onCopyCode(crew.code);
                      } else {
                        navigator.clipboard?.writeText(crew.code).catch(() => {});
                        onToast?.(`Invite code ${crew.code} copied`);
                      }
                    }}
                  >
                    Code: {crew.code} · Copy
                  </button>
                ) : null}
              </div>

              <div className="msg-crew-info-list">
                <div className="msg-picker-sec-hd">Members ({crew.members.length})</div>
                {crew.members.map((mem) => {
                  const isOnline = onlineUids.has(mem.uid);
                  return (
                    <div key={mem.uid} className="msg-crew-info-row">
                      <CrewPresetAvatar
                        seed={mem.uid}
                        avatarKey={mem.avatarKey}
                        avatarVariant={mem.avatarVariant}
                        size={34}
                      />
                      <div className="msg-crew-info-meta">
                        <b>
                          {mem.displayName}
                          {mem.uid === currentUid ? ' (You)' : ''}
                        </b>
                        <small className={isOnline ? 'on' : ''}>
                          {mem.role === 'captain' ? 'Captain' : 'Member'}
                          {isOnline ? ' · Online' : ''}
                        </small>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null
      }
    />
  );
};

export default CrewGroupChatModal;
