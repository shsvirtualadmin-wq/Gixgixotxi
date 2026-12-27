import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PostSubjectTheme } from '@/utils/subjectDetector';

interface FeedActionRowProps {
  subject: PostSubjectTheme;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isLiked: boolean;
  isSaved: boolean;
  copied?: boolean;
  likeLabel: string;
  commentLabel: string;
  shareLabel: string;
  copiedLabel?: string;
  saveLabel: string;
  savedLabel: string;
  formatCount?: (n: number) => string;
  commentHref?: string;
  onCommentLinkClick?: (e: React.MouseEvent) => void;
  onLike: (e: React.MouseEvent) => void;
  onComment?: (e: React.MouseEvent) => void;
  onShare: (e: React.MouseEvent) => void;
  onSave: (e: React.MouseEvent) => void;
}

function isReducedOrSmoothMotion(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  if (
    document.documentElement.classList.contains('smooth-mode') ||
    document.documentElement.getAttribute('data-smooth-mode') === 'true'
  ) {
    return true;
  }
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/** Custom Boardly Like Icon (faceted spark-heart, not Facebook's thumbs-up) */
function BoardlyLikeIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M12 20.6C11.7 20.6 11.4 20.48 11.18 20.28C6.35 15.92 3.25 13.06 3.25 9.18C3.25 6.18 5.56 3.9 8.48 3.9C10.1 3.9 11.4 4.68 12 5.72C12.6 4.68 13.9 3.9 15.52 3.9C18.44 3.9 20.75 6.18 20.75 9.18C20.75 13.06 17.65 15.92 12.82 20.28C12.6 20.48 12.3 20.6 12 20.6Z"
        fill={active ? 'var(--bodi-accent)' : 'none'}
        stroke={active ? 'var(--bodi-accent)' : 'currentColor'}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {active && (
        <path
          d="M8.5 7.4C7.4 7.7 6.7 8.6 6.6 9.8"
          stroke="rgba(255,255,255,0.68)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** Custom Boardly Comment Icon (rounded note bubble with dual strokes) */
function BoardlyCommentIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M5.2 19.6L6.6 15.8C5.1 14.5 4.2 12.7 4.2 10.7C4.2 6.8 7.7 3.8 12 3.8C16.3 3.8 19.8 6.8 19.8 10.7C19.8 14.6 16.3 17.6 12 17.6C10.9 17.6 9.85 17.4 8.9 17.05L5.2 19.6Z"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.8 9.8H15.2M8.8 12.9H13.1"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Custom Boardly Share Icon (crisp forward paper-wing arrow) */
function BoardlyShareIcon({ copied }: { copied: boolean }) {
  if (copied) {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <path
          d="M5 12.5L9.5 17L19 7.5"
          stroke="var(--bodi-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M20.2 4.6L10.3 14.5"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
      <path
        d="M20.2 4.6L13.8 20.1L10.3 14.5L4.7 11L20.2 4.6Z"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Custom Boardly Bookmark Icon (ribbon notch with active red fill) */
function BoardlyBookmarkIcon({ active }: { active: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M6.4 5.2C6.4 4.2 7.2 3.4 8.2 3.4H15.8C16.8 3.4 17.6 4.2 17.6 5.2V20.2L12 16.4L6.4 20.2V5.2Z"
        fill={active ? 'var(--bodi-accent)' : 'none'}
        stroke={active ? 'var(--bodi-accent)' : 'currentColor'}
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Lightweight, self-cleaning subject-themed reaction overlay for Like clicks.
 * Uses pure CSS transforms & opacity + tiny inline SVG, unmounted automatically after ~1.05s.
 */
function SubjectLikeBurst({ subject }: { subject: PostSubjectTheme }) {
  if (subject === 'math') {
    const items = [
      { sym: 'π', x: -26, y: -42, rot: -16, delay: 0 },
      { sym: '∑', x: 24, y: -46, rot: 14, delay: 60 },
      { sym: '√', x: -10, y: -54, rot: -8, delay: 110 },
      { sym: '∞', x: 12, y: -52, rot: 10, delay: 150 },
      { sym: '+', x: -34, y: -26, rot: 18, delay: 40 },
      { sym: '×', x: 34, y: -28, rot: -20, delay: 90 },
    ];
    return (
      <span className="bfx-layer" aria-hidden="true">
        {items.map((it, idx) => (
          <span
            key={idx}
            className="bfx-particle bfx-particle--symbol"
            style={
              {
                '--tx': `${it.x}px`,
                '--ty': `${it.y}px`,
                '--rot': `${it.rot}deg`,
                animationDelay: `${it.delay}ms`,
              } as React.CSSProperties
            }
          >
            {it.sym}
          </span>
        ))}
      </span>
    );
  }

  if (subject === 'physics') {
    return (
      <span className="bfx-layer" aria-hidden="true">
        {/* Orbiting atom + electron rings */}
        <svg className="bfx-physics-atom" viewBox="0 0 44 44" width="44" height="44">
          <ellipse cx="22" cy="22" rx="17" ry="6.5" fill="none" stroke="var(--bodi-accent)" strokeWidth="1.5" opacity="0.88" />
          <ellipse
            cx="22"
            cy="22"
            rx="17"
            ry="6.5"
            fill="none"
            stroke="#FF5A65"
            strokeWidth="1.4"
            opacity="0.78"
            transform="rotate(60 22 22)"
          />
          <ellipse
            cx="22"
            cy="22"
            rx="17"
            ry="6.5"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="1.3"
            opacity="0.75"
            transform="rotate(120 22 22)"
          />
          <circle cx="22" cy="22" r="2.6" fill="var(--bodi-accent)" />
          <circle cx="38" cy="22" r="2" fill="#FF6B75" />
          <circle cx="14" cy="9" r="1.8" fill="#38BDF8" />
        </svg>
        {/* Wave pulse */}
        <svg className="bfx-physics-wave" viewBox="0 0 48 16" width="46" height="16">
          <path
            d="M2 8 Q 8 1, 14 8 T 26 8 T 38 8 T 46 8"
            fill="none"
            stroke="var(--bodi-accent)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (subject === 'chemistry') {
    const bubbles = [
      { x: -16, y: -44, size: 7, delay: 0, color: '#34D399' },
      { x: 14, y: -50, size: 9, delay: 80, color: 'var(--bodi-accent)' },
      { x: -3, y: -56, size: 6, delay: 140, color: '#60A5FA' },
      { x: 24, y: -36, size: 6, delay: 60, color: '#FBBF24' },
      { x: -24, y: -34, size: 5, delay: 120, color: 'var(--bodi-accent)' },
    ];
    return (
      <span className="bfx-layer" aria-hidden="true">
        <svg className="bfx-chem-flask" viewBox="0 0 28 28" width="24" height="24">
          <path
            d="M11 4H17M12 4V10.5L6.5 20.5C5.9 21.6 6.7 23 8 23H20C21.3 23 22.1 21.6 21.5 20.5L16 10.5V4"
            fill="color-mix(in_srgb,var(--bodi-accent)_22%,transparent)"
            stroke="var(--bodi-accent)"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M8.8 18.5H19.2" stroke="#FF6B75" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        {bubbles.map((b, idx) => (
          <span
            key={idx}
            className="bfx-particle bfx-particle--bubble"
            style={
              {
                '--tx': `${b.x}px`,
                '--ty': `${b.y}px`,
                width: `${b.size}px`,
                height: `${b.size}px`,
                borderColor: b.color,
                animationDelay: `${b.delay}ms`,
              } as React.CSSProperties
            }
          />
        ))}
      </span>
    );
  }

  if (subject === 'biology') {
    const sparkles = [
      { x: -24, y: -38, rot: -20, delay: 40 },
      { x: 24, y: -42, rot: 22, delay: 90 },
      { x: 0, y: -54, rot: 0, delay: 130 },
    ];
    return (
      <span className="bfx-layer" aria-hidden="true">
        {/* Twisting DNA double helix */}
        <svg className="bfx-bio-dna" viewBox="0 0 28 42" width="26" height="38">
          <path
            d="M7 3 C 21 10, 21 17, 7 24 C 21 31, 21 36, 7 40"
            fill="none"
            stroke="#10B981"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M21 3 C 7 10, 7 17, 21 24 C 7 31, 7 36, 21 40"
            fill="none"
            stroke="var(--bodi-accent)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line x1="9" y1="8" x2="19" y2="8" stroke="#34D399" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="9" y1="16" x2="19" y2="16" stroke="#FF6B75" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="9" y1="24" x2="19" y2="24" stroke="#34D399" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="9" y1="33" x2="19" y2="33" stroke="#FF6B75" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        {sparkles.map((s, idx) => (
          <span
            key={idx}
            className="bfx-particle bfx-particle--leaf"
            style={
              {
                '--tx': `${s.x}px`,
                '--ty': `${s.y}px`,
                '--rot': `${s.rot}deg`,
                animationDelay: `${s.delay}ms`,
              } as React.CSSProperties
            }
          />
        ))}
      </span>
    );
  }

  if (subject === 'computer') {
    const tokens = [
      { sym: '{ }', x: -26, y: -42, rot: -10, delay: 0 },
      { sym: '< >', x: 24, y: -44, rot: 12, delay: 65 },
      { sym: '01', x: -8, y: -54, rot: -6, delay: 110 },
      { sym: '10', x: 14, y: -50, rot: 8, delay: 155 },
      { sym: '/>', x: -32, y: -24, rot: -14, delay: 45 },
    ];
    return (
      <span className="bfx-layer" aria-hidden="true">
        {tokens.map((tk, idx) => (
          <span
            key={idx}
            className="bfx-particle bfx-particle--code"
            style={
              {
                '--tx': `${tk.x}px`,
                '--ty': `${tk.y}px`,
                '--rot': `${tk.rot}deg`,
                animationDelay: `${tk.delay}ms`,
              } as React.CSSProperties
            }
          >
            {tk.sym}
          </span>
        ))}
      </span>
    );
  }

  if (subject === 'urdu' || subject === 'islamiyat' || subject === 'pak_studies') {
    const symbols =
      subject === 'islamiyat'
        ? ['☪', '✦', '✧', '✦', '★']
        : subject === 'pak_studies'
        ? ['☪', '★', '✦', '✧', '★']
        : ['✒', '✦', '☪', '✧', '★'];
    const coords = [
      { x: -22, y: -44, rot: -12, delay: 0 },
      { x: 22, y: -46, rot: 14, delay: 60 },
      { x: 0, y: -54, rot: 0, delay: 100 },
      { x: -30, y: -26, rot: -18, delay: 130 },
      { x: 30, y: -28, rot: 16, delay: 160 },
    ];
    return (
      <span className="bfx-layer" aria-hidden="true">
        {symbols.map((sym, idx) => (
          <span
            key={idx}
            className="bfx-particle bfx-particle--symbol"
            style={
              {
                '--tx': `${coords[idx].x}px`,
                '--ty': `${coords[idx].y}px`,
                '--rot': `${coords[idx].rot}deg`,
                animationDelay: `${coords[idx].delay}ms`,
              } as React.CSSProperties
            }
          >
            {sym}
          </span>
        ))}
      </span>
    );
  }

  if (subject === 'english') {
    const items = [
      { sym: '✎', x: -24, y: -42, rot: -15, delay: 0 },
      { sym: '✦', x: 22, y: -46, rot: 15, delay: 70 },
      { sym: '“”', x: 0, y: -54, rot: 0, delay: 110 },
      { sym: '✧', x: -30, y: -26, rot: -12, delay: 145 },
      { sym: '★', x: 30, y: -28, rot: 18, delay: 170 },
    ];
    return (
      <span className="bfx-layer" aria-hidden="true">
        {items.map((it, idx) => (
          <span
            key={idx}
            className="bfx-particle bfx-particle--symbol"
            style={
              {
                '--tx': `${it.x}px`,
                '--ty': `${it.y}px`,
                '--rot': `${it.rot}deg`,
                animationDelay: `${it.delay}ms`,
              } as React.CSSProperties
            }
          >
            {it.sym}
          </span>
        ))}
      </span>
    );
  }

  // Fallback ('unknown'): clean Boardly red heart burst
  const hearts = [
    { x: -22, y: -42, rot: -16, delay: 0 },
    { x: 20, y: -46, rot: 16, delay: 55 },
    { x: 0, y: -54, rot: 0, delay: 95 },
    { x: -30, y: -24, rot: -22, delay: 125 },
    { x: 30, y: -26, rot: 22, delay: 150 },
  ];
  return (
    <span className="bfx-layer" aria-hidden="true">
      {hearts.map((h, idx) => (
        <span
          key={idx}
          className="bfx-particle bfx-particle--heart"
          style={
            {
              '--tx': `${h.x}px`,
              '--ty': `${h.y}px`,
              '--rot': `${h.rot}deg`,
              animationDelay: `${h.delay}ms`,
            } as React.CSSProperties
          }
        >
          ♥
        </span>
      ))}
    </span>
  );
}

export const FeedActionRow: React.FC<FeedActionRowProps> = React.memo(
  ({
    subject,
    likesCount,
    commentsCount,
    sharesCount,
    isLiked,
    isSaved,
    copied = false,
    likeLabel,
    commentLabel,
    shareLabel,
    copiedLabel,
    saveLabel,
    savedLabel,
    formatCount = (n: number) => String(n),
    commentHref,
    onCommentLinkClick,
    onLike,
    onComment,
    onShare,
    onSave,
  }) => {
    const [likeBurstKey, setLikeBurstKey] = useState(0);
    const [likePop, setLikePop] = useState(false);
    const [commentFx, setCommentFx] = useState(false);
    const [shareFx, setShareFx] = useState(false);
    const [saveFx, setSaveFx] = useState(false);

    const timersRef = useRef<number[]>([]);

    useEffect(() => {
      return () => {
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];
      };
    }, []);

    const scheduleTimer = useCallback((fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms);
      timersRef.current.push(id);
    }, []);

    const handleLikeClick = (e: React.MouseEvent) => {
      const willBeLiked = !isLiked;
      onLike(e);
      if (willBeLiked) {
        setLikePop(true);
        scheduleTimer(() => setLikePop(false), 360);
        if (!isReducedOrSmoothMotion()) {
          setLikeBurstKey((k) => k + 1);
          scheduleTimer(() => setLikeBurstKey(0), 1080);
        }
      }
    };

    const handleCommentClick = (e: React.MouseEvent) => {
      setCommentFx(true);
      scheduleTimer(() => setCommentFx(false), 420);
      if (onComment) {
        onComment(e);
      } else if (onCommentLinkClick) {
        onCommentLinkClick(e);
      }
    };

    const handleShareClick = (e: React.MouseEvent) => {
      setShareFx(true);
      scheduleTimer(() => setShareFx(false), 480);
      onShare(e);
    };

    const handleSaveClick = (e: React.MouseEvent) => {
      setSaveFx(true);
      scheduleTimer(() => setSaveFx(false), 440);
      onSave(e);
    };

    const commentButtonClasses =
      'relative flex-1 min-w-0 flex items-center justify-center gap-1.5 px-1.5 sm:px-2.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-[13px] font-semibold text-secondary hover:text-primary hover:bg-surface-muted transition-colors cursor-pointer select-none overflow-visible';

    return (
      <div
        className="flex items-center justify-between gap-1 pt-1.5 mt-1 border-t border-border w-full max-w-full min-w-0 overflow-visible"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Like with subject-themed particle burst + inline count */}
        <button
          type="button"
          onClick={handleLikeClick}
          aria-pressed={isLiked}
          aria-label={`${likeLabel}${likesCount > 0 ? ` (${likesCount})` : ''}`}
          title={likeLabel}
          className={`relative flex-1 min-w-0 flex items-center justify-center gap-1.5 px-1.5 sm:px-2.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer select-none overflow-visible ${
            isLiked
              ? 'text-accent-text bg-accent/10'
              : 'text-secondary hover:text-primary hover:bg-surface-muted'
          }`}
        >
          <span className={`inline-flex items-center justify-center ${likePop ? 'bfx-pop' : ''}`}>
            <BoardlyLikeIcon active={isLiked} />
          </span>
          <span className="truncate">{likeLabel}</span>
          {likesCount > 0 && (
            <span className="ltr-nums tabular-nums text-[11px] sm:text-xs font-bold opacity-90 shrink-0">
              {formatCount(likesCount)}
            </span>
          )}
          {likeBurstKey > 0 && <SubjectLikeBurst key={likeBurstKey} subject={subject} />}
        </button>

        {/* Comment with themed speech-pulse micro-animation + inline count */}
        {commentHref && !onComment ? (
          <Link
            to={commentHref}
            onClick={handleCommentClick}
            className={commentButtonClasses}
            title={commentLabel}
            aria-label={`${commentLabel}${commentsCount > 0 ? ` (${commentsCount})` : ''}`}
          >
            <span className={`inline-flex items-center justify-center ${commentFx ? 'bfx-comment-pop' : ''}`}>
              <BoardlyCommentIcon />
            </span>
            <span className="truncate">{commentLabel}</span>
            {commentsCount > 0 && (
              <span className="ltr-nums tabular-nums text-[11px] sm:text-xs font-bold opacity-85 shrink-0">
                {formatCount(commentsCount)}
              </span>
            )}
          </Link>
        ) : (
          <button
            type="button"
            onClick={handleCommentClick}
            className={commentButtonClasses}
            title={commentLabel}
            aria-label={`${commentLabel}${commentsCount > 0 ? ` (${commentsCount})` : ''}`}
          >
            <span className={`inline-flex items-center justify-center ${commentFx ? 'bfx-comment-pop' : ''}`}>
              <BoardlyCommentIcon />
            </span>
            <span className="truncate">{commentLabel}</span>
            {commentsCount > 0 && (
              <span className="ltr-nums tabular-nums text-[11px] sm:text-xs font-bold opacity-85 shrink-0">
                {formatCount(commentsCount)}
              </span>
            )}
          </button>
        )}

        {/* Share with glide-launch micro-animation + inline count */}
        <button
          type="button"
          onClick={handleShareClick}
          className={`relative flex-1 min-w-0 flex items-center justify-center gap-1.5 px-1.5 sm:px-2.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer select-none overflow-visible ${
            copied
              ? 'text-accent-text bg-accent/10'
              : 'text-secondary hover:text-primary hover:bg-surface-muted'
          }`}
          title={shareLabel}
          aria-label={`${shareLabel}${sharesCount > 0 ? ` (${sharesCount})` : ''}`}
        >
          <span className={`inline-flex items-center justify-center ${shareFx ? 'bfx-share-glide' : ''}`}>
            <BoardlyShareIcon copied={copied} />
          </span>
          <span className="truncate">{copied ? copiedLabel || shareLabel : shareLabel}</span>
          {sharesCount > 0 && (
            <span className="ltr-nums tabular-nums text-[11px] sm:text-xs font-bold opacity-85 shrink-0">
              {formatCount(sharesCount)}
            </span>
          )}
        </button>

        {/* Bookmark with satisfying fill & bounce */}
        <button
          type="button"
          onClick={handleSaveClick}
          aria-pressed={isSaved}
          aria-label={isSaved ? savedLabel : saveLabel}
          title={isSaved ? savedLabel : saveLabel}
          className={`relative shrink-0 inline-flex items-center justify-center min-w-[40px] h-9 sm:h-10 px-2.5 rounded-xl transition-colors cursor-pointer select-none overflow-visible ${
            isSaved
              ? 'text-accent-text bg-accent/10'
              : 'text-muted hover:text-primary hover:bg-surface-muted'
          }`}
        >
          <span className={`inline-flex items-center justify-center ${saveFx ? 'bfx-bookmark-bounce' : ''}`}>
            <BoardlyBookmarkIcon active={isSaved} />
          </span>
        </button>
      </div>
    );
  }
);
