import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useWallet } from '@/hooks/useWallet';
import { resolveCosmeticItemId } from '@/components/ui/BoardlyAvatar';
import { useChatUserProfiles } from '@/hooks/useChatUserProfiles';
import {
  DailyChatLimitError,
  fetchDailyChatUsageFromFirestore,
  getDailyChatQuotaStatus,
} from '@/utils/chatDailyLimit';
import { BOARDLY_PLANS } from '@/lib/planTier';
import {
  CHAT_MESSAGES_PAGE_SIZE,
  checkChatPermission,
  clearConversationUnreadCount,
  deleteDirectMessage,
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
  toggleDirectMessageReaction,
  type ChatPermissionState,
  type DirectMessage,
} from '@/services/chatService';
import type { CrewGifPayload } from '@/services/chatGifService';
import { saveUserStickerRecord, type ChatMessageMedia } from '@/services/userStickersService';
import { SUPER_ADMIN_NAME, SUPER_ADMIN_UID } from '@/constants/superAdmin';
import type { TargetChatUser } from '@/components/chat/DirectMessageModal';
import { UserBadges } from '@/components/ui/UserBadges';
import { GifStudioSheet } from './GifStudioSheet';
import { ChatIcon } from './ChatIcons';
import { ChatInfoView } from './ChatInfoView';
import {
  CallingOverlay,
  ChatSheets,
  PhotoLightbox,
  type ActiveChatSheet,
  type GroupContactCandidate,
} from './ChatSheets';
import { UnifiedChatRoom, type UnifiedChatMessage } from './UnifiedChatRoom';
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
  const { user, isAdmin, isSuperAdmin } = useAuth();
  const { profile } = useUserProfile();
  const effectivePlan = useEffectivePlan();
  const { wallet } = useWallet();

  const currentUid = user?.uid || '';
  const safePartner = useMemo<TargetChatUser>(
    () =>
      partner && typeof partner === 'object'
        ? partner
        : { uid: '', displayName: 'Student' },
    [partner]
  );
  const partnerUid = String(safePartner.uid || '').trim();
  const isSelfChat = Boolean(
    currentUid && partnerUid && currentUid.trim() === partnerUid
  );
  const isOfficialPartner =
    !isSelfChat &&
    (partnerUid === SUPER_ADMIN_UID ||
      safePartner.role === 'admin' ||
      safePartner.role === 'super_admin');

  const isPlus = useMemo(() => {
    const plan = String(profile?.plan || '').toLowerCase();
    return (
      effectivePlan.isPaid ||
      plan === 'max' ||
      plan === 'plus' ||
      plan === 'pro' ||
      Boolean(isAdmin || isSuperAdmin)
    );
  }, [effectivePlan.isPaid, profile?.plan, isAdmin, isSuperAdmin]);

  const convId = useMemo(() => {
    if (isSelfChat) return '';
    if (explicitConvId) return explicitConvId;
    if (!currentUid || !partnerUid) return '';
    return getConversationId(currentUid, partnerUid);
  }, [explicitConvId, currentUid, partnerUid, isSelfChat]);

  // Resolve fresh partner metadata from Boardly's profile cache
  const partnerSeeds = useMemo(
    () =>
      partnerUid
        ? [
            {
              uid: partnerUid,
              displayName: safePartner.displayName || 'Student',
              username: safePartner.username || null,
              avatar: safePartner.equippedAvatar ?? safePartner.avatar ?? null,
              frame: safePartner.equippedFrame ?? safePartner.frame ?? null,
              photoURL: safePartner.photoURL ?? null,
              role: safePartner.role ?? null,
            },
          ]
        : [],
    [partnerUid, safePartner]
  );
  const resolvedProfiles = useChatUserProfiles(partnerSeeds);
  const resolvedPartner = partnerUid ? resolvedProfiles?.[partnerUid] : undefined;

  const partnerName =
    String(resolvedPartner?.displayName || safePartner.displayName || '').trim() ||
    (partnerUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
  const partnerUsername =
    (resolvedPartner as (typeof resolvedPartner & { username?: string | null }) | undefined)?.username ||
    safePartner.username ||
    null;
  const partnerPhotoUrl = resolvedPartner?.photoURL || safePartner.photoURL || null;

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

  const [chatQuotaVersion, setChatQuotaVersion] = useState(0);

  useEffect(() => {
    setSettings(getChatSettings(currentUid, convId));
    setLocalMeta(getChatLocalMeta(currentUid, convId));
    return subscribeChatSettingsChange(() => {
      setSettings(getChatSettings(currentUid, convId));
      setLocalMeta(getChatLocalMeta(currentUid, convId));
    });
  }, [currentUid, convId]);

  useEffect(() => {
    if (!currentUid) return;
    let active = true;
    void fetchDailyChatUsageFromFirestore(currentUid, effectivePlan.plan).then(() => {
      if (active) setChatQuotaVersion((v) => v + 1);
    });
    const onQuotaUpdated = () => setChatQuotaVersion((v) => v + 1);
    window.addEventListener('boardly:chat-quota-updated', onQuotaUpdated);
    return () => {
      active = false;
      window.removeEventListener('boardly:chat-quota-updated', onQuotaUpdated);
    };
  }, [currentUid, effectivePlan.plan]);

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
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2100);
  }, []);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Chat permission & messages state
  const [permission, setPermission] = useState<ChatPermissionState | null>(() => {
    if (!currentUid || !partnerUid) return null;
    return getCachedChatPermission(currentUid, partnerUid);
  });
  const [permLoading, setPermLoading] = useState(() => !permission);
  const [requestDraft, setRequestDraft] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const [messages, setMessages] = useState<DirectMessage[]>(() => {
    if (!convId) return [];
    const cached = getCachedConversationMessages(convId);
    return Array.isArray(cached) ? cached : [];
  });
  const [olderMessages, setOlderMessages] = useState<DirectMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesRetryTick, setMessagesRetryTick] = useState(0);
  const [optimisticMessages, setOptimisticMessages] = useState<DirectMessage[]>([]);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [partnerLastReadMs, setPartnerLastReadMs] = useState<number>(0);

  // Overlays & sheets
  const [infoOpen, setInfoOpen] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveChatSheet>(null);
  const [callMode, setCallMode] = useState<'voice' | 'video' | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [gifStudioOpen, setGifStudioOpen] = useState(false);
  const [gifStudioTab, setGifStudioTab] = useState<'make' | 'draw' | 'mine'>('make');
  const [pickerRefreshSignal, setPickerRefreshSignal] = useState(0);

  // In-chat search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hitCount, setHitCount] = useState(0);
  const [activeHitIdx, setActiveHitIdx] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // Watch partner's lastReadAtMs on conversation doc for live blue read ticks
  useEffect(() => {
    if (!convId || !partnerUid) return;
    const unsub = onSnapshot(
      doc(db, 'conversations', convId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, any>;
        const map =
          data.lastReadAtMs && typeof data.lastReadAtMs === 'object'
            ? (data.lastReadAtMs as Record<string, number>)
            : {};
        const ts = Number(map[partnerUid] || 0);
        if (ts > 0) setPartnerLastReadMs(ts);
      },
      () => {}
    );
    return () => unsub();
  }, [convId, partnerUid]);

  // Load real chat permission
  useEffect(() => {
    setRequestError(null);
    if (!currentUid || !partnerUid || isSelfChat) {
      setPermLoading(false);
      return;
    }
    let active = true;
    setPermLoading((prev) => prev && !getCachedChatPermission(currentUid, partnerUid));

    void checkChatPermission(currentUid, partnerUid)
      .then((res) => {
        if (!active) return;
        seedChatPermissionCache(currentUid, partnerUid, res);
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
  }, [currentUid, partnerUid, isSelfChat]);

  const markReadNow = useCallback(() => {
    if (!convId || !currentUid) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void clearConversationUnreadCount(convId, currentUid).catch(() => {});
  }, [convId, currentUid]);

  // Mark read when opening, when window regains focus, or when tab becomes visible
  useEffect(() => {
    if (!convId || !currentUid) return;
    markReadNow();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        markReadNow();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [convId, currentUid, markReadNow]);

  // Ensure conversation doc exists once permitted & clear unread count
  useEffect(() => {
    if (!currentUid || !partnerUid || !convId || isSelfChat) return;
    if (!permission?.canChat && !isOfficialPartner) return;

    const myDisplayName =
      profile?.displayName ||
      user?.displayName ||
      (currentUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student');
    const walletCosmetics = wallet as (typeof wallet & {
      equippedAvatar?: string | null;
      equippedFrame?: string | null;
    }) | null;
    const resolvedPartnerFrame = (
      resolvedPartner as (typeof resolvedPartner & { equippedFrame?: string | null }) | undefined
    )?.equippedFrame;
    const myAvatar = resolveCosmeticItemId(
      walletCosmetics?.equippedAvatar || profile?.equippedAvatar,
      'avatar'
    );
    const myFrame = resolveCosmeticItemId(
      walletCosmetics?.equippedFrame || profile?.equippedFrame,
      'frame'
    );

    void getOrCreateConversation(
      currentUid,
      partnerUid,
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
            resolvedPartner?.equippedAvatar ?? safePartner.equippedAvatar ?? safePartner.avatar,
            'avatar'
          ) || null,
        frame:
          resolveCosmeticItemId(
            resolvedPartnerFrame ?? safePartner.equippedFrame ?? safePartner.frame,
            'frame'
          ) || null,
        role: resolvedPartner?.role || safePartner.role || 'student',
        photoURL: partnerPhotoUrl || null,
      }
    ).catch(() => {});

    markReadNow();
  }, [
    currentUid,
    partnerUid,
    convId,
    isSelfChat,
    permission?.canChat,
    isOfficialPartner,
    profile?.displayName,
    profile?.equippedAvatar,
    profile?.equippedFrame,
    profile?.role,
    wallet,
    user?.displayName,
    user?.photoURL,
    partnerName,
    partnerPhotoUrl,
    resolvedPartner,
    safePartner.equippedAvatar,
    safePartner.avatar,
    safePartner.equippedFrame,
    safePartner.frame,
    safePartner.role,
    markReadNow,
  ]);

  // Subscribe to real-time Firestore messages
  useEffect(() => {
    if (!convId || !currentUid) return;
    setOlderMessages([]);
    setOptimisticMessages([]);
    setMessagesError(null);

    const unsub = subscribeMessages(
      convId,
      (liveMsgs) => {
        const safeLive = Array.isArray(liveMsgs)
          ? liveMsgs.filter((m): m is DirectMessage => Boolean(m && typeof m === 'object' && m.id))
          : [];
        setMessagesError(null);
        setMessages(safeLive);
        setHasMoreOlder(safeLive.length >= CHAT_MESSAGES_PAGE_SIZE);

        // Reconcile optimistic placeholders once confirmed by Firestore
        setOptimisticMessages((prev) => {
          if (prev.length === 0) return prev;
          return prev.filter((opt) => {
            if (opt.deliveryStatus === 'failed') return true;
            const optText = typeof opt.text === 'string' ? opt.text.trim() : '';
            const matched = safeLive.some(
              (m) =>
                m.senderId === opt.senderId &&
                ((typeof m.text === 'string' ? m.text.trim() : '') === optText ||
                  (m.media?.url && m.media.url === opt.media?.url)) &&
                Math.abs(
                  resolveTimestampMs(m.createdAtMs, m.createdAt) - (opt.createdAtMs || 0)
                ) < 15_000
            );
            return !matched;
          });
        });

        seedConversationMessagesCache(convId, safeLive);
        if (safeLive.some((m) => m.senderId !== currentUid && m.read !== true)) {
          markReadNow();
        }
      },
      (err) => {
        setMessagesError(err?.message || 'Could not load messages right now. Please retry.');
      }
    );

    return () => unsub();
  }, [convId, currentUid, messagesRetryTick, markReadNow]);

  // Disappearing message sweeper
  const [nowTick, setNowTick] = useState(() => Date.now());
  const hasExpiringMessages = useMemo(
    () => Object.keys(localMeta?.expiresAt || {}).length > 0,
    [localMeta?.expiresAt]
  );
  useEffect(() => {
    if (!hasExpiringMessages) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 3000);
    return () => window.clearInterval(timer);
  }, [hasExpiringMessages]);

  const buildSenderMeta = useCallback(() => {
    const walletCosmetics = wallet as (typeof wallet & {
      equippedAvatar?: string | null;
      equippedFrame?: string | null;
    }) | null;
    return {
      displayName:
        profile?.displayName ||
        user?.displayName ||
        (currentUid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : 'Student'),
      avatar:
        resolveCosmeticItemId(
          walletCosmetics?.equippedAvatar || profile?.equippedAvatar,
          'avatar'
        ) || null,
      frame:
        resolveCosmeticItemId(
          walletCosmetics?.equippedFrame || profile?.equippedFrame,
          'frame'
        ) || null,
      role: profile?.role || 'student',
      photoURL: user?.photoURL || null,
    };
  }, [profile, wallet, user, currentUid]);

  // Map Firestore messages + local meta into UnifiedChatMessage[]
  const displayName = String(settings?.nick || '').trim() || partnerName || 'Student';

  const partnerAvatarSmall = useMemo(
    () => (
      <span
        className="msg-pfp xs"
        style={{ '--msg-h': getNameHue(partnerName) } as React.CSSProperties}
      >
        {partnerPhotoUrl ? (
          <img src={partnerPhotoUrl} alt={displayName} />
        ) : (
          getNameInitial(displayName)
        )}
      </span>
    ),
    [partnerName, partnerPhotoUrl, displayName]
  );

  const unifiedMessages = useMemo<UnifiedChatMessage[]>(() => {
    const deletedSet = new Set(Array.isArray(localMeta?.deletedIds) ? localMeta.deletedIds : []);
    const expiresMap = localMeta?.expiresAt || {};
    const mediaMap = localMeta?.mediaByMsgId || {};
    const repliesMap = localMeta?.replies || {};
    const reactionsMap = localMeta?.reactions || {};
    const systemNotes = Array.isArray(localMeta?.systemNotes) ? localMeta.systemNotes : [];
    const byId = new Map<string, UnifiedChatMessage>();

    const addMsg = (m: DirectMessage | null | undefined) => {
      if (!m || typeof m !== 'object' || !m.id) return;
      if (deletedSet.has(m.id)) return;
      const exp = expiresMap[m.id];
      if (exp && exp <= nowTick) return;

      const createdAtMs = resolveTimestampMs(m.createdAtMs, m.createdAt) || Date.now();
      const senderId = String(m.senderId || '');
      const isMe = Boolean(currentUid) && senderId === currentUid;

      const localAttachment = mediaMap[m.id];
      const rawMedia = m.media && typeof m.media === 'object' ? m.media : null;
      const resolvedMedia: ChatMessageMedia | null =
        rawMedia ||
        (localAttachment && typeof localAttachment === 'object'
          ? {
              kind: localAttachment.kind === 'image' ? 'image' : 'file',
              url: String(localAttachment.url || ''),
              name: localAttachment.name,
            }
          : null);

      const localReply = repliesMap[m.id];
      const resolvedReply =
        m.replyTo && typeof m.replyTo === 'object'
          ? {
              id: String(m.replyTo.id || m.id),
              text: String(m.replyTo.text || ''),
              senderName: m.replyTo.senderName,
              senderIsMe: Boolean(m.replyTo.senderIsMe),
            }
          : localReply && typeof localReply === 'object'
          ? {
              id: m.id,
              text: String(localReply.text || ''),
              senderName: localReply.senderIsMe ? 'yourself' : displayName,
              senderIsMe: Boolean(localReply.senderIsMe),
            }
          : null;

      // Reaction: prefer persisted Firestore reaction, fallback to local
      let reactionEmoji = reactionsMap[m.id] || '';
      if (m.reactions && typeof m.reactions === 'object') {
        const vals = Object.values(m.reactions).filter((v): v is string => typeof v === 'string' && v.length > 0);
        if (m.reactions[currentUid]) reactionEmoji = String(m.reactions[currentUid]);
        else if (vals.length > 0) reactionEmoji = vals[vals.length - 1];
      }

      const computedDelivery: UnifiedChatMessage['deliveryStatus'] =
        m.deliveryStatus === 'sending' || m.deliveryStatus === 'failed'
          ? m.deliveryStatus
          : isMe && (m.read === true || (partnerLastReadMs > 0 && createdAtMs <= partnerLastReadMs))
          ? 'read'
          : 'sent';

      byId.set(m.id, {
        id: String(m.id),
        senderId,
        senderName: isMe ? 'You' : displayName,
        isMe,
        kind: 'msg',
        text: typeof m.text === 'string' ? m.text : '',
        createdAtMs,
        deliveryStatus: computedDelivery,
        media: resolvedMedia,
        gif: resolvedMedia?.kind === 'gif' ? resolvedMedia.gif || null : null,
        replyTo: resolvedReply,
        reaction: reactionEmoji || null,
        senderAvatarNode: isMe ? undefined : partnerAvatarSmall,
      });
    };

    if (Array.isArray(olderMessages)) olderMessages.forEach(addMsg);
    if (Array.isArray(messages)) messages.forEach(addMsg);
    if (Array.isArray(optimisticMessages)) optimisticMessages.forEach(addMsg);

    for (const note of systemNotes) {
      if (!note || !note.id) continue;
      byId.set(note.id, {
        id: note.id,
        senderId: 'system',
        senderName: 'System',
        isMe: false,
        kind: 'sys',
        text: String(note.text || ''),
        createdAtMs: Number(note.createdAtMs || Date.now()),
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
    partnerLastReadMs,
    partnerAvatarSmall,
  ]);

  // Shared media & files extracted from both Firestore messages and localMeta for ChatInfoView
  const { sharedImages, sharedFiles } = useMemo(() => {
    const imgs: LocalMediaItem[] = [];
    const files: LocalMediaItem[] = [];
    const seen = new Set<string>();
    const combined = [
      ...(Array.isArray(messages) ? messages : []),
      ...(Array.isArray(olderMessages) ? olderMessages : []),
    ];

    for (const m of combined) {
      if (!m || typeof m !== 'object' || !m.id) continue;
      if (m.media?.kind === 'image' && m.media.url) {
        seen.add(m.id);
        imgs.push({
          id: m.id,
          kind: 'image',
          url: m.media.url,
          name: m.media.name || 'Photo',
          createdAtMs: resolveTimestampMs(m.createdAtMs, m.createdAt) || Date.now(),
        });
      } else if (m.media?.kind === 'file') {
        seen.add(m.id);
        files.push({
          id: m.id,
          kind: 'file',
          url: m.media.url || '',
          name: m.media.name || 'Attachment',
          createdAtMs: resolveTimestampMs(m.createdAtMs, m.createdAt) || Date.now(),
        });
      }
    }

    Object.values(localMeta?.mediaByMsgId || {})
      .sort((a, b) => Number(b?.createdAtMs || 0) - Number(a?.createdAtMs || 0))
      .forEach((item) => {
        if (!item || !item.id || seen.has(item.id)) return;
        if (item.kind === 'image') imgs.push(item);
        else files.push(item);
      });

    imgs.sort((a, b) => b.createdAtMs - a.createdAtMs);
    files.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return { sharedImages: imgs, sharedFiles: files };
  }, [messages, olderMessages, localMeta?.mediaByMsgId]);

  // Sync in-chat search highlight count & active match scrolling
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const marks = Array.from(document.querySelectorAll<HTMLElement>('mark[data-msg-hit="1"]'));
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

  // Escape key closes chat room (when no sheet/info/lightbox/call is above it)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxUrl || callMode || activeSheet || infoOpen || gifStudioOpen) return;
      if (searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
        return;
      }
      onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxUrl, callMode, activeSheet, infoOpen, gifStudioOpen, searchOpen, onBack]);

  // Core send handler wired to Firestore sendMessage
  const dispatchMessage = useCallback(
    async (
      rawText: string,
      opts?: {
        media?: ChatMessageMedia;
        replyTo?: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null;
      }
    ) => {
      const clean = rawText.trim();
      const hasMedia = Boolean(opts?.media);
      if ((!clean && !hasMedia) || !currentUid || !convId || !partnerUid) return;
      if (settings.blocked) {
        showToast('Unblock this account to send messages');
        return;
      }

      const chatQuota = getDailyChatQuotaStatus({
        uid: currentUid,
        plan: effectivePlan.plan,
      });
      if (chatQuota.limitReached) {
        showToast(new DailyChatLimitError(chatQuota).message);
        return;
      }

      const nowMs = Date.now();
      const tempId = `opt_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;

      const optMsg: DirectMessage = {
        id: tempId,
        conversationId: convId,
        senderId: currentUid,
        recipientId: partnerUid,
        senderName: buildSenderMeta().displayName,
        text: clean,
        media: opts?.media || null,
        replyTo: opts?.replyTo || null,
        createdAt: null,
        createdAtMs: nowMs,
        deliveryStatus: 'sending',
      };

      setOptimisticMessages((prev) => [...prev, optMsg]);

      if (settings.disappearingMs > 0) {
        patchMeta((prev) => ({
          ...prev,
          expiresAt: { ...prev.expiresAt, [tempId]: nowMs + settings.disappearingMs },
        }));
      }

      try {
        const realId = await sendMessage(
          convId,
          currentUid,
          partnerUid,
          clean,
          buildSenderMeta(),
          {
            media: opts?.media || null,
            replyTo: opts?.replyTo || null,
            planTier: effectivePlan.plan,
            isSuperAdmin: effectivePlan.isSuperAdmin,
          }
        );

        if (settings.disappearingMs > 0) {
          patchMeta((prev) => {
            const nextExp = { ...prev.expiresAt };
            nextExp[realId] = nowMs + settings.disappearingMs;
            delete nextExp[tempId];
            return { ...prev, expiresAt: nextExp };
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
      partnerUid,
      effectivePlan.isSuperAdmin,
      effectivePlan.plan,
      settings.blocked,
      settings.disappearingMs,
      buildSenderMeta,
      patchMeta,
      showToast,
    ]
  );

  const handlePhotoFileSelected = useCallback(
    async (file: File, caption?: string) => {
      try {
        const dataUrl = await compressImageToDataUrl(file);
        // Never save the raw file name as caption!
        const cleanCaption = (caption || '').trim();
        await dispatchMessage(cleanCaption, {
          media: {
            kind: 'image',
            url: dataUrl,
          },
        });
      } catch {
        showToast('Could not attach photo');
      }
    },
    [dispatchMessage, showToast]
  );

  const handleDocFileSelected = useCallback(
    async (file: File) => {
      const sizeLabel = formatFileSize(file.size);
      await dispatchMessage(`📄 ${file.name}${sizeLabel ? ` (${sizeLabel})` : ''}`, {
        media: {
          kind: 'file',
          url: '',
          name: file.name,
        },
      });
    },
    [dispatchMessage]
  );

  const handleVoiceSend = useCallback(
    async (durationSec: number) => {
      const formatted = `0:${String(Math.max(1, durationSec)).padStart(2, '0')}`;
      await dispatchMessage(`🎤 Voice message · ${formatted}`, {
        media: { kind: 'voice', url: '', name: `Voice message (${formatted})` },
      });
    },
    [dispatchMessage]
  );

  const handleScheduleStudySession = useCallback(() => {
    void dispatchMessage('📅 Want to schedule a study session together?');
  }, [dispatchMessage]);

  const handleDeleteMessage = useCallback(
    async (msgId: string) => {
      setDeletingIds((prev) => new Set(prev).add(msgId));
      window.setTimeout(async () => {
        try {
          if (!msgId.startsWith('opt_') && !msgId.startsWith('sys_') && convId) {
            await deleteDirectMessage(convId, msgId);
          }
        } catch {
          // Still hide locally even if server delete falls back
        }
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
    },
    [convId, patchMeta]
  );

  const handleReactMessage = useCallback(
    (msgId: string, emoji: string) => {
      patchMeta((prev) => {
        const next = { ...prev.reactions };
        if (next[msgId] === emoji) delete next[msgId];
        else next[msgId] = emoji;
        return { ...prev, reactions: next };
      });
      if (!msgId.startsWith('opt_') && !msgId.startsWith('sys_') && convId && currentUid) {
        const existing = messages.find((m) => m.id === msgId)?.reactions?.[currentUid];
        const nextVal = existing === emoji ? '' : emoji;
        void toggleDirectMessageReaction(convId, msgId, currentUid, nextVal).catch(() => {});
      }
    },
    [convId, currentUid, messages, patchMeta]
  );

  const handleLoadOlder = useCallback(async () => {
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
    } catch {
      showToast('Could not load earlier messages. Tap to retry.');
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasMoreOlder, convId, olderMessages, messages, showToast]);

  const handleRequireUpgrade = useCallback(() => {
    showToast('Creating custom stickers & GIFs requires Boardly Plus');
    navigate('/dashboard/plans');
  }, [navigate, showToast]);

  const handleStudioSendGif = useCallback(
    async (gif: CrewGifPayload) => {
      await dispatchMessage('', {
        media: {
          kind: 'gif',
          url: gif.kind === 'file' ? gif.url : `boardly-gif://${gif.id}`,
          name: gif.kind === 'make' ? gif.text : 'GIF',
          gif,
        },
      });
      // Save to user_stickers so it stays accessible in My Stickers / Recent
      if (isPlus) {
        const source = gif.kind === 'file' ? 'uploaded' : gif.kind === 'draw' ? 'drawn' : 'made';
        await saveUserStickerRecord({
          type: 'gif',
          source,
          url: gif.kind === 'file' ? gif.url : `boardly-gif://${gif.id}`,
          name: gif.kind === 'make' ? gif.text : 'Custom GIF',
          payload: gif,
          markUsed: true,
        }).catch(() => {});
        setPickerRefreshSignal((n) => n + 1);
      }
    },
    [dispatchMessage, isPlus]
  );

  // Real profile navigation
  const openRealProfile = useCallback(() => {
    if (!partnerUid) return;
    setInfoOpen(false);
    setActiveSheet(null);
    if (onNavigateProfile) onNavigateProfile();
    navigate(`/profile/${encodeURIComponent(partnerUid)}`);
  }, [navigate, partnerUid, onNavigateProfile]);

  // Real Firestore chat request actions when chat is gated
  const handleSendChatRequest = async () => {
    if (requestBusy || !currentUid || !partnerUid) return;
    if (isSelfChat) {
      const msg = 'You cannot send a chat request to yourself.';
      setRequestError(msg);
      showToast(msg);
      return;
    }
    setRequestError(null);
    setRequestBusy(true);
    try {
      await sendChatRequest(
        currentUid,
        partnerUid,
        buildSenderMeta(),
        {
          displayName: partnerName,
          avatar: safePartner.equippedAvatar ?? safePartner.avatar ?? null,
          frame: safePartner.equippedFrame ?? safePartner.frame ?? null,
          role: safePartner.role || 'student',
        },
        requestDraft.trim() || 'Hi! Can we connect on Boardly?'
      );
      setRequestDraft('');
      const refreshed = await checkChatPermission(currentUid, partnerUid);
      seedChatPermissionCache(currentUid, partnerUid, refreshed);
      setPermission(refreshed);
      onPermissionChange?.();
      showToast('Chat request sent');
    } catch (err: any) {
      const msg = err?.message || 'Could not send request';
      setRequestError(msg);
      showToast(msg);
    } finally {
      setRequestBusy(false);
    }
  };

  const handleRespondIncomingRequest = async (decision: 'accepted' | 'declined') => {
    const incoming = permission?.incomingRequest;
    if (!incoming || requestBusy || !currentUid || !partnerUid) return;
    setRequestError(null);
    setRequestBusy(true);
    try {
      await respondToChatRequest(incoming.id, currentUid, decision, buildSenderMeta());
      const refreshed = await checkChatPermission(currentUid, partnerUid);
      seedChatPermissionCache(currentUid, partnerUid, refreshed);
      setPermission(refreshed);
      onPermissionChange?.();
      showToast(decision === 'accepted' ? 'Request accepted' : 'Request declined');
    } catch (err: any) {
      const msg = err?.message || 'Could not update request';
      setRequestError(msg);
      showToast(msg);
    } finally {
      setRequestBusy(false);
    }
  };

  const handleReportSubmit = async (reason: string) => {
    if (!currentUid || !partnerUid) return;
    try {
      await addDoc(collection(db, 'reports'), {
        type: 'chat_report',
        reporterUid: currentUid,
        reportedUid: partnerUid,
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

  const isCharcoalTheme = String(settings?.themeColor || '#d71921').toLowerCase() === '#2d2d2b';

  const headerAvatar = (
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
  );

  const headerActions = (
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
  );

  const topBanner = searchOpen ? (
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
        {searchQuery.trim() && (
          <span className="msg-csb-cnt">
            {hitCount > 0 ? `${(activeHitIdx % hitCount) + 1}/${hitCount}` : '0'}
          </span>
        )}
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
  ) : null;

  const introSlot = (
    <>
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
        <b className="inline-flex items-center justify-center gap-1.5 flex-wrap">
          <span>{displayName}</span>
          <UserBadges
            uid={partnerUid}
            user={resolvedPartner as any}
            size={14}
          />
        </b>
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

      {messagesError && (
        <div className="msg-c msg-emp" style={{ margin: '12px auto', maxWidth: 360 }}>
          <b>Could not load messages</b>
          <p>{messagesError}</p>
          <button
            type="button"
            className="msg-emp-cta"
            onClick={() => setMessagesRetryTick((n) => n + 1)}
          >
            Retry
          </button>
        </div>
      )}
    </>
  );

  const liveChatQuota = useMemo(
    () =>
      getDailyChatQuotaStatus({
        uid: currentUid,
        plan: effectivePlan.plan,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUid, effectivePlan.plan, chatQuotaVersion]
  );

  const composerGateSlot = settings.blocked ? (
    <div className="msg-blk-bar">
      <span>You blocked {displayName}.</span>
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
  ) : liveChatQuota?.limitReached ? (
    <div className="msg-blk-bar" role="alert">
      <span>
        Daily chat limit reached ({liveChatQuota.usedToday}/{liveChatQuota.limit} messages/day on{' '}
        {BOARDLY_PLANS[liveChatQuota.plan].name}). Resets at 12:00 AM PKT.
      </span>
      {liveChatQuota.plan !== 'max' && (
        <button type="button" onClick={handleRequireUpgrade}>
          Upgrade
        </button>
      )}
    </div>
  ) : isSelfChat ? (
    <div className="msg-gate-card" role="status">
      <p>You cannot send a chat request or message to yourself.</p>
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
          Chat request sent to <b>{displayName}</b>. You can message once they accept or follow you
          back.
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
              onChange={(e) => {
                setRequestDraft(e.target.value);
                if (requestError) setRequestError(null);
              }}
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
      {requestError && (
        <p
          role="alert"
          style={{
            marginTop: 8,
            fontSize: 12.5,
            fontWeight: 600,
            color: 'var(--danger, #dc2626)',
          }}
        >
          {requestError}
        </p>
      )}
    </div>
  ) : null;

  const extraPortals = (
    <>
      {/* Hidden inputs for ChatSheets Share+ gallery/document actions */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handlePhotoFileSelected(f);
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
          if (f) void handleDocFileSelected(f);
        }}
      />

      <ChatInfoView
        isOpen={infoOpen}
        onClose={() => setInfoOpen(false)}
        partnerUid={partnerUid}
        partnerName={partnerName}
        partnerUsername={partnerUsername}
        partnerPhotoUrl={partnerPhotoUrl}
        partnerBadge={
          <UserBadges
            uid={partnerUid}
            user={resolvedPartner as any}
            size={15}
          />
        }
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
        partnerUid={partnerUid}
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
        onPickGallery={() => galleryInputRef.current?.click()}
        onPickDocument={() => docInputRef.current?.click()}
        onScheduleStudySession={handleScheduleStudySession}
        groupCandidates={groupCandidates}
        onToast={showToast}
      />

      <CallingOverlay
        mode={callMode}
        partnerName={displayName}
        partnerPhotoUrl={partnerPhotoUrl}
        onEnd={() => setCallMode(null)}
      />

      <PhotoLightbox imageUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />

      <GifStudioSheet
        open={gifStudioOpen}
        uid={currentUid}
        onClose={() => setGifStudioOpen(false)}
        isPlus={isPlus}
        initialTab={gifStudioTab}
        onSendGif={handleStudioSendGif}
        onRequireUpgrade={handleRequireUpgrade}
        onToast={showToast}
      />
    </>
  );

  return (
    <UnifiedChatRoom
      open={true}
      entered={entered}
      ariaLabel={`Chat with ${displayName}`}
      title={`${displayName}${muted ? ' 🔇' : ''}`}
      titleBadge={
        <UserBadges
          uid={partnerUid}
          user={resolvedPartner as any}
          size={14}
        />
      }
      subtitle={headerSubtitle}
      headerAvatar={headerAvatar}
      headerActions={headerActions}
      onBack={onBack}
      onHeaderClick={() => setInfoOpen(true)}
      themeColor={settings.themeColor}
      fontFamily={settings.fontFamily}
      isCharcoalTheme={isCharcoalTheme}
      viewportStyle={viewportStyle}
      topBanner={topBanner}
      introSlot={introSlot}
      composerGateSlot={composerGateSlot}
      extraPortals={extraPortals}
      messages={unifiedMessages}
      emptyMessage={`Say hi to ${displayName}!`}
      hasOlder={hasMoreOlder}
      loadingOlder={loadingOlder}
      onLoadOlder={() => void handleLoadOlder()}
      showSenderNames={false}
      showReadReceipts={settings.readReceipts !== false}
      searchHighlightQuery={searchOpen ? searchQuery : ''}
      deletingIds={deletingIds}
      isPlus={isPlus}
      canDeleteMessage={(msg) => msg.isMe}
      onRequireUpgrade={handleRequireUpgrade}
      onOpenGifStudio={(mode) => {
        if (!isPlus) {
          handleRequireUpgrade();
          return;
        }
        setGifStudioTab(mode || 'make');
        setGifStudioOpen(true);
      }}
      onSendText={(text, replyTo) => dispatchMessage(text, { replyTo })}
      onSendMedia={(media, replyTo) => dispatchMessage('', { media, replyTo })}
      onDeleteMessage={handleDeleteMessage}
      onReactMessage={handleReactMessage}
      onPhotoFileSelected={handlePhotoFileSelected}
      onDocFileSelected={handleDocFileSelected}
      onVoiceSend={handleVoiceSend}
      onOpenPlusMenu={() => setActiveSheet('sharePlus')}
      onToast={showToast}
      pickerRefreshSignal={pickerRefreshSignal}
      toastMsg={toastMsg}
    />
  );
};
