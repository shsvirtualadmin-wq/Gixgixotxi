import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChatIcon } from './ChatIcons';
import {
  formatDisappearingLabel,
  formatFileSize,
  getNameHue,
  getNameInitial,
  isChatMuted,
  type ChatUserSettings,
  type LocalMediaItem,
} from './chatSettingsStore';
import type { ActiveChatSheet } from './ChatSheets';

interface ChatInfoViewProps {
  isOpen: boolean;
  onClose: () => void;
  partnerUid: string;
  partnerName: string;
  partnerUsername?: string | null;
  partnerPhotoUrl?: string | null;
  partnerBadge?: React.ReactNode;
  settings: ChatUserSettings;
  sharedImages: LocalMediaItem[];
  sharedFiles: LocalMediaItem[];
  onOpenProfile: () => void;
  onOpenSearch: () => void;
  onToggleMute: () => void;
  onToggleRestrict: () => void;
  onToggleBlock: () => void;
  onOpenSheet: (sheet: ActiveChatSheet) => void;
  onOpenPhoto: (url: string) => void;
}

export const ChatInfoView: React.FC<ChatInfoViewProps> = ({
  isOpen,
  onClose,
  partnerName,
  partnerUsername,
  partnerPhotoUrl,
  partnerBadge,
  settings,
  sharedImages,
  sharedFiles,
  onOpenProfile,
  onOpenSearch,
  onToggleMute,
  onToggleRestrict,
  onToggleBlock,
  onOpenSheet,
  onOpenPhoto,
}) => {
  const [mounted, setMounted] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState<'media' | 'files'>('media');

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      const raf = requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    setOptionsOpen(false);
    const timer = window.setTimeout(() => setMounted(false), 340);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (optionsOpen) {
          setOptionsOpen(false);
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, optionsOpen, onClose]);

  if (!mounted || typeof document === 'undefined') return null;

  const displayName = settings.nick.trim() || partnerName;
  const muted = isChatMuted(settings);

  return createPortal(
    <div className="msg-portal">
      <div
        className={`msg-ov info${visible ? ' on' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Chat info"
        onClick={() => {
          if (optionsOpen) setOptionsOpen(false);
        }}
      >
        <div className="msg-ovh noborder">
          <div className="msg-ovh-in">
            <button
              type="button"
              className="msg-rb"
              aria-label="Back"
              onClick={onClose}
            >
              <ChatIcon name="back" size={22} />
            </button>
          </div>
        </div>

        <div className="msg-ovb info-body">
          {/* Avatar + name */}
          <div className="msg-ih">
            <span
              className="msg-pfp big"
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
              {partnerBadge}
            </b>
            {partnerUsername ? <small>@{partnerUsername.replace(/^@/, '')}</small> : null}
            {settings.statusEmoji ? <div className="msg-ist">{settings.statusEmoji}</div> : null}
          </div>

          {/* 4 round action buttons + Options corner dropdown */}
          <div className="msg-iac">
            <button type="button" onClick={onOpenProfile}>
              <span>
                <ChatIcon name="user" size={22} />
              </span>
              Profile
            </button>
            <button type="button" onClick={onOpenSearch}>
              <span>
                <ChatIcon name="search" size={22} />
              </span>
              Search
            </button>
            <button type="button" onClick={onToggleMute}>
              <span>
                <ChatIcon name={muted ? 'boff' : 'bell'} size={22} />
              </span>
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              aria-expanded={optionsOpen}
              onClick={(e) => {
                e.stopPropagation();
                setOptionsOpen((v) => !v);
              }}
            >
              <span>
                <ChatIcon name="dots" size={22} />
              </span>
              Options
            </button>

            {optionsOpen && (
              <div
                className="msg-opm"
                role="menu"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOptionsOpen(false);
                    onToggleRestrict();
                  }}
                >
                  <ChatIcon name="rst" size={22} />
                  {settings.restricted ? 'Unrestrict' : 'Restrict'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="rd2"
                  onClick={() => {
                    setOptionsOpen(false);
                    onToggleBlock();
                  }}
                >
                  <ChatIcon name="ban" size={22} />
                  {settings.blocked ? 'Unblock' : 'Block'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="rd2"
                  onClick={() => {
                    setOptionsOpen(false);
                    onOpenSheet('report');
                  }}
                >
                  <ChatIcon name="flag" size={22} />
                  Report
                </button>
              </div>
            )}
          </div>

          {/* Settings rows with dotted dividers */}
          <div className="msg-il">
            <button
              type="button"
              style={{ '--msg-i': 0 } as React.CSSProperties}
              onClick={() => onOpenSheet('customize')}
            >
              <i className="dot" style={{ background: settings.themeColor }} />
              <div>
                <b>Customize</b>
                <small>Theme and font</small>
              </div>
            </button>

            <button
              type="button"
              style={{ '--msg-i': 1 } as React.CSSProperties}
              onClick={() => onOpenSheet('disappearing')}
            >
              <span className="ico">
                <ChatIcon name="clock" size={26} />
              </span>
              <div>
                <b>Disappearing messages</b>
                <small>{formatDisappearingLabel(settings.disappearingMs)}</small>
              </div>
            </button>

            <button
              type="button"
              style={{ '--msg-i': 2 } as React.CSSProperties}
              onClick={() => onOpenSheet('privacy')}
            >
              <span className="ico">
                <ChatIcon name="lock" size={26} />
              </span>
              <div>
                <b>Privacy &amp; safety</b>
              </div>
            </button>

            <button
              type="button"
              style={{ '--msg-i': 3 } as React.CSSProperties}
              onClick={() => onOpenSheet('nicknames')}
            >
              <span className="ico">
                <ChatIcon name="nick" size={26} />
              </span>
              <div>
                <b>Nicknames</b>
              </div>
            </button>

            <button
              type="button"
              style={{ '--msg-i': 4 } as React.CSSProperties}
              onClick={() => onOpenSheet('createGroup')}
            >
              <span className="ico">
                <ChatIcon name="grp" size={26} />
              </span>
              <div>
                <b>Create a group chat</b>
              </div>
            </button>
          </div>

          {/* Shared media & files tabs */}
          <div className="msg-itb" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mediaTab === 'media'}
              aria-label="Media"
              className={mediaTab === 'media' ? 'on' : ''}
              onClick={() => setMediaTab('media')}
            >
              <ChatIcon name="img" size={24} />
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mediaTab === 'files'}
              aria-label="Files"
              className={mediaTab === 'files' ? 'on' : ''}
              onClick={() => setMediaTab('files')}
            >
              <ChatIcon name="file" size={24} />
            </button>
            <div
              className="msg-itb-bar"
              style={{
                transform: mediaTab === 'media' ? 'translateX(0%)' : 'translateX(100%)',
              }}
            />
          </div>

          {mediaTab === 'media' ? (
            sharedImages.length > 0 ? (
              <div className="msg-mgd">
                {sharedImages.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label="Open media"
                    style={{ '--msg-i': Math.min(idx, 12) } as React.CSSProperties}
                    onClick={() => onOpenPhoto(item.url)}
                  >
                    <img src={item.url} alt={item.name || 'Shared photo'} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="msg-nem">
                <b>No shared media yet</b>
                Photos you send will show up here.
              </div>
            )
          ) : sharedFiles.length > 0 ? (
            <div className="msg-files-list">
              {sharedFiles.map((file) => (
                <div key={file.id} className="msg-file-row">
                  <ChatIcon name="file" size={22} />
                  <div>
                    <b>{file.name}</b>
                    {file.sizeBytes ? <small>{formatFileSize(file.sizeBytes)}</small> : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="msg-nem">
              <b>No shared files</b>
              Documents you share will show up here.
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
