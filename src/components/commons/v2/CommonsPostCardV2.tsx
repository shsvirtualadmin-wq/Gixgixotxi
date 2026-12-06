import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CommonsFileAttachment, CommonsPost } from '@/types/commons';
import { COMMONS_POST_TYPES } from '@/types/commons';
import {
  checkUserSaved,
  checkUserVoted,
  getPostLikeSnapshot,
  subscribePostLike,
  togglePostVote,
  toggleSavePost,
} from '@/services/commonsService';
import {
  downloadCommonsAttachment,
  resolveCommonsAttachmentUrl,
} from '@/services/commonsUploadService';
import { formatRelativeTimePkt, useSharedNow } from '@/utils/dateFormat';
import { buildEntitySlug } from '@/utils/privacy';
import {
  burstParticles,
  formatFileSize,
  getSavedPostReactionIndex,
  nameHue,
  resolveSubjectTheme,
  setSavedPostReactionIndex,
  triggerCardFlash,
} from './commonsTheme';
import { CommonsIcon } from './CommonsIcons';
import { CommonsMathText, extractDisplayFormula } from './CommonsMathText';
import { CommonsMarkdown } from './CommonsMarkdown';
import { UserBadges } from '@/components/ui/UserBadges';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { subscribePublicProfile } from '@/services/publicProfileService';

function isImageAttachment(file: CommonsFileAttachment): boolean {
  return (
    Boolean(file.type?.startsWith('image/')) ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name || '') ||
    /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(file.url || '')
  );
}

interface CommonsPostCardV2Props {
  post: CommonsPost;
  index: number;
  currentUserId?: string | null;
  isAdmin?: boolean;
  isNew?: boolean;
  disableEntrance?: boolean;
  highlightTerms?: string[];
  onOpenPost: (post: CommonsPost, jumpToComments?: boolean) => void;
  onOpenImage: (url: string, alt?: string) => void;
  onTagClick: (tag: string) => void;
  onAuthorClick?: (uid: string) => void;
  onReportPost?: (post: CommonsPost) => void;
  onDeletePost?: (post: CommonsPost) => void;
  onRequireAuth: (reason: string, action?: () => void) => void;
  onToast: (msg: string) => void;
  onUnsaveFromSavedTab?: (postId: string) => void;
}

export const CommonsPostCardV2: React.FC<CommonsPostCardV2Props> = ({
  post,
  index,
  currentUserId,
  isAdmin = false,
  isNew = false,
  disableEntrance = false,
  highlightTerms,
  onOpenPost,
  onOpenImage,
  onTagClick,
  onAuthorClick,
  onReportPost,
  onDeletePost,
  onRequireAuth,
  onToast,
  onUnsaveFromSavedTab,
}) => {
  const nowMs = useSharedNow();
  const theme = useMemo(() => resolveSubjectTheme(post.subject), [post.subject]);
  const cardRef = useRef<HTMLElement | null>(null);

  const initialSnap = getPostLikeSnapshot(post.id, post.upvotes || 0, currentUserId);
  const [likesCount, setLikesCount] = useState<number>(initialSnap.count);
  const [hasVoted, setHasVoted] = useState<boolean>(
    initialSnap.hasKnownVote ? initialSnap.voted : Boolean((post as Record<string, unknown>).votedByMe)
  );
  const [reactionIdx, setReactionIdx] = useState<number>(() =>
    getSavedPostReactionIndex(post.id)
  );
  const [isSaved, setIsSaved] = useState<boolean>(
    Boolean((post as Record<string, unknown>).savedByMe)
  );
  const [sharesCount, setSharesCount] = useState<number>(post.sharesCount || 0);
  const [resolvedImages, setResolvedImages] = useState<Array<{ url: string; name: string }>>([]);
  const [menuOpen, setMenuOpen] = useState(false);

  const attachments = useMemo(
    () => (post.files || []).filter((f) => Boolean(f && (f.url?.trim() || f.r2Key?.trim()))),
    [post.files]
  );
  const imageFiles = useMemo(() => attachments.filter(isImageAttachment), [attachments]);
  const docFiles = useMemo(() => attachments.filter((f) => !isImageAttachment(f)), [attachments]);

  useEffect(() => {
    let active = true;
    if (imageFiles.length === 0) {
      setResolvedImages([]);
      return;
    }
    void Promise.all(
      imageFiles.slice(0, 4).map(async (f) => ({
        url: await resolveCommonsAttachmentUrl(f.url, f.r2Key),
        name: f.name || post.title || 'Attachment',
      }))
    ).then((list) => {
      if (active) setResolvedImages(list.filter((item) => Boolean(item.url)));
    });
    return () => {
      active = false;
    };
  }, [imageFiles, post.title]);

  useEffect(() => {
    const snap = getPostLikeSnapshot(post.id, post.upvotes || 0, currentUserId);
    setLikesCount(snap.count);
    if (snap.hasKnownVote) {
      setHasVoted(snap.voted);
    }
    return subscribePostLike(post.id, ({ count, userId, voted }) => {
      setLikesCount(count);
      if (currentUserId && userId === currentUserId && typeof voted === 'boolean') {
        setHasVoted(voted);
        if (!voted) setReactionIdx(-1);
        else setReactionIdx(getSavedPostReactionIndex(post.id));
      }
    });
  }, [post.id, post.upvotes, currentUserId]);

  useEffect(() => {
    if (!currentUserId || !post.id) return;
    let active = true;
    void Promise.all([
      checkUserVoted(post.id, currentUserId),
      checkUserSaved(post.id, currentUserId),
    ]).then(([voted, saved]) => {
      if (!active) return;
      setHasVoted(voted);
      if (voted) {
        const stored = getSavedPostReactionIndex(post.id);
        setReactionIdx(stored >= 0 ? stored : 0);
      }
      setIsSaved(saved);
    });
    return () => {
      active = false;
    };
  }, [post.id, currentUserId]);

  const useSubjectPfp = useMemo(
    () => (post.tags || []).some((t) => t.toLowerCase() === 'subject-pfp'),
    [post.tags]
  );

  const visibleTags = useMemo(
    () =>
      (post.tags || [])
        .filter((t) => {
          const low = t.toLowerCase();
          return low !== 'commons-story' && low !== 'subject-pfp';
        })
        .slice(0, 3),
    [post.tags]
  );

  const { bodyWithoutBox, formulaBox } = useMemo(
    () => extractDisplayFormula(post.description || ''),
    [post.description]
  );

  const { isAdmin: viewerIsAdmin, isSuperAdmin: viewerIsSuperAdmin, isExaminer: viewerIsExaminer } = useAuth();
  const { plan: viewerPlan } = useEffectivePlan();
  const [liveBadgeOverride, setLiveBadgeOverride] = useState<{
    plusBadge?: number | null;
    proBadge?: string | null;
    role?: string | null;
    plan?: string | null;
  } | null>(null);

  useEffect(() => {
    setLiveBadgeOverride(null);
    if (post.isAnonymous || !post.authorUid) return;
    return subscribePublicProfile(post.authorUid, (updated) => {
      setLiveBadgeOverride({
        plusBadge: updated.plusBadge ?? null,
        proBadge: updated.proBadge ?? null,
        role: updated.role ?? null,
        plan: (updated as Record<string, unknown>).plan as string | null | undefined ?? null,
      });
    });
  }, [post.isAnonymous, post.authorUid]);

  const isOwnAuthor = Boolean(!post.isAnonymous && currentUserId && post.authorUid === currentUserId);
  const resolvedPlusBadgeId = post.isAnonymous
    ? null
    : liveBadgeOverride !== null
    ? liveBadgeOverride.plusBadge ?? null
    : post.authorPlusBadge ?? post.plusBadge ?? null;
  const resolvedProBadgeDesign = post.isAnonymous
    ? null
    : liveBadgeOverride !== null
    ? liveBadgeOverride.proBadge ?? null
    : post.authorProBadge ?? post.proBadge ?? null;
  const resolvedRole = post.isAnonymous
    ? null
    : liveBadgeOverride?.role ?? post.authorRole ?? null;

  const authorName = post.isAnonymous
    ? post.anonymousAlias || 'Anonymous Student'
    : post.authorName || 'Student';
  const isBot =
    !post.isAnonymous &&
    (post.authorRole === 'bot' ||
      String(post.authorCustomRole || '').toLowerCase() === 'bot');

  const typeLabel =
    post.type === 'doubt'
      ? 'Doubt'
      : post.type === 'past_paper'
      ? 'Past Paper'
      : post.type === 'formula_sheet'
      ? 'Formulas'
      : post.type === 'study_tip'
      ? 'Study Tip'
      : theme.name === 'News'
      ? 'News'
      : COMMONS_POST_TYPES[post.type]?.badgeLabel || 'Notes';

  const timeLabel = formatRelativeTimePkt(post, nowMs);
  const classOrTarget =
    post.classLevel || (post.target && post.target !== 'General' ? post.target : '');
  const metaLine = [timeLabel, post.subject || theme.name, classOrTarget]
    .filter(Boolean)
    .join(' · ');

  const canDelete = Boolean(
    currentUserId && (isAdmin || (!post.isAnonymous && post.authorUid === currentUserId))
  );

  const activeReaction = hasVoted && reactionIdx >= 0 ? theme.reactions[reactionIdx] : null;

  const handleLike = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    if (!currentUserId) {
      onRequireAuth('react to posts');
      return;
    }
    const prevVoted = hasVoted;
    const prevCount = likesCount;
    const nextVoted = !prevVoted;
    setHasVoted(nextVoted);
    setLikesCount(nextVoted ? prevCount + 1 : Math.max(0, prevCount - 1));
    setReactionIdx(nextVoted ? 0 : -1);
    setSavedPostReactionIndex(post.id, nextVoted ? 0 : -1);

    if (nextVoted) {
      burstParticles(btn, theme, null, 10);
      if (theme.flash) triggerCardFlash(cardRef.current);
    }

    try {
      const res = await togglePostVote(post.id, currentUserId);
      setHasVoted(res.voted);
      setLikesCount(res.newCount);
      if (!res.voted) {
        setReactionIdx(-1);
        setSavedPostReactionIndex(post.id, -1);
      }
    } catch {
      setHasVoted(prevVoted);
      setLikesCount(prevCount);
      setReactionIdx(prevVoted ? getSavedPostReactionIndex(post.id) : -1);
      onToast('Could not update reaction');
    }
  };

  const handleBookmark = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    if (!currentUserId) {
      onRequireAuth('save posts');
      return;
    }
    const prevSaved = isSaved;
    const nextSaved = !prevSaved;
    setIsSaved(nextSaved);
    onToast(nextSaved ? 'Saved to your bookmarks' : 'Removed from bookmarks');
    if (nextSaved) {
      burstParticles(btn, theme, ['🔖', '★'], 5);
    }

    try {
      const res = await toggleSavePost(post.id, currentUserId);
      setIsSaved(res.saved);
      if (!res.saved) {
        onUnsaveFromSavedTab?.(post.id);
      }
    } catch {
      setIsSaved(prevSaved);
      onToast('Could not update bookmark');
    }
  };

  const handleShare = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    const slug = buildEntitySlug(post.id, post.title);
    const shareUrl = `${window.location.origin}/commons/post/${slug}`;
    let shared = true;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title || 'Boardly Commons', url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        onToast('Link copied');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') shared = false;
    }
    if (shared) {
      setSharesCount((c) => c + 1);
      burstParticles(btn, theme, [theme.shareGlyph, theme.shareGlyph, '↗'], 8);
    }
  };

  const handleDownload = async (
    e: React.MouseEvent<HTMLButtonElement>,
    file: CommonsFileAttachment
  ) => {
    e.stopPropagation();
    if (!currentUserId) {
      onRequireAuth('download study attachments');
      return;
    }
    try {
      onToast(`Downloading ${file.name}...`);
      await downloadCommonsAttachment(file);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Download failed');
    }
  };

  return (
    <article
      ref={cardRef}
      className={`cm-c cm-post cm-t ${isNew ? 'nw' : ''} ${disableEntrance ? 'st' : ''}`}
      style={
        {
          '--cm-ac': theme.color,
          '--cm-i': Math.min(index, 8),
        } as React.CSSProperties
      }
      onClick={() => onOpenPost(post, false)}
    >
      {/* Header */}
      <div className="cm-ph">
        {post.isAnonymous ? (
          <div className="cm-av an" aria-hidden="true">
            <CommonsIcon name="anon" size={18} />
          </div>
        ) : useSubjectPfp ? (
          <div className={`cm-sb cm-i-${theme.idleAnim}`} aria-hidden="true">
            <span>{theme.glyph}</span>
          </div>
        ) : (
          <button
            type="button"
            className="cm-pfp cm-pfp-host"
            data-g={theme.glyph.length < 3 ? theme.glyph : '‹›'}
            aria-label={`View ${authorName}'s profile`}
            onClick={(e) => {
              e.stopPropagation();
              if (post.authorUid && onAuthorClick) {
                onAuthorClick(post.authorUid);
              }
            }}
          >
            <UserAvatar
              user={{
                uid: post.authorUid,
                displayName: authorName,
                equippedAvatar: post.authorEquippedAvatar,
                avatar: post.authorAvatar,
                avatarUrl: post.authorAvatarUrl ?? post.avatar_url ?? post.authorPhotoURL,
                frame: post.authorFrame,
                isAnonymous: post.isAnonymous,
              }}
              size={42}
            />
          </button>
        )}

        <div className="cm-pm">
          <b className="inline-flex items-center gap-1.5 flex-wrap">
            <span
              onClick={(e) => {
                if (!post.isAnonymous && post.authorUid && onAuthorClick) {
                  e.stopPropagation();
                  onAuthorClick(post.authorUid);
                }
              }}
            >
              {authorName}
            </span>
            {!post.isAnonymous && !isBot && (
              <UserBadges
                planTier={isOwnAuthor ? viewerPlan : liveBadgeOverride?.plan ?? null}
                plusBadgeId={resolvedPlusBadgeId}
                proBadgeDesign={resolvedProBadgeDesign}
                role={resolvedRole}
                isAdmin={isOwnAuthor ? Boolean(viewerIsAdmin || viewerIsSuperAdmin) : undefined}
                isExaminer={isOwnAuthor ? viewerIsExaminer : undefined}
                size={18}
              />
            )}
            {isBot && <span className="cm-bot">Bot</span>}
            {post.isPinned && <span className="cm-bot">Pinned</span>}
          </b>
          <small>{metaLine}</small>
        </div>

        <span className={`cm-tag ${theme.name === 'News' ? 'live' : ''}`}>
          {typeLabel}
        </span>

        {(onReportPost || (canDelete && onDeletePost)) && (
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="cm-rb"
              style={{ width: 32, height: 32 }}
              aria-label="Post options"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((v) => !v);
              }}
            >
              <CommonsIcon name="dots" size={18} />
            </button>
            {menuOpen && (
              <div
                className="cm-mn on"
                style={{ top: 36, right: 0, minWidth: 168 }}
                onClick={(e) => e.stopPropagation()}
              >
                {onReportPost && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onReportPost(post);
                    }}
                  >
                    <CommonsIcon name="flag" size={17} />
                    <span>Report post</span>
                  </button>
                )}
                {canDelete && onDeletePost && (
                  <button
                    type="button"
                    style={{ color: 'var(--cm-rt)' }}
                    onClick={() => {
                      setMenuOpen(false);
                      onDeletePost(post);
                    }}
                  >
                    <CommonsIcon name="trash" size={17} />
                    <span>Delete post</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Title & Body */}
      {post.title && (
        <h3 className="cm-pt">
          <CommonsMathText text={post.title} highlightTerms={highlightTerms} />
        </h3>
      )}

      {bodyWithoutBox && (
        <div className="cm-body clamp">
          <CommonsMarkdown text={bodyWithoutBox} highlightTerms={highlightTerms} />
        </div>
      )}

      {/* Formula Highlight Box */}
      {formulaBox && (
        <div className={`cm-bx ${theme.boxClass}`}>
          <CommonsMathText text={formulaBox} />
        </div>
      )}

      {/* Images */}
      {resolvedImages.length > 0 && (
        <div className={`cm-ims n${Math.min(resolvedImages.length, 4)}`}>
          {resolvedImages.map((img, i) => (
            <button
              key={`${img.url}-${i}`}
              type="button"
              className="cm-pimg-btn"
              onClick={(e) => {
                e.stopPropagation();
                onOpenImage(img.url, img.name);
              }}
              aria-label={`View image ${img.name}`}
            >
              <img className="cm-pimg" src={img.url} alt={img.name} loading="lazy" />
            </button>
          ))}
        </div>
      )}

      {/* File Attachments */}
      {docFiles.map((file, i) => (
        <div key={`${file.name}-${i}`} className="cm-pf" onClick={(e) => e.stopPropagation()}>
          <CommonsIcon name="file" size={19} />
          <div className="cm-fi">
            <b>{file.name}</b>
            {file.size ? <small>{formatFileSize(file.size)}</small> : null}
          </div>
          <button
            type="button"
            className="cm-dl"
            onClick={(e) => void handleDownload(e, file)}
          >
            <CommonsIcon name="dl" size={16} />
            <span>Download</span>
          </button>
        </div>
      ))}

      {/* Tags */}
      {visibleTags.length > 0 && (
        <div className="cm-tgs">
          {visibleTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="cm-tgc"
              onClick={(e) => {
                e.stopPropagation();
                onTagClick(tag);
              }}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {/* Action Bar */}
      <div className="cm-pa">
        <button
          type="button"
          className={`cm-ab ${hasVoted ? 'on' : ''}`}
          aria-pressed={hasVoted}
          aria-label={activeReaction?.label || theme.likeLabel}
          onClick={(e) => void handleLike(e)}
        >
          <span className="cm-g">
            {activeReaction ? activeReaction.emoji : theme.glyph}
          </span>
          <span className="cm-n">{likesCount}</span>
        </button>

        <button
          type="button"
          className="cm-ab"
          aria-label="Comments"
          onClick={(e) => {
            e.stopPropagation();
            onOpenPost(post, true);
          }}
        >
          <CommonsIcon name="chat" size={19} />
          <span className="cm-n">{post.commentCount || ''}</span>
        </button>

        <button
          type="button"
          className="cm-ab"
          aria-label="Share"
          onClick={(e) => void handleShare(e)}
        >
          <CommonsIcon name="send" size={19} />
          <span className="cm-n">{sharesCount || ''}</span>
        </button>

        <button
          type="button"
          className={`cm-ab bk ${isSaved ? 'on' : ''}`}
          aria-pressed={isSaved}
          aria-label="Bookmark"
          onClick={(e) => void handleBookmark(e)}
        >
          <CommonsIcon name="mark" size={19} />
        </button>
      </div>
    </article>
  );
};
