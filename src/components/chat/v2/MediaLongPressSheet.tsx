import React, { useEffect } from 'react';
import { GifRenderer } from '@/components/crew/GifRenderer';
import type { CrewGifPayload } from '@/services/boardlyCrewService';
import type { UserStickerSource, UserStickerType } from '@/services/userStickersService';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍'];

export interface PickerLongPressTarget {
  mode: 'picker';
  id: string;
  type: UserStickerType;
  source: UserStickerSource;
  url: string;
  name: string;
  gif?: CrewGifPayload | null;
  isFavorite: boolean;
  canRemove: boolean;
  canReport: boolean;
}

export interface MessageLongPressTarget {
  mode: 'message';
  messageId: string;
  text: string;
  isMe: boolean;
  senderName?: string;
  mediaKind?: 'sticker' | 'gif' | 'image' | 'file' | null;
  mediaUrl?: string;
  mediaName?: string;
  gif?: CrewGifPayload | null;
  isFavorite?: boolean;
  canDelete: boolean;
  canSaveMedia: boolean;
}

export type LongPressTarget = PickerLongPressTarget | MessageLongPressTarget;

interface MediaLongPressSheetProps {
  target: LongPressTarget | null;
  onClose: () => void;
  // Picker actions
  onPickerSend?: (target: PickerLongPressTarget) => void;
  onPickerToggleFavorite?: (target: PickerLongPressTarget) => void;
  onPickerRemove?: (target: PickerLongPressTarget) => void;
  onPickerReport?: (target: PickerLongPressTarget) => void;
  // Message actions
  onMessageReact?: (messageId: string, emoji: string) => void;
  onMessageReply?: (target: MessageLongPressTarget) => void;
  onMessageCopy?: (target: MessageLongPressTarget) => void;
  onMessageDelete?: (messageId: string) => void;
  onMessageSaveMedia?: (target: MessageLongPressTarget) => void;
  onMessageToggleFavorite?: (target: MessageLongPressTarget) => void;
}

export const MediaLongPressSheet: React.FC<MediaLongPressSheetProps> = ({
  target,
  onClose,
  onPickerSend,
  onPickerToggleFavorite,
  onPickerRemove,
  onPickerReport,
  onMessageReact,
  onMessageReply,
  onMessageCopy,
  onMessageDelete,
  onMessageSaveMedia,
  onMessageToggleFavorite,
}) => {
  useEffect(() => {
    if (!target) return;
    try {
      navigator.vibrate?.(12);
    } catch {
      // Haptics optional
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const isPicker = target.mode === 'picker';

  return (
    <div
      className="msg-lp-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Message and media options"
      onClick={onClose}
    >
      <div
        className="msg-lp-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Quick Emoji Reactions Bar (chat messages only) */}
        {!isPicker && onMessageReact ? (
          <div className="msg-lp-reacts" role="group" aria-label="Quick reactions">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`React ${emoji}`}
                onClick={() => {
                  onMessageReact(target.messageId, emoji);
                  onClose();
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : null}

        {/* Floating Large Preview */}
        <div className="msg-lp-preview">
          {isPicker ? (
            target.type === 'gif' && target.gif ? (
              <div className="msg-lp-gif-box">
                <GifRenderer gif={target.gif} preview />
              </div>
            ) : target.type === 'gif' ? (
              <img
                src={target.url}
                alt={target.name || 'GIF'}
                className="msg-lp-gif-img"
              />
            ) : (
              <img
                src={target.url}
                alt={target.name || 'Sticker'}
                className="msg-lp-stk-img"
              />
            )
          ) : target.mediaKind === 'sticker' && target.mediaUrl ? (
            <img
              src={target.mediaUrl}
              alt={target.mediaName || 'Sticker'}
              className="msg-lp-stk-img"
            />
          ) : target.mediaKind === 'gif' && target.gif ? (
            <div className="msg-lp-gif-box">
              <GifRenderer gif={target.gif} preview />
            </div>
          ) : target.mediaKind === 'gif' && target.mediaUrl ? (
            <img
              src={target.mediaUrl}
              alt={target.mediaName || 'GIF'}
              className="msg-lp-gif-img"
            />
          ) : target.mediaKind === 'image' && target.mediaUrl ? (
            <img
              src={target.mediaUrl}
              alt={target.mediaName || 'Photo'}
              className="msg-lp-gif-img"
            />
          ) : (
            <div className={`msg-lp-text-bubble${target.isMe ? ' me' : ''}`}>
              {target.text}
            </div>
          )}
        </div>

        {/* Action Menu Underneath Preview */}
        <div className="msg-lp-actions">
          {isPicker ? (
            <>
              <button
                type="button"
                className="msg-lp-act"
                onClick={() => {
                  onPickerSend?.(target);
                  onClose();
                }}
              >
                <span className="msg-lp-ic" aria-hidden="true">📤</span>
                <span>Send</span>
              </button>
              <button
                type="button"
                className="msg-lp-act"
                onClick={() => {
                  onPickerToggleFavorite?.(target);
                  onClose();
                }}
              >
                <span className="msg-lp-ic" aria-hidden="true">⭐</span>
                <span>{target.isFavorite ? 'Remove favorite' : 'Add to favorites'}</span>
              </button>
              {target.canRemove ? (
                <button
                  type="button"
                  className="msg-lp-act danger"
                  onClick={() => {
                    onPickerRemove?.(target);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">🗑</span>
                  <span>Remove from my stickers</span>
                </button>
              ) : null}
              {target.canReport ? (
                <button
                  type="button"
                  className="msg-lp-act"
                  onClick={() => {
                    onPickerReport?.(target);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">🚩</span>
                  <span>Report</span>
                </button>
              ) : null}
            </>
          ) : (
            <>
              {onMessageReply ? (
                <button
                  type="button"
                  className="msg-lp-act"
                  onClick={() => {
                    onMessageReply(target);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">↩️</span>
                  <span>Reply</span>
                </button>
              ) : null}

              {target.canSaveMedia && onMessageSaveMedia ? (
                <button
                  type="button"
                  className="msg-lp-act"
                  onClick={() => {
                    onMessageSaveMedia(target);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">💾</span>
                  <span>Save to my stickers</span>
                </button>
              ) : null}

              {target.canSaveMedia && onMessageToggleFavorite ? (
                <button
                  type="button"
                  className="msg-lp-act"
                  onClick={() => {
                    onMessageToggleFavorite(target);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">⭐</span>
                  <span>{target.isFavorite ? 'Remove favorite' : 'Add to favorites'}</span>
                </button>
              ) : null}

              {!target.mediaKind && target.text && onMessageCopy ? (
                <button
                  type="button"
                  className="msg-lp-act"
                  onClick={() => {
                    onMessageCopy(target);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">📋</span>
                  <span>Copy text</span>
                </button>
              ) : null}

              {target.canDelete && onMessageDelete ? (
                <button
                  type="button"
                  className="msg-lp-act danger"
                  onClick={() => {
                    onMessageDelete(target.messageId);
                    onClose();
                  }}
                >
                  <span className="msg-lp-ic" aria-hidden="true">🗑</span>
                  <span>Delete</span>
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default MediaLongPressSheet;
