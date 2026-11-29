import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  clearConversationUnreadCount,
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
import { SUPER_ADMIN_NAME, SUPER_ADMIN_UID } from '@/constants/superAdmin';
import type { TargetChatUser } from '@/components/chat/DirectMessageModal';
import { ChatIcon } from './ChatIcons';
import { ChatMathText } from './ChatMathText';
import { ChatInfoView } from './ChatInfoView';
import {
  CallingOverlay,
  ChatSheets,
  PhotoLightbox,
  type ActiveChatSheet,
  type GroupContactCandidate,
} from './ChatSheets';
import {
  QUICK_REACTIONS,
  STICKER_LIST,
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

interface HeartBurst {
  id: number;
  x: number;
  y: number;
}

interface TimelineEntry {
  kind: 'msg' | 'sys';
  id: string;
  senderId: string;
  text: string;
  createdAtMs: number;
  createdAt?: any;
  deliveryStatus?: DirectMessage['deliveryStatus'];
}

export interface ChatRoomViewProps {
  partner: TargetChatUser;
  conversationId?: string | null;
  onBack: () => void;
  onPermissionChange?: () => void;
  groupCandidates?: GroupContactCandidate[];
  /** Optional hook to close an enclosing modal before navigating to real Profile */
  onNavigateProfile?: () => void;
}

function formatBubbleClock(ms?: number, ts?: any): string {
  const timestamp = resolveTimestampMs(ms, ts);
  if (!timestamp) return '';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDatePill(ms?: number, ts?: any): string {
  const timestamp = resolveTimestampMs(ms, ts);
  if (!timestamp) return 'Today';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Today';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;

  if (timestamp >= startOfToday) return 'Today';
  if (timestamp >= startOfYesterday) return 'Yesterday';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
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
  const { user } = useAuth();
  const { profile } = useUserProfile();
  const { wallet } = useWallet();

  const currentUid = user?.uid || '';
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
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastOn(false), 2100);
  }, []);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Chat permission & messages state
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
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesRetryTick, setMessagesRetryTick] = useState(0);
  const [optimisticMessages, setOptimisticMessages] = useState<DirectMessage[]>([]);

  // Track initial load vs new arrivals so existing messages NEVER re-animate
  const initialHydratedConvRef = useRef<string | null>(null);
  const initialIdsRef = useRef<Set<string>>(new Set());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const [newArrivalIds, setNewArrivalIds] = useState<Set<string>>(new Set());

  // Composer & interactive UI state
  const [draft, setDraft] = useState('');
  const [sendBumpKey, setSendBumpKey] = useState(0);
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    text: string;
    senderIsMe: boolean;
  } | null>(null);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [stickerTrayOpen, setStickerTrayOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const recordingStartRef = useRef<number>(0);
  const [heartBursts, setHeartBursts] = useState<HeartBurst[]>([]);
  const lastTapRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });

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

  // Scroll refs
  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);

  const isNearBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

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

    void clearConversationUnreadCount(convId, currentUid).catch(() => {});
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
    setMessagesError(null);
    initialHydratedConvRef.current = null;
    initialIdsRef.current = new Set();
    seenIdsRef.current = new Set();
    setNewArrivalIds(new Set());

    const unsub = subscribeMessages(
      convId,
      (liveMsgs) => {
        setMessagesError(null);
        const wasNear = isNearBottom();
        if (initialHydratedConvRef.current !== convId) {
          initialHydratedConvRef.current = convId;
          initialIdsRef.current = new Set(liveMsgs.map((m) => m.id));
          seenIdsRef.current = new Set(liveMsgs.map((m) => m.id));
          setMessages(liveMsgs);
          setHasMoreOlder(liveMsgs.length >= CHAT_MESSAGES_PAGE_SIZE);
          requestAnimationFrame(() => scrollToBottom(false));
        } else {
          const freshIds: string[] = [];
          for (const m of liveMsgs) {
            if (!seenIdsRef.current.has(m.id)) {
              freshIds.push(m.id);
              seenIdsRef.current.add(m.id);
            }
          }
          if (freshIds.length > 0) {
            setNewArrivalIds((prev) => {
              const next = new Set(prev);
              freshIds.forEach((id) => next.add(id));
              return next;
            });
          }
          setMessages(liveMsgs);
          if (wasNear || freshIds.some((id) => liveMsgs.find((m) => m.id === id)?.senderId === currentUid)) {
            requestAnimationFrame(() => scrollToBottom(true));
          }
        }

        // Reconcile optimistic placeholders once confirmed by Firestore
        setOptimisticMessages((prev) => {
          if (prev.length === 0) return prev;
          return prev.filter((opt) => {
            if (opt.deliveryStatus === 'failed') return true;
            const matched = liveMsgs.some(
              (m) =>
                m.senderId === opt.senderId &&
                m.text.trim() === opt.text.trim() &&
                Math.abs(
                  resolveTimestampMs(m.createdAtMs, m.createdAt) -
                    (opt.createdAtMs || 0)
                ) < 15_000
            );
            return !matched;
          });
        });

        seedConversationMessagesCache(convId, liveMsgs);
        if (liveMsgs.some((m) => m.senderId !== currentUid)) {
          void clearConversationUnreadCount(convId, currentUid).catch(() => {});
        }
      },
      (err) => {
        setMessagesError(
          err?.message || 'Could not load messages right now. Please retry.'
        );
      }
    );

    return () => unsub();
  }, [convId, currentUid, isNearBottom, scrollToBottom, messagesRetryTick]);

  // Disappearing message sweeper (only active when messages have expiration timestamps)
  const [nowTick, setNowTick] = useState(() => Date.now());
  const hasExpiringMessages = useMemo(
    () => Object.keys(localMeta.expiresAt).length > 0,
    [localMeta.expiresAt]
  );
  useEffect(() => {
    if (!hasExpiringMessages) return;
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hasExpiringMessages]);

  // Combine older + live + optimistic + system notes into sorted timeline
  const timeline = useMemo<TimelineEntry[]>(() => {
    const deletedSet = new Set(localMeta.deletedIds);
    const byId = new Map<string, TimelineEntry>();

    const addMsg = (m: DirectMessage) => {
      if (deletedSet.has(m.id)) return;
      const exp = localMeta.expiresAt[m.id];
      if (exp && exp <= nowTick) return;
      byId.set(m.id, {
        kind: 'msg',
        id: m.id,
        senderId: m.senderId,
        text: m.text || '',
        createdAtMs: resolveTimestampMs(m.createdAtMs, m.createdAt) || Date.now(),
        createdAt: m.createdAt,
        deliveryStatus: m.deliveryStatus,
      });
    };

    olderMessages.forEach(addMsg);
    messages.forEach(addMsg);
    optimisticMessages.forEach(addMsg);

    for (const note of localMeta.systemNotes) {
      byId.set(note.id, {
        kind: 'sys',
        id: note.id,
        senderId: 'system',
        text: note.text,
        createdAtMs: note.createdAtMs,
      });
    }

    return Array.from(byId.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [olderMessages, messages, optimisticMessages, localMeta.deletedIds, localMeta.expiresAt, localMeta.systemNotes, nowTick]);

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
    const container = listRef.current;
    if (!container) return;
    const marks = Array.from(container.querySelectorAll<HTMLElement>('mark[data-msg-hit="1"]'));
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
  }, [searchOpen, searchQuery, activeHitIdx, timeline]);

  // Escape key closes chat room (when no sheet/info/lightbox/call is above it)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxUrl || callMode || activeSheet || infoOpen) return;
      if (searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
        return;
      }
      if (selectedMsgId) {
        setSelectedMsgId(null);
        return;
      }
      onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxUrl, callMode, activeSheet, infoOpen, searchOpen, selectedMsgId, onBack]);

  // Auto-grow textarea up to 5 lines (~120px)
  const syncTextareaHeight = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }, []);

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

  // Core send handler (wired to real Firestore sendMessage)
  const dispatchMessage = useCallback(
    async (
      rawText: string,
      opts?: {
        media?: Omit<LocalMediaItem, 'id' | 'createdAtMs'>;
      }
    ) => {
      const clean = rawText.trim();
      if (!clean || !currentUid || !convId) return;
      if (settings.blocked) {
        showToast('Unblock this account to send messages');
        return;
      }

      const nowMs = Date.now();
      const tempId = `opt_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      const replySnapshot = replyingTo
        ? { text: replyingTo.text, senderIsMe: replyingTo.senderIsMe }
        : null;

      const optMsg: DirectMessage = {
        id: tempId,
        conversationId: convId,
        senderId: currentUid,
        recipientId: partner.uid,
        senderName: buildSenderMeta().displayName,
        text: clean,
        createdAt: null,
        createdAtMs: nowMs,
        deliveryStatus: 'sending',
      };

      seenIdsRef.current.add(tempId);
      setNewArrivalIds((prev) => new Set(prev).add(tempId));
      setOptimisticMessages((prev) => [...prev, optMsg]);

      if (replySnapshot || opts?.media || settings.disappearingMs > 0) {
        patchMeta((prev) => ({
          ...prev,
          replies: replySnapshot ? { ...prev.replies, [tempId]: replySnapshot } : prev.replies,
          mediaByMsgId: opts?.media
            ? {
                ...prev.mediaByMsgId,
                [tempId]: { ...opts.media, id: tempId, createdAtMs: nowMs },
              }
            : prev.mediaByMsgId,
          expiresAt:
            settings.disappearingMs > 0
              ? { ...prev.expiresAt, [tempId]: nowMs + settings.disappearingMs }
              : prev.expiresAt,
        }));
      }

      setReplyingTo(null);
      requestAnimationFrame(() => scrollToBottom(true));

      try {
        const realId = await sendMessage(
          convId,
          currentUid,
          partner.uid,
          clean,
          buildSenderMeta()
        );

        // Migrate any local metadata (reply quote, attachment, disappearing expiry) to the confirmed Firestore message ID
        if (replySnapshot || opts?.media || settings.disappearingMs > 0) {
          patchMeta((prev) => {
            const nextReplies = { ...prev.replies };
            const nextMedia = { ...prev.mediaByMsgId };
            const nextExp = { ...prev.expiresAt };
            if (replySnapshot) {
              nextReplies[realId] = replySnapshot;
              delete nextReplies[tempId];
            }
            if (opts?.media) {
              nextMedia[realId] = { ...opts.media, id: realId, createdAtMs: nowMs };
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
      replyingTo,
      buildSenderMeta,
      patchMeta,
      scrollToBottom,
      showToast,
    ]
  );

  const handleSendText = () => {
    const clean = draft.trim();
    if (!clean) return;
    setDraft('');
    setStickerTrayOpen(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    void dispatchMessage(clean);
  };

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      await dispatchMessage(`📷 Photo · ${file.name}`, {
        media: {
          kind: 'image',
          url: dataUrl,
          name: file.name,
          sizeBytes: file.size,
        },
      });
    } catch {
      showToast('Could not attach photo');
    }
  };

  const handleDocumentSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const sizeLabel = formatFileSize(file.size);
    await dispatchMessage(
      `📄 ${file.name}${sizeLabel ? ` (${sizeLabel})` : ''}`,
      {
        media: {
          kind: 'file',
          url: '',
          name: file.name,
          sizeBytes: file.size,
        },
      }
    );
  };

  const handleMicToggle = () => {
    if (!isRecording) {
      setIsRecording(true);
      recordingStartRef.current = Date.now();
      return;
    }
    const elapsedSec = Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000));
    setIsRecording(false);
    const formatted = `0:${String(elapsedSec).padStart(2, '0')}`;
    void dispatchMessage(`🎤 Voice message · ${formatted}`);
  };

  const handleScheduleStudySession = () => {
    void dispatchMessage('📅 Want to schedule a study session together?');
  };

  // Real profile navigation (NEVER a mini popup!)
  const openRealProfile = useCallback(() => {
    setInfoOpen(false);
    setActiveSheet(null);
    if (onNavigateProfile) {
      onNavigateProfile();
    }
    navigate(`/profile/${encodeURIComponent(partner.uid)}`);
  }, [navigate, partner.uid, onNavigateProfile]);

  // Bubble tap & double-tap heart burst
  const handleBubbleClick = (entry: TimelineEntry, e: React.MouseEvent) => {
    if (entry.kind === 'sys') return;
    e.stopPropagation();

    const now = Date.now();
    if (lastTapRef.current.id === entry.id && now - lastTapRef.current.time < 300) {
      lastTapRef.current = { id: '', time: 0 };
      setSelectedMsgId(null);
      patchMeta((prev) => {
        const current = prev.reactions[entry.id];
        const nextReactions = { ...prev.reactions };
        if (current === '❤️') delete nextReactions[entry.id];
        else nextReactions[entry.id] = '❤️';
        return { ...prev, reactions: nextReactions };
      });
      const burstId = now + Math.random();
      setHeartBursts((prev) => [...prev, { id: burstId, x: e.clientX, y: e.clientY }]);
      window.setTimeout(() => {
        setHeartBursts((prev) => prev.filter((b) => b.id !== burstId));
      }, 850);
      return;
    }

    lastTapRef.current = { id: entry.id, time: now };
    setSelectedMsgId((prev) => (prev === entry.id ? null : entry.id));
  };

  const handleReactionPick = (msgId: string, emoji: string) => {
    patchMeta((prev) => {
      const next = { ...prev.reactions };
      if (next[msgId] === emoji) delete next[msgId];
      else next[msgId] = emoji;
      return { ...prev, reactions: next };
    });
    setSelectedMsgId(null);
  };

  const handleDeleteMessage = (msgId: string) => {
    setSelectedMsgId(null);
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
    }, 240);
  };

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
        fetched.forEach((m) => seenIdsRef.current.add(m.id));
        setOlderMessages((prev) => [...fetched, ...prev]);
      }
      setHasMoreOlder(fetched.length >= CHAT_MESSAGES_PAGE_SIZE);
    } catch {
      showToast('Could not load earlier messages. Tap to retry.');
    } finally {
      setLoadingOlder(false);
    }
  };

  // Real Firestore chat request actions when chat is gated
  const handleSendChatRequest = async () => {
    if (requestBusy || !currentUid) return;
    setRequestBusy(true);
    try {
      await sendChatRequest(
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
      showToast('Chat request sent');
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

  // Real Firestore report submission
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
    showToast(
      next ? 'Restricted. Their messages go to requests' : 'Unrestricted'
    );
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

  const displayName = settings.nick.trim() || partnerName;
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

  const hasText = draft.trim().length > 0;
  const isCharcoalTheme = settings.themeColor.toLowerCase() === '#2d2d2b';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="msg-portal">
      <div
        className={`msg-ov${entered ? ' on' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`Chat with ${displayName}`}
        style={
          {
            '--msg-mc': settings.themeColor || '#d71921',
            '--msg-cf': settings.fontFamily || 'inherit',
            ...viewportStyle,
          } as React.CSSProperties
        }
        onClick={() => {
          if (selectedMsgId) setSelectedMsgId(null);
        }}
      >
        {/* Chat Room Header */}
        <div className="msg-ovh">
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
              onClick={() => setInfoOpen(true)}
            >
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
              <div className="msg-crp-meta">
                <b>
                  {displayName}
                  {muted ? ' 🔇' : ''}
                </b>
                <small>{headerSubtitle}</small>
              </div>
            </button>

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
          </div>
        </div>

        {/* In-chat Search Bar */}
        {searchOpen && (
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
        )}

        {/* Messages Thread */}
        <div
          ref={listRef}
          className="msg-ovb"
          onScroll={() => setShowScrollDown(!isNearBottom())}
        >
          {/* Intro Card */}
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

          {hasMoreOlder && (
            <button
              type="button"
              className="msg-older-btn"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
            >
              {loadingOlder ? 'Loading…' : 'Load earlier messages'}
            </button>
          )}

          {timeline.map((entry, idx) => {
            const prev = idx > 0 ? timeline[idx - 1] : null;
            const next = idx < timeline.length - 1 ? timeline[idx + 1] : null;

            const dateLabel = formatDatePill(entry.createdAtMs, entry.createdAt);
            const prevDateLabel = prev
              ? formatDatePill(prev.createdAtMs, prev.createdAt)
              : null;
            const showDateSep = entry.kind !== 'sys' && dateLabel !== prevDateLabel;

            const isMe = entry.senderId === currentUid;
            const isSys = entry.kind === 'sys';
            const isLastInGroup =
              isSys ||
              !next ||
              next.kind === 'sys' ||
              next.senderId !== entry.senderId ||
              formatDatePill(next.createdAtMs, next.createdAt) !== dateLabel;

            const replyQuote = localMeta.replies[entry.id];
            const reaction = localMeta.reactions[entry.id];
            const mediaItem = localMeta.mediaByMsgId[entry.id];
            const isSelected = selectedMsgId === entry.id;
            const isDeleting = deletingIds.has(entry.id);

            // Animation class: stagger on initial open, fly-up for new sent, fade-up for new received, none for already-seen
            let animClass = '';
            if (isDeleting) {
              animClass = ' gone';
            } else if (newArrivalIds.has(entry.id)) {
              animClass = isMe ? ' anim-mine' : ' anim-in';
            } else if (initialIdsRef.current.has(entry.id)) {
              animClass = ' anim-stagger';
            }

            const readTick =
              entry.deliveryStatus === 'failed' ? (
                <span className="fail">Failed</span>
              ) : entry.deliveryStatus === 'sending' ? (
                <span>…</span>
              ) : settings.readReceipts && entry.deliveryStatus === 'read' ? (
                <span className="rd">✓✓</span>
              ) : (
                <span>✓</span>
              );

            return (
              <React.Fragment key={entry.id}>
                {showDateSep && <div className="msg-dsep">{dateLabel}</div>}
                <div
                  className={`msg-mg ${isSys ? 'sys' : isMe ? 'me' : 'fr'}${
                    isSelected ? ' sel' : ''
                  }${animClass}`}
                  style={
                    animClass === ' anim-stagger'
                      ? ({ '--msg-i': Math.min(idx, 9) } as React.CSSProperties)
                      : undefined
                  }
                >
                  {/* Floating Action Bar on tap */}
                  {isSelected && !isSys && (
                    <div
                      className="msg-mact"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          aria-label={`React ${emoji}`}
                          onClick={() => handleReactionPick(entry.id, emoji)}
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="tx"
                        onClick={() => {
                          setReplyingTo({
                            id: entry.id,
                            text: mediaItem?.kind === 'image' ? 'Photo' : entry.text,
                            senderIsMe: isMe,
                          });
                          setSelectedMsgId(null);
                          textareaRef.current?.focus();
                        }}
                      >
                        Reply
                      </button>
                      <button
                        type="button"
                        className="tx"
                        onClick={() => {
                          navigator.clipboard?.writeText(entry.text || '').catch(() => {});
                          setSelectedMsgId(null);
                          showToast('Copied');
                        }}
                      >
                        Copy
                      </button>
                      {isMe && (
                        <button
                          type="button"
                          className="tx del"
                          onClick={() => handleDeleteMessage(entry.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}

                  {/* Small 28px avatar beside their last bubble in a group */}
                  {!isSys && !isMe && isLastInGroup && (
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
                  )}

                  {/* Quoted reply snippet */}
                  {replyQuote && !isSys && (
                    <>
                      <div className="msg-rl">
                        {isMe ? 'You replied' : 'Replied to you'}
                      </div>
                      <div className="msg-qt">{replyQuote.text}</div>
                    </>
                  )}

                  {/* Message bubble */}
                  <div
                    className={`msg-bb${isMe && isCharcoalTheme ? ' is-charcoal' : ''}`}
                    onClick={(e) => handleBubbleClick(entry, e)}
                  >
                    {mediaItem?.kind === 'image' && mediaItem.url && (
                      <img
                        className="msg-att-img"
                        src={mediaItem.url}
                        alt={mediaItem.name || 'Photo'}
                        onClick={(e) => {
                          e.stopPropagation();
                          setLightboxUrl(mediaItem.url);
                        }}
                      />
                    )}
                    {mediaItem?.kind === 'file' && (
                      <div className="msg-att-file">
                        <ChatIcon name="file" size={16} />
                        <span>{mediaItem.name}</span>
                      </div>
                    )}
                    {!(mediaItem?.kind === 'image' && entry.text.startsWith('📷 Photo ·')) && (
                      <ChatMathText
                        text={entry.text}
                        searchQuery={searchOpen ? searchQuery : ''}
                      />
                    )}
                  </div>

                  {/* Reaction corner chip */}
                  {reaction && !isSys && <span className="msg-rc">{reaction}</span>}

                  {/* Timestamp & ticks on last bubble of group */}
                  {!isSys && isLastInGroup && (
                    <div className="msg-mt">
                      <span>{formatBubbleClock(entry.createdAtMs, entry.createdAt)}</span>
                      {isMe && readTick}
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>

        {/* Scroll to latest button */}
        <button
          type="button"
          className={`msg-cdn${showScrollDown ? ' on' : ''}`}
          aria-label="Scroll to latest"
          onClick={() => scrollToBottom(true)}
        >
          <ChatIcon name="down" size={20} />
        </button>

        {/* Composer Area */}
        <div className="msg-cmp">
          {settings.blocked ? (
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
          ) : (
            <>
              {/* Slide-up Sticker Tray */}
              {stickerTrayOpen && (
                <div className="msg-stkt">
                  {STICKER_LIST.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setStickerTrayOpen(false);
                        void dispatchMessage(emoji);
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {/* Reply Preview Banner */}
              {replyingTo && (
                <div className="msg-crep">
                  <span>
                    Replying to {replyingTo.senderIsMe ? 'yourself' : displayName}:{' '}
                    {replyingTo.text}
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
              )}

              {/* Composer Pill */}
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
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setSendBumpKey((k) => k + 1);
                    requestAnimationFrame(syncTextareaHeight);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendText();
                    }
                  }}
                />

                {hasText ? (
                  <button
                    key={sendBumpKey > 0 ? 'snd-active' : 'snd'}
                    type="button"
                    className={`msg-cmp-btn snd${sendBumpKey > 1 ? ' bmp' : ''}`}
                    aria-label="Send"
                    onClick={handleSendText}
                  >
                    <ChatIcon name="send" size={19} />
                  </button>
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
                      className="msg-cmp-btn"
                      aria-label="Stickers"
                      onClick={() => setStickerTrayOpen((v) => !v)}
                    >
                      <ChatIcon name="stk" size={20} />
                    </button>
                    <button
                      type="button"
                      className="msg-cmp-btn"
                      aria-label="More"
                      onClick={() => setActiveSheet('sharePlus')}
                    >
                      <ChatIcon name="plus" size={20} />
                    </button>
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Hidden native pickers */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => void handlePhotoSelected(e)}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => void handlePhotoSelected(e)}
        />
        <input
          ref={docInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,image/*"
          hidden
          onChange={(e) => void handleDocumentSelected(e)}
        />
      </div>

      {/* Floating heart bursts on double-tap */}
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

      {/* Toast */}
      <div className={`msg-toast${toastOn ? ' on' : ''}`} role="status">
        {toastMsg}
      </div>

      {/* Chat Info Slide-In Screen */}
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

      {/* Bottom Sheets */}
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
        onPickGallery={() => photoInputRef.current?.click()}
        onPickDocument={() => docInputRef.current?.click()}
        onScheduleStudySession={handleScheduleStudySession}
        groupCandidates={groupCandidates}
        onToast={showToast}
      />

      {/* Calling Overlay */}
      <CallingOverlay
        mode={callMode}
        partnerName={displayName}
        partnerPhotoUrl={partnerPhotoUrl}
        onEnd={() => setCallMode(null)}
      />

      {/* Full-Screen Photo Lightbox */}
      <PhotoLightbox imageUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>,
    document.body
  );
};
