import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import {
  deleteCrewChatMessage,
  fetchOlderCrewMessages,
  markCrewChatRead,
  sendCrewChatMessage,
  setCrewTypingState,
  subscribeCrewMessages,
  subscribeCrewReadStates,
  toggleCrewMessageReaction,
  type BoardlyCrew,
  type CrewChatMessage,
  type CrewGifPayload,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import type { MatrixAvatarVariant } from '@/lib/matrixAvatarsData';
import type { ChatMessageMedia } from '@/services/userStickersService';
import { saveUserStickerRecord } from '@/services/userStickersService';
import { compressImageToDataUrl } from '@/components/chat/v2/chatSettingsStore';
import {
  UnifiedChatRoom,
  type UnifiedChatMessage,
} from '@/components/chat/v2/UnifiedChatRoom';
import { useChatUserProfiles, type ChatUserSeed } from '@/hooks/useChatUserProfiles';
import { CrewPresetAvatar } from './CrewAvatar';
import { GifStudioSheet } from './GifStudioSheet';

interface CrewGroupChatModalProps {
  open: boolean;
  crew: BoardlyCrew;
  currentUid: string;
  currentUserName: string;
  currentUserAvatarKey?: string;
  currentUserAvatarVariant?: MatrixAvatarVariant;
  isPlus: boolean;
  /** True if the user is the crew owner/admin or platform admin */
  canModerate: boolean;
  onClose: () => void;
  onRequireUpgrade: () => void;
  onToast: (msg: string) => void;
}

const PAGE_SIZE = 30;
const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const TYPING_WINDOW_MS = 6 * 1000;

export const CrewGroupChatModal: React.FC<CrewGroupChatModalProps> = ({
  open,
  crew,
  currentUid,
  currentUserName,
  currentUserAvatarKey,
  currentUserAvatarVariant,
  isPlus,
  canModerate,
  onClose,
  onRequireUpgrade,
  onToast,
}) => {
  const [liveMessages, setLiveMessages] = useState<CrewChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<CrewChatMessage[]>([]);
  const [oldestCursor, setOldestCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [readStates, setReadStates] = useState<Record<string, CrewReadState>>({});
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [localReactions, setLocalReactions] = useState<Record<string, string>>({});
  const [gifStudioOpen, setGifStudioOpen] = useState(false);
  const [gifStudioTab, setGifStudioTab] = useState<'make' | 'draw' | 'mine'>('make');
  const [pickerRefreshSignal, setPickerRefreshSignal] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const typingTimerRef = useRef<number | null>(null);

  // Hide global bottom navigation bar while Crew chat is open (matches DM ChatRoomView)
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    document.body.setAttribute('data-chat-open', 'true');
    document.body.setAttribute('data-fullscreen-modal-open', 'true');
    window.dispatchEvent(new Event('boardly:modal-change'));
    return () => {
      document.body.removeAttribute('data-chat-open');
      document.body.removeAttribute('data-fullscreen-modal-open');
      window.dispatchEvent(new Event('boardly:modal-change'));
    };
  }, [open]);

  // Periodic tick to keep online / typing windows accurate
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [open]);

  // Subscribe to real crew messages
  useEffect(() => {
    if (!open || !crew?.id) return;
    setOlderMessages([]);
    setOldestCursor(null);
    setHasMoreOlder(false);

    const unsub = subscribeCrewMessages(
      crew.id,
      PAGE_SIZE,
      (msgs, oldestSnap) => {
        setLiveMessages(msgs);
        setOldestCursor((prev) => prev || oldestSnap);
        setHasMoreOlder((prev) => prev || msgs.length >= PAGE_SIZE);
      },
      (err) => {
        console.warn('[CrewGroupChatModal] message subscription error:', err);
      }
    );

    return () => unsub();
  }, [open, crew?.id]);

  // Subscribe to read / online / typing states + heartbeat + mark read on open & focus
  useEffect(() => {
    if (!open || !crew?.id || !currentUid) return;

    const markReadNow = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void markCrewChatRead(crew.id, currentUid, currentUserName).catch(() => {});
    };

    markReadNow();
    const unsub = subscribeCrewReadStates(crew.id, (states) => {
      setReadStates(states);
    });
    const heartbeat = window.setInterval(markReadNow, 45_000);
    const onVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        markReadNow();
      }
    };
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      unsub();
      window.clearInterval(heartbeat);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      void setCrewTypingState(crew.id, currentUid, currentUserName, false).catch(() => {});
    };
  }, [open, crew?.id, currentUid, currentUserName]);

  // Also mark read immediately when new messages arrive while chat is open & visible
  const latestMsgMs =
    liveMessages.length > 0 ? liveMessages[liveMessages.length - 1].createdAtMs : 0;
  useEffect(() => {
    if (!open || !crew?.id || !currentUid || !latestMsgMs) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void markCrewChatRead(crew.id, currentUid, currentUserName).catch(() => {});
  }, [open, crew?.id, currentUid, currentUserName, latestMsgMs]);

  // Merge older + live messages deduplicated by id
  const rawMessages = useMemo(() => {
    const map = new Map<string, CrewChatMessage>();
    if (Array.isArray(olderMessages)) {
      for (const m of olderMessages) map.set(m.id, m);
    }
    if (Array.isArray(liveMessages)) {
      for (const m of liveMessages) map.set(m.id, m);
    }
    return Array.from(map.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [olderMessages, liveMessages]);

  // Normalize readStates (Record<uid, CrewReadState> or array) into a safe iterable array
  const readStateList = useMemo<CrewReadState[]>(() => {
    if (!readStates) return [];
    if (Array.isArray(readStates)) return readStates;
    if (typeof readStates === 'object') return Object.values(readStates);
    return [];
  }, [readStates]);

  // Highest lastReadAtMs among OTHER crew members for blue read ticks
  const maxOtherReadAtMs = useMemo(() => {
    let best = 0;
    for (const s of readStateList) {
      if (s && s.uid !== currentUid && Number(s.lastReadAtMs || 0) > best) {
        best = Number(s.lastReadAtMs || 0);
      }
    }
    return best;
  }, [readStateList, currentUid]);

  const safeMemberCount = Math.max(
    1,
    Number(crew.memberCount || (Array.isArray(crew.members) ? crew.members.length : 1))
  );

  // Online member count (always includes current user when open)
  const onlineCount = useMemo(() => {
    const active = new Set<string>([currentUid]);
    for (const s of readStateList) {
      if (s && nowTick - Number(s.onlineAtMs || 0) <= ONLINE_WINDOW_MS) {
        active.add(s.uid);
      }
    }
    return Math.min(Math.max(1, active.size), safeMemberCount);
  }, [readStateList, currentUid, nowTick, safeMemberCount]);

  // Active typing indicator names
  const typingNames = useMemo(() => {
    return readStateList
      .filter((s) => s && s.uid !== currentUid && nowTick - Number(s.typingAtMs || 0) <= TYPING_WINDOW_MS)
      .map((s) => (s.displayName || 'Member').split(' ')[0] || 'Member');
  }, [readStateList, currentUid, nowTick]);

  const senderSeeds = useMemo<ChatUserSeed[]>(() => {
    const map = new Map<string, ChatUserSeed>();
    for (const m of rawMessages) {
      if (!m.senderId || m.senderId === currentUid || map.has(m.senderId)) continue;
      map.set(m.senderId, {
        uid: m.senderId,
        displayName: m.senderName || 'Student',
      });
    }
    return Array.from(map.values());
  }, [rawMessages, currentUid]);
  const senderProfiles = useChatUserProfiles(senderSeeds);

  // Map CrewChatMessage -> UnifiedChatMessage
  const unifiedMessages: UnifiedChatMessage[] = useMemo(() => {
    return rawMessages.map((m) => {
      const isMe = m.senderId === currentUid;
      const reactionFromDoc = m.reactions
        ? m.reactions[currentUid] || Object.values(m.reactions)[0] || null
        : null;
      const reaction = localReactions[m.id] ?? reactionFromDoc;
      const senderProf = !isMe ? senderProfiles[m.senderId] : undefined;

      return {
        id: m.id,
        senderId: m.senderId,
        senderName: m.senderName || 'Student',
        isMe,
        kind: 'msg',
        text: m.text || '',
        createdAtMs: m.createdAtMs,
        deliveryStatus: isMe
          ? maxOtherReadAtMs >= m.createdAtMs
            ? 'read'
            : 'sent'
          : undefined,
        media: m.media || null,
        gif: m.gif || null,
        replyTo: m.replyTo
          ? {
              id: m.replyTo.id,
              text: m.replyTo.text,
              senderName: m.replyTo.senderName,
              senderIsMe: false,
            }
          : null,
        reaction,
        senderPlusBadge: senderProf?.plusBadge ?? null,
        senderProBadge: senderProf?.proBadge ?? null,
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
  }, [rawMessages, currentUid, maxOtherReadAtMs, localReactions, senderProfiles]);

  const handleLoadOlder = useCallback(async () => {
    if (!oldestCursor || loadingOlder || !crew?.id) return;
    setLoadingOlder(true);
    try {
      const { messages: fetched, oldestSnap } = await fetchOlderCrewMessages(
        crew.id,
        oldestCursor,
        PAGE_SIZE
      );
      if (fetched.length > 0) {
        setOlderMessages((prev) => [...fetched, ...prev]);
      }
      setOldestCursor(oldestSnap);
      setHasMoreOlder(fetched.length >= PAGE_SIZE && Boolean(oldestSnap));
    } catch (err: any) {
      onToast(err?.message || 'Could not load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [oldestCursor, loadingOlder, crew?.id, onToast]);

  const handleTypingChange = useCallback(
    (typing: boolean) => {
      if (!crew?.id || !currentUid) return;
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (typing) {
        void setCrewTypingState(crew.id, currentUid, currentUserName, true).catch(() => {});
        typingTimerRef.current = window.setTimeout(() => {
          void setCrewTypingState(crew.id, currentUid, currentUserName, false).catch(() => {});
        }, 4000);
      } else {
        void setCrewTypingState(crew.id, currentUid, currentUserName, false).catch(() => {});
      }
    },
    [crew?.id, currentUid, currentUserName]
  );

  const handleSendText = useCallback(
    async (
      text: string,
      replyTo: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null
    ) => {
      const clean = text.trim();
      if (!clean) return;
      try {
        await sendCrewChatMessage({
          crewId: crew.id,
          senderId: currentUid,
          senderName: currentUserName,
          senderAvatarKey: currentUserAvatarKey,
          senderAvatarVariant: currentUserAvatarVariant,
          text: clean,
          replyTo: replyTo
            ? { id: replyTo.id, text: replyTo.text, senderName: replyTo.senderName }
            : null,
        });
      } catch (err: any) {
        onToast(err?.message || 'Could not send message.');
      }
    },
    [crew.id, currentUid, currentUserName, currentUserAvatarKey, currentUserAvatarVariant, onToast]
  );

  const handleSendMedia = useCallback(
    async (
      media: ChatMessageMedia,
      replyTo: { id: string; text: string; senderName?: string; senderIsMe?: boolean } | null
    ) => {
      try {
        await sendCrewChatMessage({
          crewId: crew.id,
          senderId: currentUid,
          senderName: currentUserName,
          senderAvatarKey: currentUserAvatarKey,
          senderAvatarVariant: currentUserAvatarVariant,
          text: '',
          media,
          replyTo: replyTo
            ? { id: replyTo.id, text: replyTo.text, senderName: replyTo.senderName }
            : null,
        });
      } catch (err: any) {
        onToast(err?.message || 'Could not send media.');
      }
    },
    [crew.id, currentUid, currentUserName, currentUserAvatarKey, currentUserAvatarVariant, onToast]
  );

  const handlePhotoFileSelected = useCallback(
    async (file: File, caption?: string) => {
      try {
        const dataUrl = await compressImageToDataUrl(file);
        await sendCrewChatMessage({
          crewId: crew.id,
          senderId: currentUid,
          senderName: currentUserName,
          senderAvatarKey: currentUserAvatarKey,
          senderAvatarVariant: currentUserAvatarVariant,
          // NEVER save raw filename as caption
          text: caption ? caption.trim() : '',
          media: {
            kind: 'image',
            url: dataUrl,
          },
        });
      } catch (err: any) {
        onToast(err?.message || 'Could not send photo.');
      }
    },
    [crew.id, currentUid, currentUserName, currentUserAvatarKey, currentUserAvatarVariant, onToast]
  );

  const handleVoiceSend = useCallback(
    async (durationSec: number) => {
      const formatted = `0:${String(Math.max(1, durationSec)).padStart(2, '0')}`;
      await sendCrewChatMessage({
        crewId: crew.id,
        senderId: currentUid,
        senderName: currentUserName,
        senderAvatarKey: currentUserAvatarKey,
        senderAvatarVariant: currentUserAvatarVariant,
        text: `🎤 Voice message · ${formatted}`,
        media: { kind: 'voice', url: '', name: `Voice message (${formatted})`, label: formatted },
      }).catch((err: any) => {
        onToast(err?.message || 'Could not send voice note.');
      });
    },
    [crew.id, currentUid, currentUserName, currentUserAvatarKey, currentUserAvatarVariant, onToast]
  );

  const handleDeleteMessage = useCallback(
    async (msgId: string) => {
      const target = rawMessages.find((m) => m.id === msgId);
      if (!target) return;
      if (target.senderId !== currentUid && !canModerate) {
        onToast('Only the sender or a crew admin can delete this message.');
        return;
      }
      setDeletingIds((prev) => new Set(prev).add(msgId));
      try {
        await deleteCrewChatMessage(crew.id, msgId);
        setOlderMessages((prev) => prev.filter((m) => m.id !== msgId));
        onToast('Message deleted');
      } catch (err: any) {
        onToast(err?.message || 'Could not delete message.');
      } finally {
        setDeletingIds((prev) => {
          const next = new Set(prev);
          next.delete(msgId);
          return next;
        });
      }
    },
    [rawMessages, currentUid, canModerate, crew.id, onToast]
  );

  const handleReactMessage = useCallback(
    (msgId: string, emoji: string) => {
      const target = rawMessages.find((m) => m.id === msgId);
      setLocalReactions((prev) => {
        const next = { ...prev };
        if (next[msgId] === emoji) delete next[msgId];
        else next[msgId] = emoji;
        return next;
      });
      void toggleCrewMessageReaction(
        crew.id,
        msgId,
        currentUid,
        emoji,
        target?.reactions
      ).catch(() => {});
    },
    [crew.id, currentUid, rawMessages]
  );

  const handleSendStudioGif = useCallback(
    async (gif: CrewGifPayload) => {
      const gifUrl = gif.kind === 'file' ? gif.url : `boardly-gif://${gif.id}`;
      const gifName = gif.kind === 'make' ? gif.text || 'Custom GIF' : 'Custom GIF';
      const gifSource = gif.kind === 'draw' ? 'drawn' : gif.kind === 'make' ? 'made' : 'uploaded';
      const media: ChatMessageMedia = {
        kind: 'gif',
        url: gifUrl,
        name: gifName,
        gif,
        source: gifSource,
      };
      // Also persist to user_stickers so it shows in My Stickers/GIFs
      void saveUserStickerRecord({
        type: 'gif',
        source: gifSource,
        url: gifUrl,
        name: gifName,
        payload: gif,
      })
        .then(() => setPickerRefreshSignal((n) => n + 1))
        .catch(() => {});

      await sendCrewChatMessage({
        crewId: crew.id,
        senderId: currentUid,
        senderName: currentUserName,
        senderAvatarKey: currentUserAvatarKey,
        senderAvatarVariant: currentUserAvatarVariant,
        text: '',
        media,
        gif,
      });
      setGifStudioOpen(false);
    },
    [crew.id, currentUid, currentUserName, currentUserAvatarKey, currentUserAvatarVariant]
  );

  const headerSubtitle = `${safeMemberCount} ${safeMemberCount === 1 ? 'member' : 'members'} · ${onlineCount} online`;

  return (
    <UnifiedChatRoom
      open={open}
      entered={open}
      ariaLabel={`${crew.name} crew chat`}
      title={crew.name}
      subtitle={headerSubtitle}
      subtitleOnline={onlineCount > 1}
      headerAvatar={
        <CrewPresetAvatar
          seed={crew.id}
          avatarKey={crew.avatarKey}
          avatarVariant={crew.avatarVariant}
          size={38}
        />
      }
      onBack={onClose}
      messages={unifiedMessages}
      emptyMessage={`Say hi to ${crew.name}!`}
      hasOlder={hasMoreOlder}
      loadingOlder={loadingOlder}
      onLoadOlder={() => void handleLoadOlder()}
      showSenderNames={true}
      typingNames={typingNames}
      showReadReceipts={true}
      deletingIds={deletingIds}
      isPlus={isPlus}
      canDeleteMessage={(msg) => msg.senderId === currentUid || canModerate}
      onRequireUpgrade={onRequireUpgrade}
      onOpenGifStudio={(mode) => {
        if (!isPlus) {
          onRequireUpgrade();
          return;
        }
        setGifStudioTab(mode || 'make');
        setGifStudioOpen(true);
      }}
      onSendText={handleSendText}
      onSendMedia={handleSendMedia}
      onTypingChange={handleTypingChange}
      onDeleteMessage={handleDeleteMessage}
      onReactMessage={handleReactMessage}
      onPhotoFileSelected={handlePhotoFileSelected}
      onVoiceSend={handleVoiceSend}
      onToast={onToast}
      pickerRefreshSignal={pickerRefreshSignal}
      extraPortals={
        <GifStudioSheet
          open={gifStudioOpen}
          initialTab={gifStudioTab}
          uid={currentUid}
          isPlus={isPlus}
          onClose={() => setGifStudioOpen(false)}
          onSendGif={handleSendStudioGif}
          onRequireUpgrade={onRequireUpgrade}
          onToast={onToast}
        />
      }
    />
  );
};

export default CrewGroupChatModal;
