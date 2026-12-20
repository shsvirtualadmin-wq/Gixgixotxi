import { isLiveStory, storyExpiresAt } from '@/lib/storyLifetime';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CommonsPost } from '@/types/commons';
import {
  burstParticles,
  nameHue,
  resolveSubjectTheme,
} from './commonsTheme';
import { CommonsIcon } from './CommonsIcons';
import { CommonsMathText } from './CommonsMathText';
import { UserAvatar } from '@/components/ui/UserAvatar';

export interface CommonsStoryItem {
  id: string;
  authorUid?: string | null;
  authorName: string;
  authorAvatar?: string | null;
  authorAvatarUrl?: string | null;
  authorEquippedAvatar?: string | null;
  authorFrame?: string | null;
  isAnonymous?: boolean;
  subject: string;
  headline: string;
  body: string;
  postId?: string;
  expiresAt: number;
}

const SEEN_STORIES_KEY = 'boardly_commons_seen_stories_v1';

function loadSeenStoryIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_STORIES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function persistSeenStoryIds(set: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEEN_STORIES_KEY, JSON.stringify(Array.from(set).slice(-100)));
  } catch {
    // ignore storage quota
  }
}

export function deriveStoriesFromPosts(posts: CommonsPost[]): CommonsStoryItem[] {
  const now = Date.now();
  return posts.filter(p => isLiveStory(p, now)).map((p) => {
    const headline =
      (p.title || '').replace(/\$/g, '').trim().slice(0, 34) ||
      `${p.subject || 'Study'} tip`;
    return {
      id: p.id,
      postId: p.id,
      expiresAt: storyExpiresAt(p),
      authorUid: p.isAnonymous ? null : p.authorUid ?? null,
      authorName: p.isAnonymous ? p.anonymousAlias || 'Anonymous' : p.authorName || 'Student',
      authorAvatar: p.isAnonymous ? null : p.authorAvatar ?? null,
      authorAvatarUrl: p.isAnonymous
        ? null
        : p.authorAvatarUrl ?? p.avatar_url ?? p.authorPhotoURL ?? null,
      authorEquippedAvatar: p.isAnonymous ? null : p.authorEquippedAvatar ?? null,
      authorFrame: p.isAnonymous ? null : p.authorFrame ?? null,
      isAnonymous: Boolean(p.isAnonymous),
      subject: p.subject || 'General',
      headline,
      body: p.description || p.title || '',
    };
  });
}

interface CommonsStoriesRowProps {
  pending?: boolean;
  retry?: () => void;
  stories: CommonsStoryItem[];
  onCreateStory: () => void;
  onOpenStoryIndex: (index: number) => void;
  seenIds: Set<string>;
}

export const CommonsStoriesRow: React.FC<CommonsStoriesRowProps> = ({
  stories,
  pending, retry,
  onCreateStory,
  onOpenStoryIndex,
  seenIds,
}) => {
  return (
    <div className="cm-sts" aria-label="Study stories">
      <button
        type="button"
        className="cm-st1 mk"
        onClick={onCreateStory}
        aria-label="Create story"
      >
        <span className="cm-plus" aria-hidden="true">
          +
        </span>
        <b>Create story</b>
      </button>

      {stories.length === 0 && pending ? (
        <div className="cm-st-empty" role="status">Loading stories…</div>
      ) : stories.length === 0 && retry ? (
        <button type="button" className="cm-st-empty" onClick={retry}>Retry loading stories</button>
      ) : stories.length === 0 ? (
        <div className="cm-st-empty">
          <b>No study stories yet</b>
          <small>
            Tap + to share a 1-line formula, exam trick, or quick note with classmates.
          </small>
        </div>
      ) : (
        stories.map((story, idx) => {
          const theme = resolveSubjectTheme(story.subject);
          const isSeen = seenIds.has(story.id);
          return (
            <button
              key={story.id}
              type="button"
              className={`cm-st1 cm-t cm-i-${theme.idleAnim} ${isSeen ? 'seen' : ''}`}
              style={{ '--cm-ac': theme.color } as React.CSSProperties}
              onClick={() => onOpenStoryIndex(idx)}
            >
              <span className="cm-pfp-wrap">
                <span className="cm-pfp sm cm-pfp-host">
                  <UserAvatar
                    user={{
                      uid: story.authorUid,
                      displayName: story.authorName,
                      equippedAvatar: story.authorEquippedAvatar,
                      avatar: story.authorAvatar,
                      avatarUrl: story.authorAvatarUrl,
                      frame: story.authorFrame,
                      isAnonymous: story.isAnonymous,
                    }}
                    size={36}
                  />
                </span>
              </span>
              <span className="cm-gl" aria-hidden="true">
                <span>{theme.glyph}</span>
              </span>
              <b>{story.headline}</b>
              <small>{story.authorName}</small>
            </button>
          );
        })
      )}
    </div>
  );
};

interface CommonsStoryViewerProps {
  stories: CommonsStoryItem[];
  activeIndex: number | null;
  onChangeIndex: (next: number | null) => void;
  onMarkSeen: (storyId: string) => void;
  onOpenPost?: (postId: string) => void;
}

export const CommonsStoryViewer: React.FC<CommonsStoryViewerProps> = ({
  stories,
  activeIndex,
  onChangeIndex,
  onMarkSeen,
  onOpenPost,
}) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const story =
    activeIndex !== null && activeIndex >= 0 && activeIndex < stories.length
      ? stories[activeIndex]
      : null;

  useEffect(() => {
    if (!story || activeIndex === null) return;
    onMarkSeen(story.id);
    const theme = resolveSubjectTheme(story.subject);

    const burstTimer = window.setTimeout(() => {
      if (contentRef.current) {
        burstParticles(contentRef.current, theme, null, 12);
      }
    }, 240);

    const advanceTimer = window.setTimeout(() => {
      if (activeIndex + 1 < stories.length) {
        onChangeIndex(activeIndex + 1);
      } else {
        onChangeIndex(null);
      }
    }, 5200);

    return () => {
      window.clearTimeout(burstTimer);
      window.clearTimeout(advanceTimer);
    };
  }, [story, activeIndex, stories.length, onChangeIndex, onMarkSeen]);

  if (!story || activeIndex === null || typeof document === 'undefined') {
    return null;
  }

  const theme = resolveSubjectTheme(story.subject);
  const initial = (story.authorName || 'S')[0].toUpperCase();

  return createPortal(
    <div
      className="cm-portal cm-sv cm-t"
      role="dialog"
      aria-modal="true"
      aria-label="Study story"
      data-g={theme.glyph}
      style={{ '--cm-ac': theme.color } as React.CSSProperties}
    >
      <div className="cm-svb">
        {stories.map((s, k) => (
          <i
            key={`${s.id}-${activeIndex}`}
            className={k < activeIndex ? 'd' : k === activeIndex ? 'a' : ''}
          />
        ))}
      </div>

      <div className="cm-svh">
        <div className="cm-pfp cm-pfp-host">
          <UserAvatar
            user={{
              uid: story.authorUid,
              displayName: story.authorName,
              equippedAvatar: story.authorEquippedAvatar,
              avatar: story.authorAvatar,
              avatarUrl: story.authorAvatarUrl,
              frame: story.authorFrame,
              isAnonymous: story.isAnonymous,
            }}
            size={42}
          />
        </div>
        <div className="cm-pm">
          <b>{story.authorName}</b>
          <small>{story.subject} · Expires {new Date(story.expiresAt).toLocaleString(undefined, {weekday:'short', hour:'numeric', minute:'2-digit'})}</small>
        </div>
        {story.postId && onOpenPost && (
          <button
            type="button"
            className="cm-ch"
            style={{
              background: 'rgba(255,255,255,0.2)',
              color: '#fff',
              borderColor: 'rgba(255,255,255,0.35)',
              height: '34px',
              fontSize: '12.5px',
            }}
            onClick={() => {
              const pid = story.postId;
              onChangeIndex(null);
              if (pid) onOpenPost(pid);
            }}
          >
            Open post
          </button>
        )}
        <button
          type="button"
          className="cm-rb"
          aria-label="Close story"
          onClick={() => onChangeIndex(null)}
        >
          <span className="boardly-close-word" aria-hidden="true">Close</span>
        </button>
      </div>

      <div
        ref={contentRef}
        className="cm-svc"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const goPrev = e.clientX < rect.left + rect.width / 3;
          if (goPrev) {
            onChangeIndex(Math.max(0, activeIndex - 1));
          } else if (activeIndex + 1 < stories.length) {
            onChangeIndex(activeIndex + 1);
          } else {
            onChangeIndex(null);
          }
        }}
      >
        <h2 className="cm-d">{story.headline}</h2>
        <div>
          <CommonsMathText text={story.body} />
        </div>
      </div>

      <div className="cm-svr">
        {theme.reactions.map((rx) => (
          <button
            key={rx.key}
            type="button"
            aria-label={rx.label}
            onClick={(e) => {
              burstParticles(
                e.currentTarget,
                theme,
                [rx.emoji, rx.emoji, ...theme.symbols],
                12
              );
            }}
          >
            {rx.emoji}
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
};

export function useSeenStories(): {
  seenIds: Set<string>;
  markSeen: (id: string) => void;
} {
  const [seenIds, setSeenIds] = useState<Set<string>>(() => loadSeenStoryIds());

  const markSeen = React.useCallback((id: string) => {
    setSeenIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persistSeenStoryIds(next);
      return next;
    });
  }, []);

  return { seenIds, markSeen };
}
