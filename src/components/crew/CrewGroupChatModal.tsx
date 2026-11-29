import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  formatChatTime,
  MAX_CREW_MESSAGE_LENGTH,
  type BoardlyCrew,
  type CrewChatMessage,
  type CrewReadState,
} from '@/services/boardlyCrewService';
import { CrewPresetAvatar } from './CrewAvatar';
import { GifRenderer, usePrefersReducedMotion } from './GifRenderer';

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
const GROUP_WINDOW_MS = 5 * 60 * 1000;
const NEAR_BOTTOM_THRESHOLD_PX = 110;

interface MessageGroup {
  key: string;
  senderId: string;
  senderName: string;
  senderAvatarKey?: string;
  senderAvatarVariant?: number;
  isMe: boolean;
  messages: CrewChatMessage[];
  lastCreatedAtMs: number;
}

interface DaySection {
  dayKey: string;
  label: string;
  groups: MessageGroup[];
}

function getLocalDayKey(ms: number): string {
  const d = new Date(ms || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDayDividerLabel(ms: number): string {
  const d = new Date(ms || Date.now());
  const now = new Date();
  const todayKey = getLocalDayKey(now.getTime());
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getLocalDayKey(yest.getTime());
  const msgKey = getLocalDayKey(d.getTime());

  if (msgKey === todayKey) return 'Today';
  if (msgKey === yestKey) return 'Yesterday';
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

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
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: string;
    top: string;
  } | null>(null);

  const reducedMotion = usePrefersReducedMotion();
  const listRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const justOpenedRef = useRef<boolean>(false);
  const forceScrollOnNextRef = useRef<boolean>(false);
  const prevFirstIdRef = useRef<string | null>(null);
  const prevLastIdRef = useRef<string | null>(null);
  const prevScrollHeightRef = useRef<number>(0);

  const scrollToBottom = useCallback(
    (instant = false) => {
      const el = listRef.current;
      if (!el) return;
      el.scrollTo({
        top: el.scrollHeight,
        behavior: instant || reducedMotion ? 'auto' : 'smooth',
      });
    },
    [reducedMotion]
  );

  // Escape key closes chat
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Keep composer cleanly above the mobile on-screen keyboard via visualViewport
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.visualViewport) {
      setViewportMetrics(null);
      return;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      setViewportMetrics({
        height: `${Math.round(vv.height)}px`,
        top: `${Math.round(vv.offsetTop)}px`,
      });
      if (isNearBottomRef.current) {
        requestAnimationFrame(() => scrollToBottom(true));
      }
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [open, scrollToBottom]);

  // Mark open transition so initial render snaps straight to newest message
  useEffect(() => {
    if (open) {
      justOpenedRef.current = true;
      isNearBottomRef.current = true;
      prevFirstIdRef.current = null;
      prevLastIdRef.current = null;
    }
  }, [open]);

  // Smart scroll: snap on open, preserve scroll when loading older, smooth-scroll only on own send or when near bottom
  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (!el) return;

    const firstId = messages[0]?.id ?? null;
    const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
    const lastId = lastMsg?.id ?? null;

    if (justOpenedRef.current) {
      justOpenedRef.current = false;
      prevFirstIdRef.current = firstId;
      prevLastIdRef.current = lastId;
      prevScrollHeightRef.current = el.scrollHeight;
      requestAnimationFrame(() => scrollToBottom(true));
      return;
    }

    const prependedOlder =
      prevFirstIdRef.current !== null &&
      firstId !== prevFirstIdRef.current &&
      lastId === prevLastIdRef.current;

    if (prependedOlder) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      if (delta > 0) {
        el.scrollTop += delta;
      }
    } else if (lastId !== prevLastIdRef.current) {
      const isMyNewMessage = lastMsg?.senderId === currentUid;
      if (forceScrollOnNextRef.current || isMyNewMessage || isNearBottomRef.current) {
        forceScrollOnNextRef.current = false;
        requestAnimationFrame(() => scrollToBottom(false));
      }
    }

    prevFirstIdRef.current = firstId;
    prevLastIdRef.current = lastId;
    prevScrollHeightRef.current = el.scrollHeight;
  }, [open, messages, currentUid, scrollToBottom]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
      }
    };
  }, []);

  const daySections = useMemo<DaySection[]>(() => {
    const sections: DaySection[] = [];
    for (const msg of messages) {
      const dayKey = getLocalDayKey(msg.createdAtMs);
      let section = sections[sections.length - 1];
      if (!section || section.dayKey !== dayKey) {
        section = {
          dayKey,
          label: formatDayDividerLabel(msg.createdAtMs),
          groups: [],
        };
        sections.push(section);
      }

      const prevGroup = section.groups[section.groups.length - 1];
      const canJoinPrev =
        prevGroup &&
        prevGroup.senderId === msg.senderId &&
        Math.abs((msg.createdAtMs || 0) - (prevGroup.lastCreatedAtMs || 0)) <= GROUP_WINDOW_MS;

      if (canJoinPrev) {
        prevGroup.messages.push(msg);
        prevGroup.lastCreatedAtMs = msg.createdAtMs;
      } else {
        section.groups.push({
          key: msg.id,
          senderId: msg.senderId,
          senderName: msg.senderName,
          senderAvatarKey: msg.senderAvatarKey,
          senderAvatarVariant: msg.senderAvatarVariant,
          isMe: msg.senderId === currentUid,
          messages: [msg],
          lastCreatedAtMs: msg.createdAtMs,
        });
      }
    }
    return sections;
  }, [messages, currentUid]);

  const nowMs = Date.now();
  const typingNames = useMemo(
    () =>
      Object.values(readStates)
        .filter(
          (s) =>
            s.uid !== currentUid &&
            s.typingAtMs > 0 &&
            nowMs - s.typingAtMs < TYPING_WINDOW_MS
        )
        .map((s) => s.displayName.split(' ')[0]),
    [readStates, currentUid, nowMs]
  );

  // Gently keep typing bubble visible only if user is already near bottom
  useEffect(() => {
    if (open && typingNames.length > 0 && isNearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom(false));
    }
  }, [open, typingNames.length, scrollToBottom]);

  if (!open) return null;

  const onlineCount = crew.members.filter(
    (m) =>
      m.uid === currentUid ||
      (readStates[m.uid] && nowMs - readStates[m.uid].onlineAtMs < ONLINE_WINDOW_MS)
  ).length;

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    prevScrollHeightRef.current = el.scrollHeight;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
  };

  const handleLoadOlderClick = async () => {
    if (listRef.current) {
      prevScrollHeightRef.current = listRef.current.scrollHeight;
    }
    await onLoadOlder();
  };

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
    forceScrollOnNextRef.current = true;
    onTypingChange(false);
    try {
      await onSendText(clean);
      requestAnimationFrame(() => scrollToBottom(false));
    } catch {
      forceScrollOnNextRef.current = false;
      setDraft(clean);
    } finally {
      setSending(false);
    }
  };

  const containerStyle = viewportMetrics
    ? ({
        '--crw-vv-h': viewportMetrics.height,
        '--crw-vv-top': viewportMetrics.top,
      } as React.CSSProperties)
    : undefined;

  const content = (
    <div
      className="crw-portal crw-cv"
      style={containerStyle}
      role="dialog"
      aria-modal="true"
      aria-label={`${crew.name} group chat`}
    >
      <div className="crw-cvi">
        {/* Floating borderless blurred pill header */}
        <div className="crw-cvh">
          <button
            type="button"
            className="crw-rb"
            aria-label="Back to chats"
            onClick={onClose}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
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
                <span className="crw-d">{crew.members.length}</span> members ·{' '}
                <span className="crw-d">{onlineCount}</span> online
              </small>
            </div>
          </div>
        </div>

        {/* Scrollable message stream beneath floating pill header */}
        <div
          ref={listRef}
          className="crw-cvm"
          aria-live="polite"
          onScroll={handleListScroll}
        >
          {hasOlder ? (
            <div style={{ textAlign: 'center', marginBottom: 4 }}>
              <button
                type="button"
                className="crw-load-older"
                disabled={loadingOlder}
                onClick={() => void handleLoadOlderClick()}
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
            daySections.map((section) => (
              <div key={section.dayKey} className="crw-day-sec">
                <div className="crw-dv-wrap">
                  <span className="crw-dv">{section.label}</span>
                </div>

                {section.groups.map((group) => (
                  <div
                    key={group.key}
                    className={`crw-mg ${group.isMe ? 'me' : 'th'}`}
                  >
                    {!group.isMe ? (
                      <div className="crw-mg-av">
                        <CrewPresetAvatar
                          seed={group.senderId}
                          avatarKey={group.senderAvatarKey}
                          avatarVariant={group.senderAvatarVariant}
                          size={30}
                        />
                      </div>
                    ) : null}

                    <div className="crw-mc2">
                      {!group.isMe ? (
                        <small className="crw-sn">{group.senderName}</small>
                      ) : null}

                      {group.messages.map((m) => (
                        <div key={m.id} className="crw-msg-row">
                          {m.gif ? (
                            <div className="crw-bb crw-bb-gif">
                              <GifRenderer gif={m.gif} />
                            </div>
                          ) : (
                            <div className="crw-bb">{m.text}</div>
                          )}

                          {canDeleteMessages ? (
                            <button
                              type="button"
                              className="crw-del-btn"
                              onClick={() => void onDeleteMessage(m.id)}
                              aria-label="Delete message"
                            >
                              Delete
                            </button>
                          ) : null}
                        </div>
                      ))}

                      <small className="crw-tm">
                        {formatChatTime(group.lastCreatedAtMs)}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            ))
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

        {/* Floating borderless pill composer */}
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
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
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
            className="crw-sd"
            aria-label="Send"
            disabled={!draft.trim() || sending}
            onClick={() => void handleSend()}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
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
