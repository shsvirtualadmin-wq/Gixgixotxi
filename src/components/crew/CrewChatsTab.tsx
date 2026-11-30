import React from 'react';
import {
  formatChatTime,
  type BoardlyCrew,
  type CrewChatMessage,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import { formatChatPreview, type MediaPreviewKind } from '@/utils/chatMediaPreview';
import { CrewPresetAvatar } from './CrewAvatar';

interface CrewChatsTabProps {
  crew: BoardlyCrew | null;
  crewLoaded?: boolean;
  currentUid: string;
  readStates: Record<string, CrewReadState>;
  lastMessage: CrewChatMessage | null;
  unreadCount: number;
  onOpenChat: () => void;
  onOpenFind: () => void;
  onOpenCreate: () => void;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export const CrewChatsTab: React.FC<CrewChatsTabProps> = ({
  crew,
  crewLoaded = true,
  currentUid,
  readStates,
  lastMessage,
  unreadCount,
  onOpenChat,
  onOpenFind,
  onOpenCreate,
}) => {
  if (!crewLoaded) {
    return (
      <div className="crw-pan">
        <div className="crw-c crw-in" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="crw-sh">
            <h2>Crew group chat</h2>
          </div>
          <p className="crw-emp">Loading your crew chat…</p>
        </div>
      </div>
    );
  }

  if (!crew) {
    return (
      <div className="crw-pan">
        <div className="crw-c crw-in" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="crw-sh">
            <h2>Crew group chat</h2>
          </div>
          <p className="crw-emp">
            Join or create a crew to unlock your crew group chat. For private 1-to-1 chats, use Boardly Messages.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 8 }}>
            <button type="button" className="crw-pb" onClick={onOpenCreate}>
              Create a crew
            </button>
            <button type="button" className="crw-sb" onClick={onOpenFind}>
              Find a crew
            </button>
          </div>
        </div>
      </div>
    );
  }

  const nowMs = Date.now();
  const members = Array.isArray(crew.members) ? crew.members : [];
  const onlineCount = members.filter(
    (m) => m.uid === currentUid || (readStates[m.uid] && nowMs - readStates[m.uid].onlineAtMs < ONLINE_WINDOW_MS)
  ).length;

  let previewText = 'No messages yet';
  if (lastMessage) {
    const mediaKind: MediaPreviewKind | null =
      lastMessage.media?.kind === 'image'
        ? 'image'
        : lastMessage.media?.kind === 'sticker'
        ? 'sticker'
        : lastMessage.media?.kind === 'gif' || lastMessage.gif
        ? 'gif'
        : lastMessage.media?.kind === 'voice'
        ? 'voice'
        : lastMessage.media?.kind === 'video'
        ? 'video'
        : null;
    const isMe = lastMessage.senderId === currentUid;
    const formatted = formatChatPreview({
      text: lastMessage.text,
      mediaKind,
      isOwnMessage: isMe,
    });
    previewText = isMe
      ? formatted
      : `${lastMessage.senderName.split(' ')[0]}: ${formatted}`;
  } else if (crew.lastMessageText) {
    const lastSenderId = (crew as BoardlyCrew & { lastMessageSenderId?: string }).lastMessageSenderId;
    const isMe = Boolean(lastSenderId && lastSenderId === currentUid);
    const formatted = formatChatPreview({
      text: crew.lastMessageText,
      isOwnMessage: isMe,
    });
    previewText = isMe
      ? formatted
      : `${crew.lastMessageSenderName ? `${crew.lastMessageSenderName.split(' ')[0]}: ` : ''}${formatted}`;
  }

  const previewTime = lastMessage
    ? formatChatTime(lastMessage.createdAtMs)
    : crew.lastMessageAtMs
    ? formatChatTime(crew.lastMessageAtMs)
    : '';

  const solo = members.length < 2;

  return (
    <div className="crw-pan">
      <div className="crw-c crw-in" style={{ '--i': 0 } as React.CSSProperties}>
        <div className="crw-sh">
          <h2>Crew group chat</h2>
          <span>
            {members.length} members · {onlineCount} online
          </span>
        </div>

        <div className="crw-stk" aria-hidden="true">
          {members.slice(0, 8).map((m) => (
            <span key={m.uid} className="crw-stk-item">
              <CrewPresetAvatar
                seed={m.uid}
                avatarKey={m.avatarKey}
                avatarVariant={m.avatarVariant}
                size={34}
              />
            </span>
          ))}
        </div>

        <button
          type="button"
          className="crw-cl"
          style={{ borderTop: 0 }}
          onClick={onOpenChat}
        >
          <CrewPresetAvatar
            seed={crew.id}
            avatarKey={crew.avatarKey}
            avatarVariant={crew.avatarVariant}
            size={46}
          />
          <span className="crw-cm">
            <b>{crew.name}</b>
            <small>{previewText}</small>
          </span>
          <span className="crw-ct">
            {previewTime ? <span>{previewTime}</span> : null}
            {unreadCount > 0 ? <i className="crw-ub">{unreadCount}</i> : null}
          </span>
        </button>

        <p className="crw-note" style={{ margin: '10px 0 0' }}>
          One chat for the whole crew. Everyone in {crew.name} can read and write here. For private chats, use Boardly Messages.
        </p>
      </div>

      {solo ? (
        <div className="crw-c crw-in" style={{ '--i': 1 } as React.CSSProperties}>
          <p className="crw-emp">
            You are the only one here. Share code {crew.code} so your crew can join the chat.
          </p>
        </div>
      ) : null}
    </div>
  );
};

export default CrewChatsTab;
