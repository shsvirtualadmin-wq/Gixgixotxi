import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChatIcon } from './ChatIcons';
import { ChatMathText } from './ChatMathText';
import { PhotoLightbox } from './ChatSheets';
import { ChatMediaPicker, type PickerTab } from './ChatMediaPicker';
import { MediaLongPressSheet, type MessageLongPressTarget } from './MediaLongPressSheet';
import { GifRenderer } from '@/components/crew/GifRenderer';
import { UserTierBadge } from '@/components/ui/PlusBadge';
import type { CrewGifPayload } from '@/services/boardlyCrewService';
import {
  deleteLastGrapheme,
  saveUserStickerRecord,
  type ChatMessageMedia,
} from '@/services/userStickersService';
import {
  formatChatPreview,
  getCleanMediaBubbleCaption,
  type MediaPreviewKind,
} from '@/utils/chatMediaPreview';

export interface UnifiedChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  isMe: boolean;
  kind?: 'msg' | 'sys';
  text: string;
  createdAtMs: number;
  deliveryStatus?: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  media?: ChatMessageMedia | null;
  gif?: CrewGifPayload | null;
  replyTo?: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null;
  reaction?: string | null;
  /** Optional custom avatar element for other members (e.g. CrewPresetAvatar or DM photo/initial) */
  senderAvatarNode?: React.ReactNode;
  senderPlusBadge?: number | null;
  senderProBadge?: string | null;
}

export interface UnifiedChatRoomProps {
  open: boolean;
  entered?: boolean;
  ariaLabel: string;
  // Flat DM-style Header
  title: string;
  titleBadge?: React.ReactNode;
  subtitle: string;
  subtitleOnline?: boolean;
  headerAvatar: React.ReactNode;
  headerActions?: React.ReactNode;
  onBack: () => void;
  onHeaderClick?: () => void;
  // Styling hooks (DM themes / fonts)
  themeColor?: string;
  fontFamily?: string;
  isCharcoalTheme?: boolean;
  viewportStyle?: React.CSSProperties;
  // Optional slots
  topBanner?: React.ReactNode;
  introSlot?: React.ReactNode;
  composerGateSlot?: React.ReactNode;
  extraPortals?: React.ReactNode;
  // Messages & pagination
  messages: UnifiedChatMessage[];
  emptyMessage?: string;
  hasOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
  /** Show sender name above other members' message groups (used in Crew chat) */
  showSenderNames?: boolean;
  /** Optional typing indicator names */
  typingNames?: string[];
  /** Show read receipts (blue ✓✓) on sent messages */
  showReadReceipts?: boolean;
  /** Search highlight query (DM in-chat search) */
  searchHighlightQuery?: string;
  /** IDs currently animating out on delete */
  deletingIds?: Set<string>;
  // Permissions & PLUS
  isPlus: boolean;
  canDeleteMessage: (msg: UnifiedChatMessage) => boolean;
  onRequireUpgrade: () => void;
  onOpenGifStudio?: (mode?: 'make' | 'draw' | 'mine') => void;
  // Composer & message actions
  onSendText: (
    text: string,
    replyTo: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null
  ) => void | Promise<void>;
  onSendMedia: (
    media: ChatMessageMedia,
    replyTo: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null
  ) => void | Promise<void>;
  onTypingChange?: (typing: boolean) => void;
  onDeleteMessage: (msgId: string) => void | Promise<void>;
  onReactMessage?: (msgId: string, emoji: string) => void;
  onPhotoFileSelected?: (file: File, caption?: string) => void | Promise<void>;
  onDocFileSelected?: (file: File) => void | Promise<void>;
  onVoiceSend?: (durationSec: number) => void | Promise<void>;
  onOpenPlusMenu?: () => void;
  onToast?: (msg: string) => void;
  pickerRefreshSignal?: number;
  toastMsg?: string | null;
}

function formatDayPillLabel(ms: number): string {
  const d = new Date(ms || Date.now());
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((today - target) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getDayKey(ms: number): string {
  const d = new Date(ms || Date.now());
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatClock(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const UnifiedChatRoom: React.FC<UnifiedChatRoomProps> = ({
  open,
  entered = true,
  ariaLabel,
  title,
  titleBadge,
  subtitle,
  subtitleOnline = false,
  headerAvatar,
  headerActions,
  onBack,
  onHeaderClick,
  themeColor = '#d71921',
  fontFamily = 'inherit',
  isCharcoalTheme = false,
  viewportStyle,
  topBanner,
  introSlot,
  composerGateSlot,
  extraPortals,
  messages,
  emptyMessage = 'No messages yet. Say hi!',
  hasOlder = false,
  loadingOlder = false,
  onLoadOlder,
  showSenderNames = false,
  typingNames = [],
  showReadReceipts = true,
  searchHighlightQuery = '',
  deletingIds,
  isPlus,
  canDeleteMessage,
  onRequireUpgrade,
  onOpenGifStudio,
  onSendText,
  onSendMedia,
  onTypingChange,
  onDeleteMessage,
  onReactMessage,
  onPhotoFileSelected,
  onDocFileSelected,
  onVoiceSend,
  onOpenPlusMenu,
  onToast,
  pickerRefreshSignal = 0,
  toastMsg,
}) => {
  const [draft, setDraft] = useState('');
  const [sendBumpKey, setSendBumpKey] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>('emoji');
  const [localRefreshSignal, setLocalRefreshSignal] = useState(0);
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    text: string;
    senderName?: string;
    senderIsMe?: boolean;
  } | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [longPressTarget, setLongPressTarget] = useState<MessageLongPressTarget | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [lightboxGif, setLightboxGif] = useState<CrewGifPayload | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [heartBursts, setHeartBursts] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const [localReactions, setLocalReactions] = useState<Record<string, string>>({});

  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const recStartRef = useRef<number>(0);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const lpTimerRef = useRef<number | null>(null);
  const lpFiredRef = useRef(false);
  const lpStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const prevLenRef = useRef(0);
  const typingTimerRef = useRef<number | null>(null);

  const isNearBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Defensive filter so a malformed message object can never crash the thread
  const safeMessages = useMemo(
    () =>
      Array.isArray(messages)
        ? messages.filter(
            (m): m is UnifiedChatMessage => Boolean(m && typeof m === 'object' && m.id)
          )
        : [],
    [messages]
  );

  useEffect(() => {
    if (!open) return;
    if (prevLenRef.current === 0 && safeMessages.length > 0) {
      requestAnimationFrame(() => scrollToBottom(false));
    } else if (safeMessages.length > prevLenRef.current && isNearBottom()) {
      requestAnimationFrame(() => scrollToBottom(true));
    }
    prevLenRef.current = safeMessages.length;
  }, [open, safeMessages.length, isNearBottom, scrollToBottom]);

  useEffect(() => {
    if (!open) {
      setPickerOpen(false);
      setLongPressTarget(null);
      setLightboxImageUrl(null);
      setLightboxGif(null);
      prevLenRef.current = 0;
    }
  }, [open]);

  const syncTextareaHeight = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }, []);

  // Group messages by day so sticky date pills scroll cleanly under the flat header
  const daySections = useMemo(() => {
    const sections: Array<{
      dayKey: string;
      label: string;
      items: UnifiedChatMessage[];
    }> = [];
    for (const msg of safeMessages) {
      const ts = Number(msg.createdAtMs || Date.now());
      const key = getDayKey(ts);
      let sec = sections[sections.length - 1];
      if (!sec || sec.dayKey !== key) {
        sec = { dayKey: key, label: formatDayPillLabel(ts), items: [] };
        sections.push(sec);
      }
      sec.items.push(msg);
    }
    return sections;
  }, [safeMessages]);

  const handleSendDraft = useCallback(() => {
    const clean = draft.trim();
    if (!clean) return;
    const activeReply = replyingTo;
    setDraft('');
    setReplyingTo(null);
    onTypingChange?.(false);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    void onSendText(clean, activeReply);
    requestAnimationFrame(() => scrollToBottom(true));
  }, [draft, replyingTo, onSendText, onTypingChange, scrollToBottom]);

  const handlePickerSendMedia = useCallback(
    (media: ChatMessageMedia) => {
      const activeReply = replyingTo;
      setReplyingTo(null);
      void onSendMedia(media, activeReply);
      requestAnimationFrame(() => scrollToBottom(true));
    },
    [replyingTo, onSendMedia, scrollToBottom]
  );

  const handleMicToggle = useCallback(() => {
    if (!isRecording) {
      setIsRecording(true);
      recStartRef.current = Date.now();
      onToast?.('Recording voice note… tap mic again to send');
    } else {
      setIsRecording(false);
      const secs = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
      if (onVoiceSend) {
        void onVoiceSend(secs);
      } else {
        void onSendText('🎤 Voice message', replyingTo);
        setReplyingTo(null);
      }
    }
  }, [isRecording, onVoiceSend, onSendText, replyingTo, onToast]);

  const handleReaction = useCallback(
    (msgId: string, emoji: string) => {
      if (onReactMessage) {
        onReactMessage(msgId, emoji);
      } else {
        setLocalReactions((prev) => ({
          ...prev,
          [msgId]: prev[msgId] === emoji ? '' : emoji,
        }));
      }
    },
    [onReactMessage]
  );

  const openMessageLongPress = useCallback(
    (entry: UnifiedChatMessage) => {
      if (entry.kind === 'sys') return;
      const resolvedGif = entry.gif || (entry.media?.kind === 'gif' ? entry.media.gif : null) || null;
      const mediaKind = entry.media?.kind || (resolvedGif ? 'gif' : null);
      const mediaUrl =
        entry.media?.url ||
        (resolvedGif && resolvedGif.kind === 'file' ? resolvedGif.url : '') ||
        (resolvedGif ? `boardly-gif://${resolvedGif.id}` : '');

      setLongPressTarget({
        mode: 'message',
        messageId: entry.id,
        text: entry.text,
        isMe: entry.isMe,
        senderName: entry.senderName,
        mediaKind,
        mediaUrl,
        mediaName: entry.media?.name || (mediaKind === 'gif' ? 'GIF' : 'Sticker'),
        gif: resolvedGif,
        canDelete: canDeleteMessage(entry),
        canSaveMedia: mediaKind === 'sticker' || mediaKind === 'gif',
      });
    },
    [canDeleteMessage]
  );

  const clearLpTimer = () => {
    if (lpTimerRef.current !== null) {
      window.clearTimeout(lpTimerRef.current);
      lpTimerRef.current = null;
    }
  };

  const handleSaveReceivedMedia = useCallback(
    async (target: MessageLongPressTarget, asFavorite = false) => {
      if (!target.mediaKind || (target.mediaKind !== 'sticker' && target.mediaKind !== 'gif')) {
        return;
      }
      const url = target.mediaUrl || (target.gif ? `boardly-gif://${target.gif.id}` : '');
      if (!url) return;
      try {
        await saveUserStickerRecord({
          type: target.mediaKind === 'gif' ? 'gif' : 'sticker',
          source: 'saved',
          url,
          name: target.mediaName || (target.mediaKind === 'gif' ? 'Saved GIF' : 'Saved sticker'),
          payload: target.gif || null,
          is_favorite: asFavorite,
          markUsed: false,
        });
        setLocalRefreshSignal((n) => n + 1);
        onToast?.(asFavorite ? 'Saved & added to favorites' : 'Saved to my stickers');
      } catch (err: any) {
        onToast?.(err?.message || 'Could not save to your stickers');
      }
    },
    [onToast]
  );

  const handleBubbleTap = useCallback(
    (entry: UnifiedChatMessage, e: React.MouseEvent) => {
      if (entry.kind === 'sys') return;
      if (lpFiredRef.current) {
        lpFiredRef.current = false;
        return;
      }
      const now = Date.now();
      if (lastTapRef.current && lastTapRef.current.id === entry.id && now - lastTapRef.current.at < 300) {
        lastTapRef.current = null;
        handleReaction(entry.id, '❤️');
        const id = now + Math.random();
        setHeartBursts((prev) => [...prev, { id, x: e.clientX, y: e.clientY }]);
        window.setTimeout(() => {
          setHeartBursts((prev) => prev.filter((b) => b.id !== id));
        }, 720);
        return;
      }
      lastTapRef.current = { id: entry.id, at: now };
    },
    [handleReaction]
  );

  const hasText = draft.trim().length > 0;

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="msg-portal">
      <div
        className={`msg-ov${entered ? ' on' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        style={
          {
            '--msg-mc': themeColor || '#d71921',
            '--msg-cf': fontFamily || 'inherit',
            ...viewportStyle,
          } as React.CSSProperties
        }
      >
        {/* Flat Shared Header (DM & Crew — never overlaps message stream) */}
        <header className="msg-ovh">
          <div className="msg-ovh-in">
            <button
              type="button"
              className="msg-rb msg-hb"
              aria-label="Back"
              onClick={onBack}
            >
              <ChatIcon name="back" size={20} />
            </button>

            <button
              type="button"
              className="msg-crp"
              onClick={onHeaderClick}
              disabled={!onHeaderClick}
            >
              {headerAvatar}
              <div className="msg-crp-meta">
                <b className="inline-flex items-center gap-1.5 min-w-0">
                  <span className="truncate">{title}</span>
                  {titleBadge}
                </b>
                <small className={subtitleOnline ? 'on' : ''}>{subtitle}</small>
              </div>
            </button>

            {headerActions}
          </div>
        </header>

        {/* Optional Banner (e.g. DM in-chat search bar) */}
        {topBanner}

        {/* Scrollable Message Thread (sticky date pills scroll cleanly under flat header) */}
        <div
          ref={listRef}
          className="msg-ovb"
          aria-live="polite"
          onScroll={() => setShowScrollDown(!isNearBottom())}
          onClick={() => {
            if (pickerOpen) setPickerOpen(false);
          }}
        >
          {introSlot}

          {hasOlder && onLoadOlder ? (
            <button
              type="button"
              className="msg-older-btn"
              disabled={loadingOlder}
              onClick={onLoadOlder}
            >
              {loadingOlder ? 'Loading…' : 'Load earlier messages'}
            </button>
          ) : null}

          {safeMessages.length === 0 ? (
            <div className="msg-empty-thread">{emptyMessage}</div>
          ) : (
            daySections.map((section) => (
              <div key={section.dayKey} className="msg-day-sec">
                <div className="msg-dsep-wrap">
                  <div className="msg-dsep">{section.label}</div>
                </div>

                {section.items.map((entry, idx) => {
                  const prev = idx > 0 ? section.items[idx - 1] : null;
                  const next = idx < section.items.length - 1 ? section.items[idx + 1] : null;
                  const isSys = entry.kind === 'sys';
                  const isMe = entry.isMe;
                  const isFirstInGroup =
                    isSys || !prev || prev.kind === 'sys' || prev.senderId !== entry.senderId;
                  const isLastInGroup =
                    isSys || !next || next.kind === 'sys' || next.senderId !== entry.senderId;

                  const resolvedGif =
                    entry.gif || (entry.media?.kind === 'gif' ? entry.media.gif : null) || null;
                  const isSticker = entry.media?.kind === 'sticker' && Boolean(entry.media.url);
                  const isGif =
                    Boolean(resolvedGif) || (entry.media?.kind === 'gif' && Boolean(entry.media.url));
                  const isImage = entry.media?.kind === 'image' && Boolean(entry.media.url);
                  const isFile = entry.media?.kind === 'file';
                  const reaction = entry.reaction ?? localReactions[entry.id] ?? '';
                  const isDeleting = deletingIds?.has(entry.id) ?? false;

                  const readTick =
                    entry.deliveryStatus === 'failed' ? (
                      <span className="fail">Failed</span>
                    ) : entry.deliveryStatus === 'sending' ? (
                      <span>…</span>
                    ) : showReadReceipts && entry.deliveryStatus === 'read' ? (
                      <span className="rd">✓✓</span>
                    ) : (
                      <span>✓</span>
                    );

                  const pointerProps = isSys
                    ? {}
                    : {
                        onPointerDown: (e: React.PointerEvent) => {
                          if (e.button === 2) return;
                          lpFiredRef.current = false;
                          lpStartPosRef.current = { x: e.clientX, y: e.clientY };
                          clearLpTimer();
                          lpTimerRef.current = window.setTimeout(() => {
                            lpFiredRef.current = true;
                            openMessageLongPress(entry);
                          }, 420);
                        },
                        onPointerMove: (e: React.PointerEvent) => {
                          if (lpTimerRef.current === null) return;
                          if (
                            Math.hypot(
                              e.clientX - lpStartPosRef.current.x,
                              e.clientY - lpStartPosRef.current.y
                            ) > 10
                          ) {
                            clearLpTimer();
                          }
                        },
                        onPointerUp: clearLpTimer,
                        onPointerCancel: clearLpTimer,
                        onContextMenu: (e: React.MouseEvent) => {
                          e.preventDefault();
                          clearLpTimer();
                          openMessageLongPress(entry);
                        },
                      };

                  return (
                    <div
                      key={entry.id}
                      className={`msg-mg ${isSys ? 'sys' : isMe ? 'me' : 'fr'}${
                        isDeleting ? ' gone' : ''
                      }`}
                    >
                      {/* Crew-only sender name above first message in other member's group */}
                      {showSenderNames && !isSys && !isMe && isFirstInGroup ? (
                        <div className="msg-sender-name inline-flex items-center gap-1.5">
                          <span>{entry.senderName}</span>
                          <UserTierBadge
                            plusBadgeId={entry.senderPlusBadge}
                            proBadgeDesign={entry.senderProBadge}
                            size="sm"
                            listMode
                          />
                        </div>
                      ) : null}

                      {/* 28px avatar beside last bubble in other member's group */}
                      {!isSys && !isMe && isLastInGroup && entry.senderAvatarNode ? (
                        <div className="msg-mav-slot">{entry.senderAvatarNode}</div>
                      ) : null}

                      {/* Quoted reply snippet */}
                      {entry.replyTo && !isSys ? (
                        <>
                          <div className="msg-rl">
                            {isMe
                              ? `You replied${
                                  entry.replyTo.senderName ? ` to ${entry.replyTo.senderName}` : ''
                                }`
                              : `Replied${
                                  entry.replyTo.senderName ? ` to ${entry.replyTo.senderName}` : ''
                                }`}
                          </div>
                          <div className="msg-qt">
                            {formatChatPreview({ text: entry.replyTo.text })}
                          </div>
                        </>
                      ) : null}

                      {/* Message Content: Sticker (transparent, no bubble) | GIF (max 60% width, no stray pill) | Bubble */}
                      {isSticker ? (
                        <div
                          className="msg-stk-wrap"
                          {...pointerProps}
                          onClick={(e) => handleBubbleTap(entry, e)}
                        >
                          <img
                            src={entry.media!.url}
                            alt={entry.media!.name || 'Sticker'}
                            className="msg-stk-img"
                            loading="lazy"
                            draggable={false}
                          />
                        </div>
                      ) : isGif ? (
                        <div
                          className="msg-gif-wrap"
                          {...pointerProps}
                          onClick={(e) => {
                            if (lpFiredRef.current) {
                              lpFiredRef.current = false;
                              return;
                            }
                            e.stopPropagation();
                            if (resolvedGif && resolvedGif.kind !== 'file') {
                              setLightboxGif(resolvedGif);
                            } else {
                              const url =
                                (resolvedGif && resolvedGif.kind === 'file'
                                  ? resolvedGif.url
                                  : entry.media?.url) || '';
                              if (url) setLightboxImageUrl(url);
                            }
                          }}
                        >
                          {resolvedGif ? (
                            <GifRenderer gif={resolvedGif} />
                          ) : (
                            <img
                              src={entry.media!.url}
                              alt={entry.media!.name || 'GIF'}
                              className="msg-gif-img"
                              loading="lazy"
                              draggable={false}
                            />
                          )}
                        </div>
                      ) : (
                        <div
                          className={`msg-bb${isMe && isCharcoalTheme ? ' is-charcoal' : ''}`}
                          {...pointerProps}
                          onClick={(e) => handleBubbleTap(entry, e)}
                        >
                          {isImage ? (
                            <img
                              className="msg-att-img"
                              src={entry.media!.url}
                              alt={entry.media!.name || 'Photo'}
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxImageUrl(entry.media!.url);
                              }}
                            />
                          ) : null}
                          {isFile ? (
                            <div className="msg-att-file">
                              <ChatIcon name="file" size={16} />
                              <span>{entry.media?.name || 'Attachment'}</span>
                            </div>
                          ) : null}
                          {(() => {
                            const safeText = typeof entry.text === 'string' ? entry.text : '';
                            const bubbleText = isImage
                              ? getCleanMediaBubbleCaption(safeText, 'image')
                              : safeText ||
                                (entry.media?.kind === 'voice'
                                  ? `🎤 Voice message${entry.media.label ? ` · ${entry.media.label}` : ''}`
                                  : entry.media?.kind === 'sticker'
                                  ? '🏷 Sticker'
                                  : entry.media?.kind === 'gif'
                                  ? '🎞 GIF'
                                  : '');
                            if (!bubbleText && !isImage && !isFile) {
                              return <span className="opacity-60">Message unavailable</span>;
                            }
                            if (!bubbleText) return null;
                            return (
                              <ChatMathText
                                text={bubbleText}
                                searchQuery={searchHighlightQuery}
                              />
                            );
                          })()}
                        </div>
                      )}

                      {/* Corner reaction chip */}
                      {reaction && !isSys ? <span className="msg-rc">{reaction}</span> : null}

                      {/* Timestamp + blue read ticks on last bubble of group */}
                      {!isSys && isLastInGroup ? (
                        <div className="msg-mt">
                          <span>{formatClock(entry.createdAtMs)}</span>
                          {isMe ? readTick : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))
          )}

          {/* Typing indicator */}
          {typingNames.length > 0 ? (
            <div className="msg-typ-wrap">
              <div className="msg-typ" aria-label={`${typingNames.join(', ')} typing`}>
                <i />
                <i />
                <i />
              </div>
              <small className="msg-typ-lbl">
                {typingNames.length === 1
                  ? `${typingNames[0]} is typing…`
                  : `${typingNames.slice(0, 2).join(', ')} are typing…`}
              </small>
            </div>
          ) : null}
        </div>

        {/* Scroll-to-latest button */}
        <button
          type="button"
          className={`msg-cdn${showScrollDown ? ' on' : ''}`}
          aria-label="Scroll to latest"
          onClick={() => scrollToBottom(true)}
        >
          <ChatIcon name="down" size={20} />
        </button>

        {/* Shared DM Composer Bar */}
        <div className="msg-cmp">
          {composerGateSlot ? (
            composerGateSlot
          ) : (
            <>
              {replyingTo ? (
                <div className="msg-crep">
                  <span>
                    Replying to{' '}
                    {replyingTo.senderIsMe ? 'yourself' : replyingTo.senderName || title}:{' '}
                    {formatChatPreview({ text: replyingTo.text })}
                  </span>
                  <button
                    type="button"
                    className="msg-csb-btn"
                    aria-label="Cancel reply"
                    onClick={() => setReplyingTo(null)}
                  >
                    <ChatIcon name="x" size={16} />
                  </button>
                </div>
              ) : null}

              <div className="msg-cmp-row">
                <button
                  type="button"
                  className="msg-cmp-btn cam"
                  aria-label="Camera"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <ChatIcon name="cam" size={20} />
                </button>

                <textarea
                  ref={textareaRef}
                  className="msg-tin"
                  rows={1}
                  value={draft}
                  placeholder={isRecording ? '● Recording… tap mic to send' : 'Message…'}
                  aria-label="Message"
                  onFocus={() => setPickerOpen(false)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft(val);
                    setSendBumpKey((k) => k + 1);
                    requestAnimationFrame(syncTextareaHeight);
                    if (onTypingChange) {
                      onTypingChange(val.trim().length > 0);
                      if (typingTimerRef.current !== null) {
                        window.clearTimeout(typingTimerRef.current);
                      }
                      typingTimerRef.current = window.setTimeout(() => {
                        onTypingChange(false);
                      }, 3500);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendDraft();
                    }
                  }}
                />

                {hasText ? (
                  <>
                    <button
                      type="button"
                      className={`msg-cmp-btn${pickerOpen ? ' on' : ''}`}
                      aria-label="Emoji, GIF, and Stickers"
                      onClick={() => setPickerOpen((v) => !v)}
                    >
                      <ChatIcon name="stk" size={20} />
                    </button>
                    <button
                      key={sendBumpKey > 0 ? 'snd-active' : 'snd'}
                      type="button"
                      className={`msg-cmp-btn snd${sendBumpKey > 1 ? ' bmp' : ''}`}
                      aria-label="Send"
                      onClick={handleSendDraft}
                    >
                      <ChatIcon name="send" size={19} />
                    </button>
                  </>
                ) : (
                  <span className="msg-cix">
                    <button
                      type="button"
                      className={`msg-cmp-btn${isRecording ? ' rec' : ''}`}
                      aria-label="Voice message"
                      onClick={handleMicToggle}
                    >
                      <ChatIcon name="mic" size={20} />
                    </button>
                    <button
                      type="button"
                      className="msg-cmp-btn"
                      aria-label="Attach photo"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <ChatIcon name="img" size={20} />
                    </button>
                    <button
                      type="button"
                      className={`msg-cmp-btn${pickerOpen ? ' on' : ''}`}
                      aria-label="Emoji, GIF, and Stickers"
                      onClick={() => {
                        setPickerTab('emoji');
                        setPickerOpen((v) => !v);
                      }}
                    >
                      <ChatIcon name="stk" size={20} />
                    </button>
                    <button
                      type="button"
                      className="msg-cmp-btn"
                      aria-label="More"
                      onClick={() => {
                        if (onOpenPlusMenu) {
                          onOpenPlusMenu();
                        } else {
                          docInputRef.current?.click();
                        }
                      }}
                    >
                      <ChatIcon name="plus" size={20} />
                    </button>
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* WhatsApp-Style Keyboard-Height Emoji / GIF / Sticker Picker */}
        <ChatMediaPicker
          open={pickerOpen && !composerGateSlot}
          isPlus={isPlus}
          initialTab={pickerTab}
          onClose={() => setPickerOpen(false)}
          onInsertEmoji={(emoji) => {
            setDraft((prev) => `${prev}${emoji}`);
            requestAnimationFrame(syncTextareaHeight);
          }}
          onBackspaceEmoji={() => {
            setDraft((prev) => deleteLastGrapheme(prev));
            requestAnimationFrame(syncTextareaHeight);
          }}
          onSendMedia={handlePickerSendMedia}
          onRequireUpgrade={onRequireUpgrade}
          onOpenGifStudio={(mode) => {
            setPickerOpen(false);
            onOpenGifStudio?.(mode);
          }}
          onToast={onToast}
          refreshSignal={pickerRefreshSignal + localRefreshSignal}
        />

        {/* Hidden native media pickers */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) {
              const typedCaption = draft.trim();
              if (typedCaption) {
                setDraft('');
                if (textareaRef.current) textareaRef.current.style.height = 'auto';
              }
              void onPhotoFileSelected?.(f, typedCaption || undefined);
            }
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) {
              const typedCaption = draft.trim();
              if (typedCaption) {
                setDraft('');
                if (textareaRef.current) textareaRef.current.style.height = 'auto';
              }
              void onPhotoFileSelected?.(f, typedCaption || undefined);
            }
          }}
        />
        <input
          ref={docInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void onDocFileSelected?.(f);
          }}
        />
      </div>

      {/* Long-Press Message Overlay */}
      <MediaLongPressSheet
        target={longPressTarget}
        onClose={() => setLongPressTarget(null)}
        onMessageReact={handleReaction}
        onMessageReply={(t) => {
          const replyPreview = formatChatPreview({
            text: t.text,
            mediaKind: (t.mediaKind as MediaPreviewKind | null) || null,
          });
          setReplyingTo({
            id: t.messageId,
            text: replyPreview,
            senderName: t.senderName,
            senderIsMe: t.isMe,
          });
          textareaRef.current?.focus();
        }}
        onMessageCopy={(t) => {
          navigator.clipboard?.writeText(t.text || '').catch(() => {});
          onToast?.('Copied');
        }}
        onMessageDelete={(id) => void onDeleteMessage(id)}
        onMessageSaveMedia={(t) => void handleSaveReceivedMedia(t, false)}
        onMessageToggleFavorite={(t) => void handleSaveReceivedMedia(t, true)}
      />

      {/* Heart bursts on double-tap */}
      {heartBursts.map((b) => (
        <div
          key={b.id}
          className="msg-hbt"
          style={{ left: `${b.x}px`, top: `${b.y}px` }}
          aria-hidden="true"
        >
          ❤️
        </div>
      ))}

      {/* Toast — only mounted when non-empty so no stray pill can ever appear */}
      {toastMsg && toastMsg.trim() ? (
        <div className="msg-toast on" role="status" aria-live="polite">
          {toastMsg}
        </div>
      ) : null}

      {/* Larger GIF Preview Modal (for make/draw GIFs tapped in chat) */}
      {lightboxGif ? (
        <div
          className="msg-lp-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="GIF preview"
          onClick={() => setLightboxGif(null)}
        >
          <div className="msg-gif-lightbox" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="msg-gif-lb-close"
              aria-label="Close preview"
              onClick={() => setLightboxGif(null)}
            >
              ✕
            </button>
            <GifRenderer gif={lightboxGif} preview />
          </div>
        </div>
      ) : null}

      {/* Full-Screen Photo / Uploaded GIF Lightbox */}
      <PhotoLightbox imageUrl={lightboxImageUrl} onClose={() => setLightboxImageUrl(null)} />

      {extraPortals}
    </div>,
    document.body
  );
};

export default UnifiedChatRoom;
