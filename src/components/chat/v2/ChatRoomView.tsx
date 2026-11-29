import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useWallet } from '@/hooks/useWallet';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { useChatUserProfiles } from '@/hooks/useChatUserProfiles';
import {
  CHAT_MESSAGES_PAGE_SIZE,
  checkChatPermission,
  markConversationRead,
  deleteMessage,
  getCachedChatPermission,
  getCachedConversationMessages,
  getConversationId,
  getOrCreateConversation,
  loadOlderMessages,
  respondToChatRequest,
  seedChatPermissionCache,
  seedConversationMessagesCache,
  sendChatRequest,
  sendMessage,
  subscribeMessages,
  type ChatPermissionState,
  type DirectMessage,
} from '@/services/chatService';
import {
  subscribeUserCrewGifs,
  type CrewGifPayload,
} from '@/services/boardlyCrewService';
import { SUPER_ADMIN_NAME, SUPER_ADMIN_UID } from '@/constants/superAdmin';
import type { TargetChatUser } from '@/components/chat/DirectMessageModal';
import type { ChatMessageMedia } from '@/services/userStickersService';
import { GifStudioSheet } from '@/components/crew/GifStudioSheet';
import { PlusUpgradeSheet } from '@/components/crew/PlusUpgradeSheet';
import { ChatIcon } from './ChatIcons';
import { ChatInfoView } from './ChatInfoView';
import {
  formatChatPreview,
  sanitizeMediaCaption,
  type MediaPreviewKind,
} from '@/utils/chatMediaPreview';
import {
  CallingOverlay,
  ChatSheets,
  PhotoLightbox,
  type ActiveChatSheet,
  type GroupContactCandidate,
} from './ChatSheets';
import {
  compressImageToDataUrl,
  formatFileSize,
  getChatLocalMeta,
  getChatSettings,
  getNameHue,
  getNameInitial,
  isChatMuted,
  resolveTimestampMs,
  subscribeChatSettingsChange,
  updateChatLocalMeta,
  updateChatSettings,
  type ChatLocalMeta,
  type ChatUserSettings,
  type LocalMediaItem,
} from './chatSettingsStore';
import { UnifiedChatRoom, type UnifiedChatMessage } from './UnifiedChatRoom';

export interface ChatRoomViewProps {
  partner: TargetChatUser;
  conversationId?: string | null;
  onBack: () => void;
  onPermissionChange?: () => void;
  groupCandidates?: GroupContactCandidate[];
  /** Optional hook to close an enclosing modal before navigating to real Profile */
  onNavigateProfile?: () => void;
}

export const ChatRoomView: React.FC<ChatRoomViewProps> = ({
  partner,
  conversationId: explicitConvId,
  onBack,
  onPermissionChange,
  groupCandidates = [],
  onNavigateProfile,
}) => {
  const navigate = useNavigate();
  const { user, isSuperAdmin } = useAuth();
  const { profile } = useUserProfile();
  const { wallet } = useWallet();

  const currentUid = user?.uid || '';
  const effectivePlan = String(profile?.plan || 'free').toLowerCase();
  const isPlus = effectivePlan === 'plus' || Boolean(isSuperAdmin);

  const isOfficialPartner =
    partner.uid === SUPER_ADMIN_UID ||
    partner.role === 'admin' ||
    partner.role === 'super_admin';

  const convId = useMemo(() => {
    if (explicitConvId) return explicitConvId;
    if (!currentUid || !partner.uid) return '';
    return getConversationId(currentUid, partner.uid);
  }, [explicitConvId, currentUid, partner.uid]);

  // Resolve fresh partner metadata from Boardly's profile cache
  const partnerSeeds = useMemo(
    () => [
      {
        uid: partner.uid,
        displayName: partner.displayName,
        username: partner.username,
        avatar: partner.equippedAvatar ?? partner.avatar ?? null,
        frame: partner.equippedFrame ?? partner.frame ?? null,
        photoURL: partner.photoURL ?? null,
        role: partner.role ?? null,
      },
    ],
    [partner]
  );
  const resolvedProfiles = useChatUserProfiles(partnerSeeds);
  const resolvedPartner = resolvedProfiles[partner.uid];

  const partnerName =
    resolvedPartner?.displayName ||
    partner.displayName ||
    (partner.uid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
  const partnerUsername = resolvedPartner?.username || partner.username || null;
  const partnerPhotoUrl = resolvedPartner?.photoURL || partner.photoURL || null;

  // Slide-in animation state
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Keep DashboardBottomNav hidden while ChatRoomView is mounted
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.setAttribute('data-chat-open', 'true');
    document.body.setAttribute('data-fullscreen-modal-open', 'true');
    window.dispatchEvent(new Event('boardly:modal-change'));
    return () => {
      document.body.removeAttribute('data-chat-open');
      document.body.removeAttribute('data-fullscreen-modal-open');
      window.dispatchEvent(new Event('boardly:modal-change'));
    };
  }, []);

  // VisualViewport tracking so mobile soft keyboard NEVER covers composer
  const [viewportStyle, setViewportStyle] = useState<React.CSSProperties | undefined>(undefined);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (vv.height > 0 && vv.height < window.innerHeight - 40) {
        setViewportStyle({
          height: `${vv.height}px`,
          top: `${vv.offsetTop}px`,
          bottom: 'auto',
        });
      } else {
        setViewportStyle(undefined);
      }
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  // Per-chat settings & local metadata
  const [settings, setSettings] = useState<ChatUserSettings>(() =>
    getChatSettings(currentUid, convId)
  );
  const [localMeta, setLocalMeta] = useState<ChatLocalMeta>(() =>
    getChatLocalMeta(currentUid, convId)
  );

  useEffect(() => {
    setSettings(getChatSettings(currentUid, convId));
    setLocalMeta(getChatLocalMeta(currentUid, convId));
    return subscribeChatSettingsChange(() => {
      setSettings(getChatSettings(currentUid, convId));
      setLocalMeta(getChatLocalMeta(currentUid, convId));
    });
  }, [currentUid, convId]);

  const patchSettings = useCallback(
    (patch: Partial<ChatUserSettings>) => {
      const next = updateChatSettings(currentUid, convId, patch);
      setSettings(next);
    },
    [currentUid, convId]
  );

  const patchMeta = useCallback(
    (updater: (prev: ChatLocalMeta) => ChatLocalMeta) => {
      const next = updateChatLocalMeta(currentUid, convId, updater);
      setLocalMeta(next);
    },
    [currentUid, convId]
  );

  // Toast helper
  const [toastMsg, setToastMsg] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 2100);
  }, []);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Permission & messages state
  const [permission, setPermission] = useState<ChatPermissionState | null>(() => {
    if (!currentUid || !partner.uid) return null;
    return getCachedChatPermission(currentUid, partner.uid);
  });
  const [permLoading, setPermLoading] = useState(() => !permission);
  const [requestDraft, setRequestDraft] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);

  const [messages, setMessages] = useState<DirectMessage[]>(() => {
    if (!convId) return [];
    return getCachedConversationMessages(convId) || [];
  });
  const [olderMessages, setOlderMessages] = useState<DirectMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [optimisticMessages, setOptimisticMessages] = useState<DirectMessage[]>([]);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());

  // User GIF library (stays readable & sendable even if PLUS expires)
  const [gifLibrary, setGifLibrary] = useState<CrewGifPayload[]>([]);
  const [gifStudioOpen, setGifStudioOpen] = useState(false);
  const [gifStudioTab, setGifStudioTab] = useState<'lib' | 'mk' | 'dr'>('lib');
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [pickerRefreshSignal, setPickerRefreshSignal] = useState(0);

  useEffect(() => {
    if (!currentUid) {
      setGifLibrary([]);
      return;
    }
    return subscribeUserCrewGifs(currentUid, setGifLibrary);
  }, [currentUid]);

  // Overlays & sheets
  const [infoOpen, setInfoOpen] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveChatSheet>(null);
  const [callMode, setCallMode] = useState<'voice' | 'video' | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // In-chat search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hitCount, setHitCount] = useState(0);
  const [activeHitIdx, setActiveHitIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const extraPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const extraDocInputRef = useRef<HTMLInputElement | null>(null);

  // Load real chat permission
  useEffect(() => {
    if (!currentUid || !partner.uid) return;
    let active = true;
    setPermLoading((prev) => prev && !getCachedChatPermission(currentUid, partner.uid));

    void checkChatPermission(currentUid, partner.uid)
      .then((res) => {
        if (!active) return;
        seedChatPermissionCache(currentUid, partner.uid, res);
        setPermission(res);
        setPermLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setPermLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentUid, partner.uid]);

  // Ensure conversation doc exists once permitted & clear unread count
  useEffect(() => {
    if (!currentUid || !partner.uid || !convId) return;
    if (!permission?.canChat && !isOfficialPartner) return;

    const myDisplayName =
      profile?.displayName ||
      user?.displayName ||
      (currentUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
    const myAvatar = resolveCosmeticItemId(
      wallet?.equippedAvatar || profile?.equippedAvatar,
      'avatar'
    );
    const myFrame = resolveCosmeticItemId(
      wallet?.equippedFrame || profile?.equippedFrame,
      'frame'
    );

    void getOrCreateConversation(
      currentUid,
      partner.uid,
      {
        displayName: myDisplayName,
        avatar: myAvatar || null,
        frame: myFrame || null,
        role: profile?.role || 'student',
        photoURL: user?.photoURL || null,
      },
      {
        displayName: partnerName,
        avatar:
          resolveCosmeticItemId(
            resolvedPartner?.equippedAvatar ?? partner.equippedAvatar ?? partner.avatar,
            'avatar'
          ) || null,
        frame:
          resolveCosmeticItemId(
            resolvedPartner?.equippedFrame ?? partner.equippedFrame ?? partner.frame,
            'frame'
          ) || null,
        role: resolvedPartner?.role || partner.role || 'student',
        photoURL: partnerPhotoUrl || null,
      }
    ).catch(() => {});

    void markConversationRead(convId, currentUid, partner.uid);
  }, [
    currentUid,
    partner.uid,
    convId,
    permission?.canChat,
    isOfficialPartner,
    profile?.displayName,
    profile?.equippedAvatar,
    profile?.equippedFrame,
    profile?.role,
    wallet?.equippedAvatar,
    wallet?.equippedFrame,
    user?.displayName,
    user?.photoURL,
    partnerName,
    partnerPhotoUrl,
    resolvedPartner?.equippedAvatar,
    resolvedPartner?.equippedFrame,
    resolvedPartner?.role,
    partner.equippedAvatar,
    partner.avatar,
    partner.equippedFrame,
    partner.frame,
    partner.role,
  ]);

  // Subscribe to real-time Firestore messages
  useEffect(() => {
    if (!convId || !currentUid) return;
    setOlderMessages([]);
    setOptimisticMessages([]);

    const unsub = subscribeMessages(
      convId,
      (liveMsgs) => {
        setMessages(liveMsgs);
        setHasMoreOlder((prev) => prev || liveMsgs.length >= CHAT_MESSAGES_PAGE_SIZE);

        setOptimisticMessages((prev) => {
          if (prev.length === 0) return prev;
          return prev.filter((opt) => {
            if (opt.deliveryStatus === 'failed') return true;
            const matched = liveMsgs.some(
              (m) =>
                m.senderId === opt.senderId &&
                m.text.trim() === opt.text.trim() &&
                Math.abs(
                  resolveTimestampMs(m.createdAtMs, m.createdAt) - (opt.createdAtMs || 0)
                ) < 15_000
            );
            return !matched;
          });
        });

        seedConversationMessagesCache(convId, liveMsgs);
        if (
          (typeof document === 'undefined' || document.visibilityState === 'visible') &&
          liveMsgs.some((m) => m.senderId !== currentUid)
        ) {
          void markConversationRead(convId, currentUid, partner.uid);
        }
      },
      () => {
        // Non-blocking error handler
      }
    );

    const handleMarkReadOnFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      void markConversationRead(convId, currentUid, partner.uid);
    };
    window.addEventListener('focus', handleMarkReadOnFocus);
    document.addEventListener('visibilitychange', handleMarkReadOnFocus);

    return () => {
      unsub();
      window.removeEventListener('focus', handleMarkReadOnFocus);
      document.removeEventListener('visibilitychange', handleMarkReadOnFocus);
    };
  }, [convId, currentUid, partner.uid]);

  // Disappearing message sweeper
  const [nowTick, setNowTick] = useState(() => Date.now());
  const hasExpiringMessages = useMemo(
    () => Object.keys(localMeta.expiresAt).length > 0,
    [localMeta.expiresAt]
  );
  useEffect(() => {
    if (!hasExpiringMessages) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 3000);
    return () => window.clearInterval(timer);
  }, [hasExpiringMessages]);

  const displayName = settings.nick.trim() || partnerName;

  // Build UnifiedChatMessage array
  const unifiedMessages = useMemo<UnifiedChatMessage[]>(() => {
    const deletedSet = new Set(localMeta.deletedIds);
    const byId = new Map<string, UnifiedChatMessage>();

    const addMsg = (m: DirectMessage) => {
      if (deletedSet.has(m.id)) return;
      const exp = localMeta.expiresAt[m.id];
      if (exp && exp <= nowTick) return;
      const isMe = m.senderId === currentUid;
      const localMedia = localMeta.mediaByMsgId[m.id];
      const resolvedMedia: ChatMessageMedia | null =
        m.media ||
        (localMedia
          ? {
              kind: localMedia.kind,
              url: localMedia.url,
              name: localMedia.name,
            }
          : null);
      const reply = m.replyTo || localMeta.replies[m.id] || null;

      byId.set(m.id, {
        id: m.id,
        senderId: m.senderId,
        senderName: isMe ? 'You' : displayName,
        isMe,
        kind: 'msg',
        text: m.text || '',
        createdAtMs: resolveTimestampMs(m.createdAtMs, m.createdAt) || Date.now(),
        deliveryStatus: m.deliveryStatus,
        media: resolvedMedia,
        gif: resolvedMedia?.kind === 'gif' ? resolvedMedia.gif || null : null,
        replyTo: reply
          ? {
              id: (reply as any).id || '',
              text: reply.text,
              senderName: reply.senderIsMe ? 'yourself' : displayName,
              senderIsMe: Boolean(reply.senderIsMe),
            }
          : null,
        reaction: localMeta.reactions[m.id] || null,
        senderAvatarNode: !isMe ? (
          <span
            className="msg-mav"
            style={{ '--msg-h': getNameHue(partnerName) } as React.CSSProperties}
          >
            {partnerPhotoUrl ? (
              <img src={partnerPhotoUrl} alt={displayName} />
            ) : (
              getNameInitial(displayName)
            )}
          </span>
        ) : undefined,
      });
    };

    olderMessages.forEach(addMsg);
    messages.forEach(addMsg);
    optimisticMessages.forEach(addMsg);

    for (const note of localMeta.systemNotes) {
      byId.set(note.id, {
        id: note.id,
        senderId: 'system',
        senderName: 'System',
        isMe: false,
        kind: 'sys',
        text: note.text,
        createdAtMs: note.createdAtMs,
      });
    }

    return Array.from(byId.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [
    olderMessages,
    messages,
    optimisticMessages,
    localMeta,
    nowTick,
    currentUid,
    displayName,
    partnerName,
    partnerPhotoUrl,
  ]);

  // Shared media & files extracted from localMeta for ChatInfoView
  const { sharedImages, sharedFiles } = useMemo(() => {
    const imgs: LocalMediaItem[] = [];
    const files: LocalMediaItem[] = [];
    Object.values(localMeta.mediaByMsgId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .forEach((item) => {
        if (item.kind === 'image') imgs.push(item);
        else files.push(item);
      });
    return { sharedImages: imgs, sharedFiles: files };
  }, [localMeta.mediaByMsgId]);

  // Sync in-chat search highlight count & active match scrolling
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const marks = Array.from(document.querySelectorAll<HTMLElement>('.msg-ovb mark[data-msg-hit="1"]'));
    marks.forEach((el) => el.classList.remove('active-hit'));

    if (!searchOpen || !searchQuery.trim()) {
      setHitCount(0);
      setActiveHitIdx(0);
      return;
    }

    setHitCount(marks.length);
    if (marks.length === 0) {
      setActiveHitIdx(0);
      return;
    }

    const clamped = ((activeHitIdx % marks.length) + marks.length) % marks.length;
    const target = marks[clamped];
    if (target) {
      target.classList.add('active-hit');
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [searchOpen, searchQuery, activeHitIdx, unifiedMessages]);

  // Escape closes search or chat room
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxUrl || callMode || activeSheet || infoOpen || gifStudioOpen || upgradeOpen) return;
      if (searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
        return;
      }
      onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxUrl, callMode, activeSheet, infoOpen, gifStudioOpen, upgradeOpen, searchOpen, onBack]);

  const buildSenderMeta = useCallback(() => {
    return {
      displayName:
        profile?.displayName ||
        user?.displayName ||
        (currentUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student'),
      avatar:
        resolveCosmeticItemId(
          wallet?.equippedAvatar || profile?.equippedAvatar,
          'avatar'
        ) || null,
      frame:
        resolveCosmeticItemId(
          wallet?.equippedFrame || profile?.equippedFrame,
          'frame'
        ) || null,
      role: profile?.role || 'student',
      photoURL: user?.photoURL || null,
    };
  }, [profile, wallet, user, currentUid]);

  // Core send handler (text, stickers, GIFs, images, files)
  const dispatchMessage = useCallback(
    async (
      rawText: string,
      opts?: {
        media?: ChatMessageMedia | null;
        localMedia?: Omit<LocalMediaItem, 'id' | 'createdAtMs'>;
        replyTo?: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null;
      }
    ) => {
      const rawClean = rawText.trim();
      const media = opts?.media || null;
      const mediaKind = (media?.kind || opts?.localMedia?.kind || null) as MediaPreviewKind | null;
      const cleanCaption = mediaKind
        ? sanitizeMediaCaption(rawClean, mediaKind)
        : rawClean;
      if (!cleanCaption && !media && !opts?.localMedia) return;
      if (!currentUid || !convId) return;
      if (settings.blocked) {
        showToast('Unblock this account to send messages');
        return;
      }

      const nowMs = Date.now();
      const tempId = `opt_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      const sanitizedReply = opts?.replyTo
        ? {
            ...opts.replyTo,
            text: formatChatPreview({ text: opts.replyTo.text }),
          }
        : null;

      const optMsg: DirectMessage = {
        id: tempId,
        conversationId: convId,
        senderId: currentUid,
        recipientId: partner.uid,
        senderName: buildSenderMeta().displayName,
        text: cleanCaption,
        media,
        replyTo: sanitizedReply,
        createdAt: null,
        createdAtMs: nowMs,
        deliveryStatus: 'sending',
      };

      setOptimisticMessages((prev) => [...prev, optMsg]);

      if (opts?.replyTo || opts?.localMedia || settings.disappearingMs > 0) {
        patchMeta((prev) => ({
          ...prev,
          replies: opts?.replyTo
            ? {
                ...prev.replies,
                [tempId]: {
                  text: opts.replyTo.text,
                  senderIsMe: Boolean(opts.replyTo.senderIsMe),
                },
              }
            : prev.replies,
          mediaByMsgId: opts?.localMedia
            ? {
                ...prev.mediaByMsgId,
                [tempId]: { ...opts.localMedia, id: tempId, createdAtMs: nowMs },
              }
            : prev.mediaByMsgId,
          expiresAt:
            settings.disappearingMs > 0
              ? { ...prev.expiresAt, [tempId]: nowMs + settings.disappearingMs }
              : prev.expiresAt,
        }));
      }

      try {
        const realId = await sendMessage(
          convId,
          currentUid,
          partner.uid,
          cleanCaption,
          buildSenderMeta(),
          {
            media,
            replyTo: sanitizedReply,
          }
        );

        if (sanitizedReply || opts?.localMedia || settings.disappearingMs > 0) {
          patchMeta((prev) => {
            const nextReplies = { ...prev.replies };
            const nextMedia = { ...prev.mediaByMsgId };
            const nextExp = { ...prev.expiresAt };
            if (sanitizedReply) {
              nextReplies[realId] = {
                text: sanitizedReply.text,
                senderIsMe: Boolean(sanitizedReply.senderIsMe),
              };
              delete nextReplies[tempId];
            }
            if (opts?.localMedia) {
              nextMedia[realId] = { ...opts.localMedia, id: realId, createdAtMs: nowMs };
              delete nextMedia[tempId];
            }
            if (settings.disappearingMs > 0) {
              nextExp[realId] = nowMs + settings.disappearingMs;
              delete nextExp[tempId];
            }
            return {
              ...prev,
              replies: nextReplies,
              mediaByMsgId: nextMedia,
              expiresAt: nextExp,
            };
          });
        }

        setOptimisticMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: 'sent' } : m))
        );
      } catch (err: any) {
        setOptimisticMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: 'failed' } : m))
        );
        showToast(err?.message || 'Could not send message');
      }
    },
    [
      currentUid,
      convId,
      partner.uid,
      settings.blocked,
      settings.disappearingMs,
      buildSenderMeta,
      patchMeta,
      showToast,
    ]
  );

  const handlePhotoFile = useCallback(
    async (file: File, caption?: string) => {
      try {
        const dataUrl = await compressImageToDataUrl(file);
        const cleanCaption = sanitizeMediaCaption(caption, 'image');
        await dispatchMessage(cleanCaption, {
          media: {
            kind: 'image',
            url: dataUrl,
          },
          localMedia: {
            kind: 'image',
            url: dataUrl,
            sizeBytes: file.size,
          },
        });
      } catch {
        showToast('Could not attach photo');
      }
    },
    [dispatchMessage, showToast]
  );

  const handleDocFile = useCallback(
    async (file: File) => {
      const sizeLabel = formatFileSize(file.size);
      await dispatchMessage(`📄 ${file.name}${sizeLabel ? ` (${sizeLabel})` : ''}`, {
        localMedia: {
          kind: 'file',
          url: '',
          name: file.name,
          sizeBytes: file.size,
        },
      });
    },
    [dispatchMessage]
  );

  const handleVoiceSend = useCallback(
    async (_elapsedSec: number) => {
      await dispatchMessage('🎤 Voice message');
    },
    [dispatchMessage]
  );

  const handleScheduleStudySession = () => {
    void dispatchMessage('📅 Want to schedule a study session together?');
  };

  const openRealProfile = useCallback(() => {
    setInfoOpen(false);
    setActiveSheet(null);
    if (onNavigateProfile) onNavigateProfile();
    navigate(`/profile/${encodeURIComponent(partner.uid)}`);
  }, [navigate, partner.uid, onNavigateProfile]);

  const handleReactionPick = useCallback(
    (msgId: string, emoji: string) => {
      patchMeta((prev) => {
        const next = { ...prev.reactions };
        if (next[msgId] === emoji) delete next[msgId];
        else next[msgId] = emoji;
        return { ...prev, reactions: next };
      });
    },
    [patchMeta]
  );

  const handleDeleteMessage = useCallback(
    async (msgId: string) => {
      setDeletingIds((prev) => new Set(prev).add(msgId));
      window.setTimeout(() => {
        patchMeta((prev) => ({
          ...prev,
          deletedIds: prev.deletedIds.includes(msgId)
            ? prev.deletedIds
            : [...prev.deletedIds, msgId],
        }));
        setOptimisticMessages((prev) => prev.filter((m) => m.id !== msgId));
        setDeletingIds((prev) => {
          const next = new Set(prev);
          next.delete(msgId);
          return next;
        });
      }, 220);

      if (convId && !msgId.startsWith('opt_')) {
        void deleteMessage(convId, msgId).catch(() => {});
      }
      showToast('Message deleted');
    },
    [convId, patchMeta, showToast]
  );

  const handleLoadOlder = async () => {
    if (loadingOlder || !hasMoreOlder || !convId) return;
    const allReal = [...olderMessages, ...messages];
    const earliest = allReal.reduce<number>(
      (min, m) => Math.min(min, resolveTimestampMs(m.createdAtMs, m.createdAt) || min),
      Number.MAX_SAFE_INTEGER
    );
    if (!earliest || earliest === Number.MAX_SAFE_INTEGER) return;
    setLoadingOlder(true);
    try {
      const fetched = await loadOlderMessages(convId, earliest, CHAT_MESSAGES_PAGE_SIZE);
      if (fetched.length > 0) {
        setOlderMessages((prev) => [...fetched, ...prev]);
      }
      setHasMoreOlder(fetched.length >= CHAT_MESSAGES_PAGE_SIZE);
    } finally {
      setLoadingOlder(false);
    }
  };

  // Real Firestore chat request actions when chat is gated
  const handleSendChatRequest = async () => {
    if (requestBusy || !currentUid) return;
    setRequestBusy(true);
    try {
      const sent = await sendChatRequest(
        currentUid,
        partner.uid,
        buildSenderMeta(),
        {
          displayName: partnerName,
          avatar: partner.equippedAvatar ?? partner.avatar ?? null,
          frame: partner.equippedFrame ?? partner.frame ?? null,
          role: partner.role || 'student',
        },
        requestDraft.trim() || 'Hi! Can we connect on Boardly?'
      );
      setRequestDraft('');
      const refreshed = await checkChatPermission(currentUid, partner.uid);
      seedChatPermissionCache(currentUid, partner.uid, refreshed);
      setPermission(refreshed);
      onPermissionChange?.();
      showToast(
        sent.status === 'auto_accepted' || sent.status === 'already_allowed'
          ? 'Chat unlocked'
          : 'Chat request sent'
      );
    } catch (err: any) {
      showToast(err?.message || 'Could not send request');
    } finally {
      setRequestBusy(false);
    }
  };

  const handleRespondIncomingRequest = async (decision: 'accepted' | 'declined') => {
    const incoming = permission?.incomingRequest;
    if (!incoming || requestBusy || !currentUid) return;
    setRequestBusy(true);
    try {
      await respondToChatRequest(incoming.id, currentUid, decision, buildSenderMeta());
      const refreshed = await checkChatPermission(currentUid, partner.uid);
      seedChatPermissionCache(currentUid, partner.uid, refreshed);
      setPermission(refreshed);
      onPermissionChange?.();
      showToast(decision === 'accepted' ? 'Request accepted' : 'Request declined');
    } catch (err: any) {
      showToast(err?.message || 'Could not update request');
    } finally {
      setRequestBusy(false);
    }
  };

  const handleReportSubmit = async (reason: string) => {
    if (!currentUid) return;
    try {
      await addDoc(collection(db, 'reports'), {
        type: 'chat_report',
        reporterUid: currentUid,
        reportedUid: partner.uid,
        reportedName: partnerName,
        conversationId: convId,
        reason,
        createdAt: serverTimestamp(),
      });
      showToast('Report sent. Thanks for keeping Boardly safe');
    } catch {
      showToast('Could not submit report right now');
    }
  };

  const handleDisappearingSelect = (ms: number, label: string) => {
    patchSettings({ disappearingMs: ms });
    setActiveSheet(null);
    const noteText =
      ms > 0
        ? `You turned on disappearing messages (${label})`
        : 'You turned off disappearing messages';
    patchMeta((prev) => ({
      ...prev,
      systemNotes: [
        ...prev.systemNotes,
        { id: `sys_${Date.now()}`, text: noteText, createdAtMs: Date.now() },
      ],
    }));
  };

  const handleMuteSelect = (label: string, durationMs: number) => {
    const until =
      durationMs === Number.MAX_SAFE_INTEGER
        ? Number.MAX_SAFE_INTEGER
        : Date.now() + durationMs;
    patchSettings({ mutedUntil: until });
    setActiveSheet(null);
    showToast(`Muted for ${label.toLowerCase()}`);
  };

  const handleToggleMute = () => {
    if (isChatMuted(settings)) {
      patchSettings({ mutedUntil: 0 });
      showToast('Unmuted');
    } else {
      setActiveSheet('mute');
    }
  };

  const handleToggleRestrict = () => {
    const next = !settings.restricted;
    patchSettings({ restricted: next });
    showToast(next ? 'Restricted. Their messages go to requests' : 'Unrestricted');
  };

  const handleToggleBlock = () => {
    if (settings.blocked) {
      patchSettings({ blocked: false });
      showToast('Unblocked');
    } else {
      setActiveSheet('block');
    }
  };

  const handleBlockConfirm = () => {
    patchSettings({ blocked: true });
    setActiveSheet(null);
    showToast('Blocked');
  };

  const muted = isChatMuted(settings);
  const canChat = Boolean(permission?.canChat || isOfficialPartner);
  const isMutualFollow = Boolean(permission?.isMutualFollow);

  const headerSubtitle = useMemo(() => {
    if (settings.blocked) return 'Blocked';
    const base = isOfficialPartner
      ? 'Official Boardly support'
      : isMutualFollow
      ? 'Mutual follow'
      : permission?.reason === 'request_accepted'
      ? 'Request accepted'
      : 'Direct chat';
    return settings.disappearingMs > 0 ? `${base} · ⏱ disappearing` : base;
  }, [settings.blocked, settings.disappearingMs, isOfficialPartner, isMutualFollow, permission?.reason]);

  const introSubtitle = isOfficialPartner
    ? 'Official Boardly support'
    : isMutualFollow
    ? 'You follow each other on Boardly'
    : permission?.reason === 'request_accepted'
    ? 'Chat request accepted'
    : partnerUsername
    ? `@${partnerUsername.replace(/^@/, '')}`
    : 'Boardly student';

  const isCharcoalTheme = settings.themeColor.toLowerCase() === '#2d2d2b';

  const composerGateSlot = settings.blocked ? (
    <div className="msg-blkb">
      You blocked this account.
      <button
        type="button"
        onClick={() => {
          patchSettings({ blocked: false });
          showToast('Unblocked');
        }}
      >
        Unblock
      </button>
    </div>
  ) : !canChat && !permLoading ? (
    <div className="msg-gate-card">
      {permission?.incomingRequest?.status === 'pending' ? (
        <>
          <p>
            <b>{displayName}</b> sent you a chat request. Accept to start messaging.
          </p>
          <div className="msg-req-acts">
            <button
              type="button"
              className="msg-req-btn pri"
              disabled={requestBusy}
              onClick={() => void handleRespondIncomingRequest('accepted')}
            >
              Accept
            </button>
            <button
              type="button"
              className="msg-req-btn sec"
              disabled={requestBusy}
              onClick={() => void handleRespondIncomingRequest('declined')}
            >
              Decline
            </button>
          </div>
        </>
      ) : permission?.outgoingRequest?.status === 'pending' ? (
        <p>
          Chat request sent to <b>{displayName}</b>. You can message once they accept or follow you back.
        </p>
      ) : permission?.isCooldownActive ? (
        <p>
          Your previous chat request was declined. You can send another request after 24 hours.
        </p>
      ) : (
        <>
          <p>
            Send a chat request to <b>{displayName}</b> (or follow each other) to start chatting.
          </p>
          <div className="msg-gate-row">
            <input
              type="text"
              className="msg-gate-in"
              value={requestDraft}
              onChange={(e) => setRequestDraft(e.target.value)}
              placeholder="Write a short intro…"
              maxLength={240}
            />
            <button
              type="button"
              className="msg-req-btn pri"
              style={{ flex: 'none', padding: '0 18px' }}
              disabled={requestBusy}
              onClick={() => void handleSendChatRequest()}
            >
              {requestBusy ? 'Sending…' : 'Request'}
            </button>
          </div>
        </>
      )}
    </div>
  ) : undefined;

  return (
    <UnifiedChatRoom
      open
      entered={entered}
      ariaLabel={`Chat with ${displayName}`}
      title={`${displayName}${muted ? ' 🔇' : ''}`}
      subtitle={headerSubtitle}
      headerAvatar={
        <span
          className="msg-pfp sm"
          style={{ '--msg-h': getNameHue(partnerName) } as React.CSSProperties}
        >
          {partnerPhotoUrl ? (
            <img src={partnerPhotoUrl} alt={displayName} />
          ) : (
            getNameInitial(displayName)
          )}
        </span>
      }
      headerActions={
        <>
          <button
            type="button"
            className="msg-rb msg-hb"
            aria-label="Voice call"
            onClick={() => setCallMode('voice')}
          >
            <ChatIcon name="phone" size={20} />
          </button>
          <button
            type="button"
            className="msg-rb msg-hb"
            aria-label="Video call"
            onClick={() => setCallMode('video')}
          >
            <ChatIcon name="video" size={20} />
          </button>
        </>
      }
      onBack={onBack}
      onHeaderClick={() => setInfoOpen(true)}
      themeColor={settings.themeColor || '#d71921'}
      fontFamily={settings.fontFamily || 'inherit'}
      isCharcoalTheme={isCharcoalTheme}
      viewportStyle={viewportStyle}
      topBanner={
        searchOpen ? (
          <div className="msg-csb">
            <div className="msg-csb-in">
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveHitIdx(0);
                }}
                placeholder="Search in conversation"
                aria-label="Search in conversation"
              />
              {searchQuery.trim() ? (
                <span className="msg-csb-cnt">
                  {hitCount > 0 ? `${(activeHitIdx % hitCount) + 1}/${hitCount}` : '0'}
                </span>
              ) : null}
              <button
                type="button"
                className="msg-csb-btn"
                aria-label="Previous match"
                onClick={() => {
                  if (hitCount > 0) setActiveHitIdx((i) => (i - 1 + hitCount) % hitCount);
                }}
              >
                <ChatIcon name="up" size={16} />
              </button>
              <button
                type="button"
                className="msg-csb-btn"
                aria-label="Next match"
                onClick={() => {
                  if (hitCount > 0) setActiveHitIdx((i) => (i + 1) % hitCount);
                }}
              >
                <ChatIcon name="dn" size={16} />
              </button>
              <button
                type="button"
                className="msg-csb-btn"
                aria-label="Close search"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
              >
                <ChatIcon name="x" size={16} />
              </button>
            </div>
          </div>
        ) : null
      }
      introSlot={
        <div className="msg-intro">
          <span
            className="msg-pfp md"
            style={{ '--msg-h': getNameHue(partnerName) } as React.CSSProperties}
          >
            {partnerPhotoUrl ? (
              <img src={partnerPhotoUrl} alt={displayName} />
            ) : (
              getNameInitial(displayName)
            )}
          </span>
          <b>{displayName}</b>
          <div className="msg-intro-sub">{introSubtitle}</div>
          <div className="msg-ia">
            <button type="button" onClick={openRealProfile}>
              <span>
                <ChatIcon name="user" size={20} />
              </span>
              Profile
            </button>
            <button type="button" onClick={() => setActiveSheet('safety')}>
              <span>
                <ChatIcon name="shield" size={20} />
              </span>
              Safety tips
            </button>
            <button type="button" onClick={handleToggleBlock}>
              <span>
                <ChatIcon name="ban" size={20} />
              </span>
              {settings.blocked ? 'Unblock' : 'Block'}
            </button>
          </div>
        </div>
      }
      composerGateSlot={composerGateSlot}
      messages={unifiedMessages}
      emptyMessage=""
      hasOlder={hasMoreOlder}
      loadingOlder={loadingOlder}
      onLoadOlder={() => void handleLoadOlder()}
      showSenderNames={false}
      showReadReceipts={settings.readReceipts}
      searchHighlightQuery={searchOpen ? searchQuery : ''}
      deletingIds={deletingIds}
      isPlus={isPlus}
      canDeleteMessage={(m) => m.isMe}
      onRequireUpgrade={() => setUpgradeOpen(true)}
      onOpenGifStudio={(mode) => {
        if (!isPlus && mode !== 'mine') {
          setUpgradeOpen(true);
          return;
        }
        setGifStudioTab(mode === 'make' ? 'mk' : mode === 'draw' ? 'dr' : 'lib');
        setGifStudioOpen(true);
      }}
      onSendText={(text, replyTo) => dispatchMessage(text, { replyTo })}
      onSendMedia={(media, replyTo) =>
        dispatchMessage(media.kind === 'sticker' ? 'Sticker' : media.kind === 'gif' ? 'GIF' : '', {
          media,
          replyTo,
        })
      }
      onDeleteMessage={handleDeleteMessage}
      onReactMessage={handleReactionPick}
      onPhotoFileSelected={handlePhotoFile}
      onDocFileSelected={handleDocFile}
      onVoiceSend={handleVoiceSend}
      onOpenPlusMenu={() => setActiveSheet('sharePlus')}
      onToast={showToast}
      pickerRefreshSignal={pickerRefreshSignal}
      toastMsg={toastMsg}
      extraPortals={
        <>
          <input
            ref={extraPhotoInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handlePhotoFile(f);
            }}
          />
          <input
            ref={extraDocInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleDocFile(f);
            }}
          />

          <ChatInfoView
            isOpen={infoOpen}
            onClose={() => setInfoOpen(false)}
            partnerUid={partner.uid}
            partnerName={partnerName}
            partnerUsername={partnerUsername}
            partnerPhotoUrl={partnerPhotoUrl}
            settings={settings}
            sharedImages={sharedImages}
            sharedFiles={sharedFiles}
            onOpenProfile={openRealProfile}
            onOpenSearch={() => {
              setInfoOpen(false);
              setSearchOpen(true);
              window.setTimeout(() => searchInputRef.current?.focus(), 60);
            }}
            onToggleMute={handleToggleMute}
            onToggleRestrict={handleToggleRestrict}
            onToggleBlock={handleToggleBlock}
            onOpenSheet={(sheet) => setActiveSheet(sheet)}
            onOpenPhoto={(url) => setLightboxUrl(url)}
          />

          <ChatSheets
            activeSheet={activeSheet}
            onClose={() => setActiveSheet(null)}
            partnerUid={partner.uid}
            partnerDisplayName={partnerName}
            settings={settings}
            onUpdateSettings={patchSettings}
            onBlockConfirm={handleBlockConfirm}
            onReportSubmit={handleReportSubmit}
            onMuteSelect={handleMuteSelect}
            onDisappearingSelect={handleDisappearingSelect}
            onNicknamesSave={(nick, myNick) => {
              patchSettings({ nick, myNick });
              showToast('Nicknames saved');
            }}
            onOpenSheet={(sheet) => setActiveSheet(sheet)}
            onPickGallery={() => extraPhotoInputRef.current?.click()}
            onPickDocument={() => extraDocInputRef.current?.click()}
            onScheduleStudySession={handleScheduleStudySession}
            groupCandidates={groupCandidates}
            onToast={showToast}
          />

          {currentUid ? (
            <GifStudioSheet
              open={gifStudioOpen}
              uid={currentUid}
              isPlus={isPlus}
              library={gifLibrary}
              initialTab={gifStudioTab}
              onClose={() => setGifStudioOpen(false)}
              onRequireUpgrade={() => {
                setGifStudioOpen(false);
                setUpgradeOpen(true);
              }}
              onSendGif={async (gif) => {
                await dispatchMessage('GIF', {
                  media: {
                    kind: 'gif',
                    url: gif.kind === 'file' ? gif.url : `boardly-gif://${gif.id}`,
                    name: gif.kind === 'make' ? gif.text : 'GIF',
                    gif,
                  },
                });
                setGifStudioOpen(false);
              }}
              onSavedToStickers={() => setPickerRefreshSignal((n) => n + 1)}
              onToast={showToast}
            />
          ) : null}

          <PlusUpgradeSheet
            open={upgradeOpen}
            currentPlan={effectivePlan}
            onClose={() => setUpgradeOpen(false)}
          />

          <CallingOverlay
            mode={callMode}
            partnerName={displayName}
            partnerPhotoUrl={partnerPhotoUrl}
            onEnd={() => setCallMode(null)}
          />

          <PhotoLightbox imageUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />
        </>
      }
    />
  );
};
