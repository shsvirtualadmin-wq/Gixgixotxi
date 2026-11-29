import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  formatChatTime,
  MAX_CREW_MESSAGE_LENGTH,
  type BoardlyCrew,
  type CrewChatMessage,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import { CrewPresetAvatar } from './CrewAvatar';
import { GifRenderer } from './GifRenderer';

interface CrewGroupChatModalProps {
  open: boolean;
  crew: BoardlyCrew;
  currentUid: string;
  isPlus: boolean;
  canDeleteMessages: boolean;
  messages: CrewChatMessage[];
  hasOlder: boolean;
  loadingOlder: boolean;
  readStates: Record<string, CrewReadState>;
  onClose: () => void;
  onLoadOlder: () => Promise<void>;
  onSendText: (text: string) => Promise<void>;
  onTypingChange: (typing: boolean) => void;
  onDeleteMessage: (msgId: string) => Promise<void>;
  onPressGifButton: () => void;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const TYPING_WINDOW_MS = 4500;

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
  onTypingChange,
  onDeleteMessage,
  onPressGifButton,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const prevCountRef = useRef<number>(0);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    // Auto-scroll to newest on open or when a new message arrives at the bottom
    if (messages.length >= prevCountRef.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
    prevCountRef.current = messages.length;
  }, [open, messages.length]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const nowMs = Date.now();
  const onlineCount = crew.members.filter(
    (m) =>
      m.uid === currentUid ||
      (readStates[m.uid] && nowMs - readStates[m.uid].onlineAtMs < ONLINE_WINDOW_MS)
  ).length;

  const typingNames = Object.values(readStates)
    .filter((s) => s.uid !== currentUid && s.typingAtMs > 0 && nowMs - s.typingAtMs < TYPING_WINDOW_MS)
    .map((s) => s.displayName.split(' ')[0]);

  const handleInputChange = (val: string) => {
    setDraft(val);
    onTypingChange(val.trim().length > 0);
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      onTypingChange(false);
    }, 3500);
  };

  const handleSend = async () => {
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    setDraft('');
    onTypingChange(false);
    try {
      await onSendText(clean);
    } catch {
      setDraft(clean);
    } finally {
      setSending(false);
    }
  };

  const content = (
    <div
      className="crw-portal crw-cv"
      role="dialog"
      aria-modal="true"
      aria-label={`${crew.name} group chat`}
    >
      <div className="crw-cvi">
        {/* Floating blurred rounded-pill header */}
        <div className="crw-cvh">
          <button
            type="button"
            className="crw-rb"
            aria-label="Back to chats"
            onClick={onClose}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>

          <div className="crw-chd">
            <CrewPresetAvatar
              seed={crew.id}
              avatarKey={crew.avatarKey}
              avatarVariant={crew.avatarVariant}
              size={38}
            />
            <div className="crw-chd-meta">
              <b>{crew.name}</b>
              <small>
                {crew.members.length} members · {onlineCount} online
              </small>
            </div>
          </div>
        </div>

        {/* Scrollable message stream (scrolls smoothly beneath floating pill) */}
        <div ref={listRef} className="crw-cvm" aria-live="polite">
          {hasOlder ? (
            <div style={{ textAlign: 'center', marginBottom: 6 }}>
              <button
                type="button"
                className="crw-sb"
                disabled={loadingOlder}
                onClick={() => void onLoadOlder()}
              >
                {loadingOlder ? 'Loading...' : 'Load older messages'}
              </button>
            </div>
          ) : null}

          {messages.length === 0 ? (
            <p className="crw-emp" style={{ marginTop: 24 }}>
              No messages yet. Say hi to your crew.
            </p>
          ) : (
            <>
              <div className="crw-dv">Crew chat</div>
              {messages.map((m) => {
                const isMe = m.senderId === currentUid;
                return (
                  <div key={m.id} className={`crw-mg ${isMe ? 'me' : 'th'}`}>
                    {!isMe ? (
                      <CrewPresetAvatar
                        seed={m.senderId}
                        avatarKey={m.senderAvatarKey}
                        avatarVariant={m.senderAvatarVariant}
                        size={30}
                      />
                    ) : null}
                    <div className="crw-mc2">
                      {!isMe ? <small className="crw-sn">{m.senderName}</small> : null}
                      {m.gif ? (
                        <GifRenderer gif={m.gif} />
                      ) : (
                        <div className="crw-bb">{m.text}</div>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <small className="crw-tm">{formatChatTime(m.createdAtMs)}</small>
                        {canDeleteMessages ? (
                          <button
                            type="button"
                            onClick={() => void onDeleteMessage(m.id)}
                            aria-label="Delete message"
                            style={{
                              border: 0,
                              background: 'transparent',
                              color: 'var(--crw-mut)',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: '0 4px',
                            }}
                          >
                            Delete
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {typingNames.length > 0 ? (
            <div className="crw-mg th">
              <div className="crw-mc2">
                <small className="crw-sn">
                  {typingNames.slice(0, 2).join(', ')} typing...
                </small>
                <div className="crw-bb ty" aria-label="Typing">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Input Bar */}
        <div className="crw-cvc">
          <button
            type="button"
            className="crw-gbtn"
            aria-label={isPlus ? 'Send a GIF' : 'GIFs require Boardly Plus'}
            onClick={onPressGifButton}
          >
            GIF
            {!isPlus ? (
              <span className="crw-lkb" aria-hidden="true">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="11" width="14" height="9" rx="2" />
                  <path d="M8 11V8a4 4 0 018 0v3" />
                </svg>
              </span>
            ) : null}
          </button>

          <input
            type="text"
            className="crw-ci"
            placeholder="Message"
            aria-label="Message"
            autoComplete="off"
            enterKeyHint="send"
            maxLength={MAX_CREW_MESSAGE_LENGTH}
            value={draft}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
          />

          <button
            type="button"
            className="crw-sd crw-raise"
            aria-label="Send"
            disabled={!draft.trim() || sending}
            onClick={() => void handleSend()}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V6M6 11l6-6 6 6" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default CrewGroupChatModal;
