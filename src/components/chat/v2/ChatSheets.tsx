import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChatIcon } from './ChatIcons';
import {
  CHAT_FONT_OPTIONS,
  CHAT_THEME_COLORS,
  DISAPPEARING_OPTIONS,
  MUTE_OPTIONS,
  REPORT_REASONS,
  getNameHue,
  getNameInitial,
  type ChatUserSettings,
} from './chatSettingsStore';

export type ActiveChatSheet =
  | null
  | 'safety'
  | 'block'
  | 'report'
  | 'mute'
  | 'customize'
  | 'disappearing'
  | 'privacy'
  | 'nicknames'
  | 'createGroup'
  | 'sharePlus';

export interface GroupContactCandidate {
  uid: string;
  displayName: string;
  username?: string | null;
}

interface ChatSheetsProps {
  activeSheet: ActiveChatSheet;
  onClose: () => void;
  partnerUid: string;
  partnerDisplayName: string;
  settings: ChatUserSettings;
  onUpdateSettings: (patch: Partial<ChatUserSettings>) => void;
  onBlockConfirm: () => void;
  onReportSubmit: (reason: string) => Promise<void>;
  onMuteSelect: (label: string, durationMs: number) => void;
  onDisappearingSelect: (ms: number, label: string) => void;
  onNicknamesSave: (nick: string, myNick: string) => void;
  onOpenSheet: (sheet: ActiveChatSheet) => void;
  onPickGallery: () => void;
  onPickDocument: () => void;
  onScheduleStudySession: () => void;
  groupCandidates: GroupContactCandidate[];
  onToast: (msg: string) => void;
}

export const ChatSheets: React.FC<ChatSheetsProps> = ({
  activeSheet,
  onClose,
  partnerUid,
  partnerDisplayName,
  settings,
  onUpdateSettings,
  onBlockConfirm,
  onReportSubmit,
  onMuteSelect,
  onDisappearingSelect,
  onNicknamesSave,
  onOpenSheet,
  onPickGallery,
  onPickDocument,
  onScheduleStudySession,
  groupCandidates,
  onToast,
}) => {
  const [nickInput, setNickInput] = useState(settings.nick);
  const [myNickInput, setMyNickInput] = useState(settings.myNick);
  const [groupName, setGroupName] = useState('');
  const [selectedGroupUids, setSelectedGroupUids] = useState<string[]>([partnerUid]);
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    if (activeSheet === 'nicknames') {
      setNickInput(settings.nick);
      setMyNickInput(settings.myNick);
    } else if (activeSheet === 'createGroup') {
      setGroupName('');
      setSelectedGroupUids(partnerUid ? [partnerUid] : []);
    }
  }, [activeSheet, settings.nick, settings.myNick, partnerUid]);

  useEffect(() => {
    if (!activeSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeSheet, onClose]);

  if (!activeSheet || typeof document === 'undefined') return null;

  const effectiveName = settings.nick.trim() || partnerDisplayName;

  const toggleGroupMember = (uid: string) => {
    setSelectedGroupUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleCreateGroup = () => {
    if (selectedGroupUids.length < 2) {
      onToast('Pick at least 2 people');
      return;
    }
    onClose();
    onToast('Group chats need multi-member backend support first');
  };

  const handleReportClick = async (reason: string) => {
    if (submittingReport) return;
    setSubmittingReport(true);
    try {
      await onReportSubmit(reason);
      onClose();
    } finally {
      setSubmittingReport(false);
    }
  };

  return createPortal(
    <div className="msg-portal">
      <div
        className="msg-bsh"
        role="dialog"
        aria-modal="true"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="msg-bsc" onClick={(e) => e.stopPropagation()}>
          {activeSheet === 'safety' && (
            <>
              <div className="msg-rd-ic" style={{ '--msg-hc': '#16a34a' } as React.CSSProperties}>
                <ChatIcon name="heroShield" size={36} />
              </div>
              <h3>Safety tips</h3>
              <div className="msg-rd-l">
                <div className="msg-rd-t">
                  <span className="msg-rd-n" aria-hidden="true">🔑</span>
                  <div>
                    <b>Guard your login</b>
                    <small>Never share your password or OTP with anyone.</small>
                  </div>
                </div>
                <div className="msg-rd-t">
                  <span className="msg-rd-n" aria-hidden="true">💸</span>
                  <div>
                    <b>Keep payments on Boardly</b>
                    <small>Don&apos;t pay anyone outside Boardly.</small>
                  </div>
                </div>
                <div className="msg-rd-t">
                  <span className="msg-rd-n" aria-hidden="true">🚩</span>
                  <div>
                    <b>Speak up</b>
                    <small>Block and report anyone who makes you uncomfortable.</small>
                  </div>
                </div>
              </div>
              <button type="button" className="msg-cta2" onClick={onClose}>
                Got it
              </button>
            </>
          )}

          {activeSheet === 'block' && (
            <>
              <div className="msg-rd-ic" style={{ '--msg-hc': '#d71921' } as React.CSSProperties}>
                <ChatIcon name="heroBlock" size={36} />
              </div>
              <h3>Block {effectiveName}?</h3>
              <div className="msg-rd-l">
                <div className="msg-rd-t">
                  <span className="msg-rd-n" aria-hidden="true">💬</span>
                  <div>
                    <b>No messages or calls</b>
                    <small>They won&apos;t be able to message or call you.</small>
                  </div>
                </div>
                <div className="msg-rd-t">
                  <span className="msg-rd-n" aria-hidden="true">🤫</span>
                  <div>
                    <b>Stays private</b>
                    <small>They won&apos;t be told you blocked them.</small>
                  </div>
                </div>
                <div className="msg-rd-t">
                  <span className="msg-rd-n" aria-hidden="true">↩️</span>
                  <div>
                    <b>Easy to undo</b>
                    <small>Unblock any time from Chat info.</small>
                  </div>
                </div>
              </div>
              <button type="button" className="msg-cta2" onClick={onBlockConfirm}>
                Block
              </button>
              <button type="button" className="msg-cta2 gh" onClick={onClose}>
                Cancel
              </button>
            </>
          )}

          {activeSheet === 'report' && (
            <>
              <div className="msg-rd-ic" style={{ '--msg-hc': '#f97316' } as React.CSSProperties}>
                <ChatIcon name="heroFlag" size={36} />
              </div>
              <h3>Report</h3>
              <p>Why are you reporting this chat?</p>
              {REPORT_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  className="msg-sr"
                  disabled={submittingReport}
                  onClick={() => void handleReportClick(reason)}
                >
                  <span>{reason}</span>
                </button>
              ))}
              <button type="button" className="msg-cta2 gh" onClick={onClose}>
                Cancel
              </button>
            </>
          )}

          {activeSheet === 'mute' && (
            <>
              <div className="msg-rd-ic" style={{ '--msg-hc': '#2f6bff' } as React.CSSProperties}>
                <ChatIcon name="heroMute" size={36} />
              </div>
              <h3>Mute notifications</h3>
              {MUTE_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className="msg-sr"
                  onClick={() => onMuteSelect(opt.label, opt.durationMs)}
                >
                  <span>{opt.label}</span>
                </button>
              ))}
              <button type="button" className="msg-cta2 gh" onClick={onClose}>
                Cancel
              </button>
            </>
          )}

          {activeSheet === 'customize' && (
            <>
              <h3>Customize</h3>
              <p>Changes apply right away in this chat.</p>
              <div className="msg-sw-lbl">Theme colour</div>
              <div className="msg-sw">
                {CHAT_THEME_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={settings.themeColor === color ? 'on' : ''}
                    style={{ background: color }}
                    aria-label={`Theme colour ${color}`}
                    onClick={() => onUpdateSettings({ themeColor: color })}
                  />
                ))}
              </div>
              <div className="msg-sw-lbl">Font</div>
              <div className="msg-fn">
                {CHAT_FONT_OPTIONS.map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    className={settings.fontFamily === f.value ? 'on' : ''}
                    style={{ fontFamily: f.value || undefined }}
                    onClick={() => onUpdateSettings({ fontFamily: f.value })}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button type="button" className="msg-cta2" onClick={onClose}>
                Done
              </button>
            </>
          )}

          {activeSheet === 'disappearing' && (
            <>
              <h3>Disappearing messages</h3>
              <p>New messages in this chat vanish after the time you choose.</p>
              {DISAPPEARING_OPTIONS.map((opt) => (
                <button
                  key={opt.ms}
                  type="button"
                  className={`msg-sr${settings.disappearingMs === opt.ms ? ' on' : ''}`}
                  onClick={() => onDisappearingSelect(opt.ms, opt.label)}
                >
                  <span>{opt.label}</span>
                </button>
              ))}
            </>
          )}

          {activeSheet === 'privacy' && (
            <>
              <h3>Privacy &amp; safety</h3>
              <button
                type="button"
                className="msg-sr"
                role="switch"
                aria-checked={settings.readReceipts}
                onClick={() => onUpdateSettings({ readReceipts: !settings.readReceipts })}
              >
                <span>Read receipts</span>
                <i className={`msg-tg${settings.readReceipts ? ' on' : ''}`} />
              </button>
              <button
                type="button"
                className="msg-sr"
                role="switch"
                aria-checked={settings.showActiveStatus}
                onClick={() => onUpdateSettings({ showActiveStatus: !settings.showActiveStatus })}
              >
                <span>Show active status</span>
                <i className={`msg-tg${settings.showActiveStatus ? ' on' : ''}`} />
              </button>
              <button
                type="button"
                className="msg-sr"
                role="switch"
                aria-checked={settings.restricted}
                onClick={() => {
                  const next = !settings.restricted;
                  onUpdateSettings({ restricted: next });
                  onToast(
                    next
                      ? 'Restricted. Their messages go to requests'
                      : 'Unrestricted'
                  );
                }}
              >
                <span>Restrict</span>
                <i className={`msg-tg${settings.restricted ? ' on' : ''}`} />
              </button>
              <button
                type="button"
                className="msg-sr danger"
                onClick={() => {
                  if (settings.blocked) {
                    onUpdateSettings({ blocked: false });
                    onClose();
                    onToast('Unblocked');
                  } else {
                    onOpenSheet('block');
                  }
                }}
              >
                <span>{settings.blocked ? 'Unblock' : 'Block'}</span>
              </button>
              <button
                type="button"
                className="msg-sr danger"
                onClick={() => onOpenSheet('report')}
              >
                <span>Report</span>
              </button>
            </>
          )}

          {activeSheet === 'nicknames' && (
            <>
              <h3>Nicknames</h3>
              <p>Only you can see these.</p>
              <input
                type="text"
                value={nickInput}
                onChange={(e) => setNickInput(e.target.value)}
                placeholder="Their nickname"
                maxLength={24}
                aria-label="Their nickname"
              />
              <input
                type="text"
                value={myNickInput}
                onChange={(e) => setMyNickInput(e.target.value)}
                placeholder="Your nickname"
                maxLength={24}
                aria-label="Your nickname"
              />
              <button
                type="button"
                className="msg-cta2"
                onClick={() => {
                  onNicknamesSave(nickInput.trim(), myNickInput.trim());
                  onClose();
                }}
              >
                Save
              </button>
            </>
          )}

          {activeSheet === 'createGroup' && (
            <>
              <h3>Create a group chat</h3>
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name"
                maxLength={28}
                aria-label="Group name"
              />
              {groupCandidates.length === 0 ? (
                <p style={{ marginTop: 12 }}>
                  Follow or message more students first to pick group members.
                </p>
              ) : (
                groupCandidates.map((person) => {
                  const picked = selectedGroupUids.includes(person.uid);
                  return (
                    <button
                      key={person.uid}
                      type="button"
                      className="msg-sr"
                      role="switch"
                      aria-checked={picked}
                      onClick={() => toggleGroupMember(person.uid)}
                    >
                      <span>{person.displayName}</span>
                      <i className={`msg-tg${picked ? ' on' : ''}`} />
                    </button>
                  );
                })
              )}
              <button
                type="button"
                className="msg-cta2"
                onClick={handleCreateGroup}
              >
                Create group
              </button>
              <button type="button" className="msg-cta2 gh" onClick={onClose}>
                Cancel
              </button>
            </>
          )}

          {activeSheet === 'sharePlus' && (
            <>
              <h3>Share</h3>
              <button
                type="button"
                className="msg-sr"
                onClick={() => {
                  onClose();
                  onPickDocument();
                }}
              >
                <ChatIcon name="file" size={20} />
                <span>Document</span>
              </button>
              <button
                type="button"
                className="msg-sr"
                onClick={() => {
                  onClose();
                  onPickGallery();
                }}
              >
                <ChatIcon name="img" size={20} />
                <span>Photo from gallery</span>
              </button>
              <button
                type="button"
                className="msg-sr"
                onClick={() => {
                  onClose();
                  onScheduleStudySession();
                }}
              >
                <ChatIcon name="clock" size={20} />
                <span>Schedule a study session</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

interface CallingOverlayProps {
  mode: 'voice' | 'video' | null;
  partnerName: string;
  partnerPhotoUrl?: string | null;
  onEnd: () => void;
}

export const CallingOverlay: React.FC<CallingOverlayProps> = ({
  mode,
  partnerName,
  partnerPhotoUrl,
  onEnd,
}) => {
  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onEnd();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [mode, onEnd]);

  if (!mode || typeof document === 'undefined') return null;

  return createPortal(
    <div className="msg-portal">
      <div className="msg-cal" role="dialog" aria-modal="true" aria-label="Call">
        <span
          className="msg-pfp"
          style={{ '--msg-h': getNameHue(partnerName) } as React.CSSProperties}
        >
          {partnerPhotoUrl ? (
            <img src={partnerPhotoUrl} alt={partnerName} />
          ) : (
            getNameInitial(partnerName)
          )}
        </span>
        <b>{partnerName}</b>
        <span className="msg-cal-st">
          {mode === 'video' ? 'Video calling…' : 'Calling…'}
        </span>
        <span className="msg-cal-note">
          Live voice and video calling requires a WebRTC calling server to connect.
        </span>
        <button
          type="button"
          className="msg-cal-end"
          aria-label="End call"
          onClick={onEnd}
        >
          <ChatIcon name="phone" size={26} />
        </button>
      </div>
    </div>,
    document.body
  );
};

interface PhotoLightboxProps {
  imageUrl: string | null;
  onClose: () => void;
}

export const PhotoLightbox: React.FC<PhotoLightboxProps> = ({ imageUrl, onClose }) => {
  useEffect(() => {
    if (!imageUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [imageUrl, onClose]);

  if (!imageUrl || typeof document === 'undefined') return null;

  return createPortal(
    <div className="msg-portal">
      <div
        className="msg-lbx"
        role="dialog"
        aria-modal="true"
        aria-label="Photo viewer"
        onClick={onClose}
      >
        <img src={imageUrl} alt="Shared media" onClick={(e) => e.stopPropagation()} />
      </div>
    </div>,
    document.body
  );
};
