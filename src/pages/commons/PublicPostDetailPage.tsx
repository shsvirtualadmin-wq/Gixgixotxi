import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';
import {
  MessageSquare,
  Flag,
  Download,
  FileText,
  File,
  EyeOff,
  Globe,
  Check,
  Send,
  Reply,
  Link2,
} from 'lucide-react';
import { LineLoader, ButtonLineLoader } from '@/components/ui/LineLoader';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { UserBadges } from '@/components/ui/UserBadges';
import { MathText } from '@/components/ui/MathText';
import { CommonsMarkdown } from '@/components/commons/v2/CommonsMarkdown';
import { stripMarkdown } from '@/utils/stripMarkdown';
import { CommonsImageAttachment } from '@/components/commons/CommonsImageAttachment';
import { CommonsImageViewerModal } from '@/components/commons/CommonsImageViewerModal';
import { CommonsReportModal } from '@/components/commons/CommonsReportModal';
import { FeedActionRow } from '@/components/commons/FeedActionRow';
import { detectPostSubject } from '@/utils/subjectDetector';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { GonePage } from '@/pages/GonePage';
import { ContentUnavailableScreen } from '@/components/ui/ContentUnavailableScreen';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useAuthGate } from '@/contexts/AuthGateContext';
import {
  getCachedPublicProfile,
  getPublicProfiles,
  subscribePublicProfile,
  type PublicProfile,
} from '@/services/publicProfileService';
import {
  fetchCommonsPostById,
  fetchCommonsPosts,
  fetchPostComments,
  addPostComment,
  togglePostVote,
  toggleSavePost,
  checkUserVoted,
  checkUserSaved,
  getPostLikeSnapshot,
  subscribePostLike,
} from '@/services/commonsService';
import { resolveCommonsAttachmentUrl } from '@/services/commonsUploadService';
import { routes } from '@/utils/routes';
import type { CommonsPost, CommonsComment } from '@/types/commons';
import { COMMONS_POST_TYPES } from '@/types/commons';
import {
  maskPublicUserText,
  extractIdFromSlug,
  buildEntitySlug,
} from '@/utils/privacy';
import { getDisplayName } from '@/utils/displayName';
import {
  formatPostDetailTimestampPkt,
  formatRelativeTimePkt,
  formatAbsoluteDateTimePkt,
  parseTimestampMs,
  useSharedNow,
} from '@/utils/dateFormat';

export const PublicPostDetailPage: React.FC = () => {
  const { idSlug, slug, postId: rawPostIdParam } = useParams<{
    idSlug?: string;
    slug?: string;
    postId?: string;
  }>();
  const postId = extractIdFromSlug(idSlug || slug || rawPostIdParam || '');
  const location = useLocation();
  const { user } = useAuth();
  const { profile } = useUserProfile();
  const { requireAuth } = useAuthGate();
  const nowMs = useSharedNow();

  const [post, setPost] = useState<CommonsPost | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'not_found' | 'gone' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [comments, setComments] = useState<CommonsComment[]>([]);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [relatedPosts, setRelatedPosts] = useState<CommonsPost[]>([]);
  const [upvotes, setUpvotes] = useState(0);
  const [hasVoted, setHasVoted] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedCommentId, setCopiedCommentId] = useState<string | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<{ id: string; authorName: string } | null>(null);
  const [commentText, setCommentText] = useState('');
  const [isAnonComment, setIsAnonComment] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [viewerImage, setViewerImage] = useState<{ url: string; name?: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [visibleCommentsLimit, setVisibleCommentsLimit] = useState(15);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  const loadData = useCallback(async () => {
    if (!postId) {
      setStatus('not_found');
      return;
    }
    setStatus('loading');
    setLoadError(null);
    setCommentsError(null);
    try {
      const [fetched, commentsOutcome, recentFeed] = await Promise.all([
        fetchCommonsPostById(postId),
        fetchPostComments(postId)
          .then((list) => ({ ok: true as const, list }))
          .catch((err: unknown) => ({
            ok: false as const,
            error: err instanceof Error ? err.message : 'Could not load comments. Please retry.',
          })),
        fetchCommonsPosts({ feedTab: 'all', pageSize: 8 }).catch(() => ({
          posts: [],
          lastDoc: null,
          hasMore: false,
        })),
      ]);
      if (!fetched) {
        setStatus('not_found');
        return;
      }
      if ((fetched as any).isHidden || (fetched as any).status === 'removed') {
        setStatus('gone');
        return;
      }
      setPost(fetched);
      setUpvotes(fetched.upvotes || 0);
      if (commentsOutcome.ok) {
        setComments(commentsOutcome.list);
        setCommentsError(null);
      } else {
        setComments([]);
        setCommentsError(commentsOutcome.error);
      }
      setStatus('ready');

      // Score and sort related posts by subject, chapter, and tag overlap, falling back to latest
      const targetSubj = (fetched.subject || '').toLowerCase().trim();
      const targetChap = (fetched.chapter || '').toLowerCase().trim();
      const targetTags = new Set((fetched.tags || []).map((t) => t.toLowerCase()));

      const candidates = recentFeed.posts.filter((p) => p.id !== fetched.id);
      const scored = candidates
        .map((candidate) => {
          let score = 0;
          if (targetSubj && (candidate.subject || '').toLowerCase().trim() === targetSubj) {
            score += 4;
          }
          if (
            targetChap &&
            targetChap !== 'general' &&
            (candidate.chapter || '').toLowerCase().trim() === targetChap
          ) {
            score += 3;
          }
          for (const t of candidate.tags || []) {
            if (targetTags.has(t.toLowerCase())) {
              score += 2;
            }
          }
          if (candidate.type === fetched.type) {
            score += 1;
          }
          return { candidate, score };
        })
        .sort((a, b) => b.score - a.score);

      setRelatedPosts(scored.slice(0, 4).map((s) => s.candidate));

      if (user?.uid) {
        const [voted, saved] = await Promise.all([
          checkUserVoted(fetched.id, user.uid).catch(() => false),
          checkUserSaved(fetched.id, user.uid).catch(() => false),
        ]);
        setHasVoted(voted);
        setIsSaved(saved);
      }
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Could not load this post. Please retry.');
      setStatus('error');
    }
  }, [postId, user?.uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Keep post detail upvotes and voted state synchronized with the shared post like store
  useEffect(() => {
    if (!post?.id) return;
    const snap = getPostLikeSnapshot(post.id, post.upvotes || 0, user?.uid);
    setUpvotes(snap.count);
    if (snap.hasKnownVote) {
      setHasVoted(snap.voted);
    }
    return subscribePostLike(post.id, ({ count, userId, voted }) => {
      setUpvotes(count);
      if (user?.uid && userId === user.uid && typeof voted === 'boolean') {
        setHasVoted(voted);
      }
    });
  }, [post?.id, post?.upvotes, user?.uid]);

  // Normalize browser URL bar to canonical /commons/post/<postId>-<slug> when slug is missing or outdated
  useEffect(() => {
    if (status !== 'ready' || !post) return;
    const expectedSlug = buildEntitySlug(post.id, post.title);
    const expectedPath = `/commons/post/${expectedSlug}`;
    if (location.pathname !== expectedPath) {
      window.history.replaceState(null, '', `${expectedPath}${location.search}${location.hash}`);
    }
  }, [status, post, location.pathname, location.search, location.hash]);

  // Scroll to and highlight #comment-:commentId or #comments when hash is present
  useEffect(() => {
    if (status !== 'ready') return;
    const rawHash = location.hash || '';
    if (!rawHash) return;

    if (rawHash.startsWith('#comment-')) {
      const targetCmtId = decodeURIComponent(rawHash.slice('#comment-'.length));
      setHighlightedCommentId(targetCmtId);
      setVisibleCommentsLimit((prev) => Math.max(prev, comments.length));
      const timer = setTimeout(() => {
        const el = document.getElementById(`comment-${targetCmtId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
      return () => clearTimeout(timer);
    }

    if (rawHash === '#comments') {
      const timer = setTimeout(() => {
        const el = document.getElementById('comments');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [status, comments.length, location.hash]);

  const [liveAuthors, setLiveAuthors] = useState<Record<string, PublicProfile>>({});

  useEffect(() => {
    const uidSet = new Set<string>();
    if (post && !post.isAnonymous && post.authorUid) {
      uidSet.add(post.authorUid);
    }
    for (const c of comments) {
      if (!c.isAnonymous && c.authorUid) {
        uidSet.add(c.authorUid);
      }
    }
    const uids = Array.from(uidSet);
    if (uids.length === 0) return;

    const initial: Record<string, PublicProfile> = {};
    for (const uid of uids) {
      const cached = getCachedPublicProfile(uid);
      if (cached) initial[uid] = cached;
    }
    if (Object.keys(initial).length > 0) {
      setLiveAuthors((prev) => ({ ...prev, ...initial }));
    }

    let cancelled = false;
    void getPublicProfiles(uids)
      .then((map) => {
        if (cancelled) return;
        const next: Record<string, PublicProfile> = {};
        map.forEach((prof, uid) => {
          next[uid] = prof;
        });
        if (Object.keys(next).length > 0) {
          setLiveAuthors((prev) => ({ ...prev, ...next }));
        }
      })
      .catch(() => {});

    const unsubs = uids.map((uid) =>
      subscribePublicProfile(uid, (updated) => {
        setLiveAuthors((prev) => ({ ...prev, [uid]: updated }));
      })
    );

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [post, comments]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-16 px-4 sm:px-6 flex items-center justify-center">
        <LineLoader context="generic" variant="section" />
      </div>
    );
  }

  if (status === 'gone') {
    return <GonePage />;
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-16 px-4 sm:px-6 flex items-center justify-center">
        <div className="glass-card max-w-md w-full p-6 text-center space-y-3">
          <h1 className="text-lg font-bold text-primary">Could not load post</h1>
          <p className="text-sm text-muted">
            {loadError || 'A temporary server error prevented this post from loading.'}
          </p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-[#D71921] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (status === 'not_found' || !post) {
    return (
      <ContentUnavailableScreen
        title="This post is no longer available"
        message="The study resource or post you are looking for has been removed by its author or is no longer accessible."
        badge="Post Unavailable"
        backUrl="/dashboard/commons"
        backLabel="Back to Commons"
      />
    );
  }

  const canonicalSlug = buildEntitySlug(post.id, post.title);
  const canonicalPath = `/commons/post/${canonicalSlug}`;
  const livePostAuthor =
    !post.isAnonymous && post.authorUid ? liveAuthors[post.authorUid] : undefined;
  const authorDisplay = post.isAnonymous
    ? post.anonymousAlias || 'Anonymous Student'
    : getDisplayName({
        display_name: livePostAuthor?.displayName,
        authorName: post.authorName,
        username: livePostAuthor?.username || post.authorUsername,
      });
  const authorEquippedAvatar =
    livePostAuthor?.equippedAvatar ||
    livePostAuthor?.avatar ||
    (post as any).authorEquippedAvatar ||
    post.authorAvatar ||
    undefined;
  const authorFrame = livePostAuthor?.frame || (post as any).authorFrame || undefined;
  const authorRole = livePostAuthor?.role || (post as any).authorRole || 'Student';
  const authorProBadge =
    livePostAuthor?.proBadge !== undefined
      ? livePostAuthor.proBadge
      : post.authorProBadge || post.proBadge;
  const authorPlusBadge =
    livePostAuthor?.plusBadge !== undefined
      ? livePostAuthor.plusBadge
      : post.authorPlusBadge ?? post.plusBadge ?? null;
  const authorProfileIdentifier =
    livePostAuthor?.username || post.authorUsername || post.authorUid;

  const typeMeta = COMMONS_POST_TYPES[post.type] || COMMONS_POST_TYPES.notes;
  const attachments = (post.files || []).filter(
    (f) => Boolean(f && (f.url?.trim() || f.r2Key?.trim()))
  );
  const imageFiles = attachments.filter(
    (f) =>
      f.type?.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name || '') ||
      /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(f.url || '')
  );
  const docFiles = attachments.filter(
    (f) =>
      !f.type?.startsWith('image/') &&
      !/\.(png|jpe?g|webp|gif|svg)$/i.test(f.name || '') &&
      !/\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(f.url || '')
  );

  const postTimestamp = formatPostDetailTimestampPkt(post, nowMs);
  const createdDateIso = postTimestamp.isoString || undefined;
  const updatedParsed = parseTimestampMs((post as any).updatedAt ?? (post as any).updated_at);
  const modifiedDateIso =
    updatedParsed.ms !== null ? new Date(updatedParsed.ms).toISOString() : createdDateIso;
  const formattedPostDate = postTimestamp.fullLabel;

  const totalCommentsCount = Math.max(post.commentCount || 0, comments.length);
  const postOgImage = imageFiles[0]?.url || '/assets/og-image.png';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'DiscussionForumPosting',
    headline: post.title,
    text: maskPublicUserText(post.description),
    datePublished: createdDateIso,
    dateModified: modifiedDateIso,
    url: `https://boardly.cfd${canonicalPath}`,
    author: {
      '@type': 'Person',
      name: authorDisplay,
    },
    commentCount: totalCommentsCount,
    interactionStatistic: [
      {
        '@type': 'InteractionCounter',
        interactionType: 'https://schema.org/LikeAction',
        userInteractionCount: upvotes,
      },
      {
        '@type': 'InteractionCounter',
        interactionType: 'https://schema.org/CommentAction',
        userInteractionCount: totalCommentsCount,
      },
    ],
  };

  const handleLike = async () => {
    if (!user) {
      requireAuth('like this post', () => {
        void loadData();
      }, canonicalPath);
      return;
    }
    const prev = hasVoted;
    const prevCount = upvotes;
    setHasVoted(!prev);
    setUpvotes(prev ? Math.max(0, prevCount - 1) : prevCount + 1);
    try {
      const res = await togglePostVote(post.id, user.uid);
      setHasVoted(res.voted);
      setUpvotes(res.newCount);
    } catch {
      setHasVoted(prev);
      setUpvotes(prevCount);
    }
  };

  const handleBookmark = async () => {
    if (!user) {
      requireAuth('save this post', () => {
        void loadData();
      }, canonicalPath);
      return;
    }
    const prev = isSaved;
    setIsSaved(!prev);
    try {
      const res = await toggleSavePost(post.id, user.uid);
      setIsSaved(res.saved);
    } catch {
      setIsSaved(prev);
    }
  };

  const handleShare = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://boardly.cfd';
    const shareUrl = `${origin}${canonicalPath}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleCopyCommentLink = (commentId: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://boardly.cfd';
    const commentUrl = `${origin}${canonicalPath}#comment-${commentId}`;
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `${canonicalPath}#comment-${commentId}`);
    }
    setHighlightedCommentId(commentId);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(commentUrl);
      setCopiedCommentId(commentId);
      setTimeout(() => {
        setCopiedCommentId((prev) => (prev === commentId ? null : prev));
      }, 2200);
    }
  };

  const handleReplyToComment = (commentId: string, authorName: string) => {
    setReplyingTo({ id: commentId, authorName });
    const prefix = `@${authorName} `;
    if (!commentText.startsWith(prefix)) {
      setCommentText(prefix + commentText);
    }
    commentInputRef.current?.focus();
  };

  const handleDocumentDownload = async (
    e: React.MouseEvent,
    file: { name?: string; url?: string; r2Key?: string; downloadUrl?: string }
  ) => {
    e.preventDefault();
    if (!user) {
      requireAuth(
        'download this study material',
        async () => {
          try {
            const { downloadCommonsAttachment } = await import('@/services/commonsUploadService');
            await downloadCommonsAttachment(file);
          } catch (err) {
            console.error('[PublicPostDetailPage] attachment download error:', err);
          }
        },
        canonicalPath
      );
      return;
    }
    try {
      const { downloadCommonsAttachment } = await import('@/services/commonsUploadService');
      await downloadCommonsAttachment(file);
    } catch (err) {
      console.error('[PublicPostDetailPage] attachment download error:', err);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      requireAuth(
        'comment on this post',
        () => {
          setTimeout(() => commentInputRef.current?.focus(), 100);
        },
        canonicalPath
      );
      return;
    }
    const trimmed = commentText.trim();
    if (!trimmed || submittingComment) return;
    setSubmittingComment(true);
    try {
      const actor = {
        uid: user.uid,
        email: user.email || null,
        displayName: getDisplayName({
          display_name: profile?.display_name ?? profile?.displayName,
          realName: profile?.realName ?? profile?.name ?? user.displayName,
          username: profile?.username,
        }),
        photoURL: null,
        equippedAvatar: profile?.equipped?.avatar || (profile as any)?.avatar || null,
        frame: profile?.equipped?.frame || (profile as any)?.frame || null,
      };
      await addPostComment({
        postId: post.id,
        text: trimmed,
        body: trimmed,
        isAnonymous: isAnonComment,
        author: actor,
        user: actor,
      });
      setCommentText('');
      const refreshed = await fetchPostComments(post.id);
      setComments(refreshed);
    } catch (err) {
      console.warn('[PublicPostDetailPage] comment error:', err);
    } finally {
      setSubmittingComment(false);
    }
  };

  const resolvedPractice = routes.practiceFromMaterial(post);
  const commonsSubjectHref = routes.commonsSubject(
    post.subject,
    `${post.title || ''} ${post.chapter || ''} ${(post.tags || []).join(' ')}`
  );

  return (
    <div className="min-h-screen w-full max-w-full min-w-0 box-border overflow-x-clip bg-[var(--bg)] text-[var(--text)] pt-28 pb-16 px-4 sm:px-6">
      <PageMeta
        title={`${post.title} | Boardly Commons`}
        description={
          stripMarkdown(maskPublicUserText(post.description)).slice(0, 155) ||
          `Read ${post.title} shared in Boardly Commons for ${resolvedPractice.label || 'exam'} preparation.`
        }
        canonicalPath={canonicalPath}
        ogType="article"
        ogImage={postOgImage}
        jsonLd={jsonLd}
      />

      <div className="boardly-feed-container max-w-3xl mx-auto w-full min-w-0 box-border overflow-x-hidden">
        <Breadcrumbs
          items={[
            { label: 'Commons', href: '/commons' },
            ...(resolvedPractice.subjectSlug
              ? [{ label: resolvedPractice.label, href: commonsSubjectHref }]
              : []),
            { label: post.title },
          ]}
        />

        <article className="boardly-post-card glass-panel p-5 sm:p-8 mb-8 w-full max-w-full min-w-0 box-border overflow-x-hidden">
          {/* Author Header (theme-aware contrast for light & dark themes) */}
          <div className="flex items-center justify-between gap-3 mb-5 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {post.isAnonymous ? (
                <div className="w-11 h-11 rounded-full bg-surface-muted border border-border flex items-center justify-center text-muted shrink-0">
                  <EyeOff size={18} />
                </div>
              ) : post.authorUid ? (
                <Link
                  to={`/u/${encodeURIComponent(authorProfileIdentifier || '')}`}
                  className="shrink-0 hover:opacity-90 transition-opacity"
                  title="View profile"
                >
                  <BoardlyAvatar
                    uid={post.authorUid}
                    equippedAvatar={authorEquippedAvatar}
                    frame={authorFrame}
                    name={authorDisplay}
                    size={44}
                  />
                </Link>
              ) : (
                <div className="shrink-0">
                  <BoardlyAvatar
                    uid={post.authorUid || post.id}
                    equippedAvatar={authorEquippedAvatar}
                    frame={authorFrame}
                    name={authorDisplay}
                    size={44}
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  {post.isAnonymous || !post.authorUid ? (
                    <span className="font-bold text-primary text-sm sm:text-base truncate max-w-full">
                      {authorDisplay}
                    </span>
                  ) : (
                    <Link
                      to={`/u/${encodeURIComponent(authorProfileIdentifier || '')}`}
                      className="font-bold text-primary hover:text-[#D71921] transition-colors text-sm sm:text-base truncate max-w-full"
                    >
                      {authorDisplay}
                    </Link>
                  )}
                  {!post.isAnonymous && (
                    <UserBadges
                      user={{
                        role: authorRole,
                        isAdmin: authorRole === 'admin' || authorRole === 'superadmin',
                        isExaminer: authorRole === 'examiner' || authorRole === 'captain',
                        planTier: (post as any).authorPlanTier,
                      }}
                      plusBadgeId={typeof authorPlusBadge === 'number' ? authorPlusBadge : null}
                      proBadgeDesign={authorProBadge || null}
                      size={16}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs text-muted mt-0.5 flex-wrap">
                  <time
                    dateTime={createdDateIso}
                    title={`${postTimestamp.absoluteDateTimeLabel} PKT`}
                  >
                    {formattedPostDate}
                  </time>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    {post.isAnonymous ? <EyeOff size={12} /> : <Globe size={12} />}
                    <span>{post.isAnonymous ? 'Anonymous' : 'Public'}</span>
                  </span>
                  <span>·</span>
                  <span className="text-[#D71921] font-medium">{typeMeta.badgeLabel}</span>
                  {post.subject && (
                    <>
                      <span>·</span>
                      <Link
                        to={commonsSubjectHref}
                        className="hover:text-primary underline underline-offset-2"
                      >
                        {resolvedPractice.subjectSlug ? resolvedPractice.label : post.subject}
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => requireAuth('report this post', () => setReportOpen(true))}
              className="p-2 rounded-xl bg-surface-muted border border-border text-muted hover:text-[#D71921] transition-colors cursor-pointer shrink-0"
              title="Report post"
              aria-label="Report post"
            >
              <Flag size={16} />
            </button>
          </div>

          {/* Post H1 Title */}
          <h1 className="boardly-post-title font-dot text-2xl sm:text-3xl font-bold text-primary mb-4 leading-snug min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]">
            <MathText text={post.title} />
          </h1>

          {/* Post Body */}
          {post.description && (
            <div className="boardly-post-content text-sm sm:text-base text-secondary leading-relaxed mb-6 min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]">
              <CommonsMarkdown text={maskPublicUserText(post.description)} />
            </div>
          )}

          {/* Tags */}
          {post.tags && post.tags.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-6 min-w-0 max-w-full">
              {post.tags.map((tag, idx) => (
                <Link
                  key={idx}
                  to={`/search?q=${encodeURIComponent(tag)}`}
                  className="glass-pill px-3 py-1 text-xs text-secondary hover:text-primary max-w-full [overflow-wrap:anywhere] [word-break:break-all]"
                >
                  #{tag}
                </Link>
              ))}
            </div>
          )}

          {/* Images */}
          {imageFiles.length > 0 && (
            <div className="space-y-3 mb-6 w-full max-w-full min-w-0">
              {imageFiles.map((file, idx) => (
                <CommonsImageAttachment
                  key={idx}
                  file={file}
                  authorUid={post.isAnonymous ? null : post.authorUid}
                  onOpenViewer={(url, name) => setViewerImage({ url, name: name || post.title })}
                />
              ))}
            </div>
          )}

          {/* Document Attachments */}
          {docFiles.length > 0 && (
            <div className="space-y-2.5 mb-6 w-full max-w-full min-w-0">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
                Attached Study Material
              </h2>
              {docFiles.map((file, idx) => {
                const isPdf =
                  file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
                return (
                  <div
                    key={idx}
                    className="glass-row flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl min-w-0"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-lg bg-[#D71921]/15 border border-[#D71921]/30 flex items-center justify-center text-[#D71921] shrink-0">
                        {isPdf ? <FileText size={18} /> : <File size={18} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-semibold text-primary truncate">
                          {file.name}
                        </p>
                        <p className="text-[11px] text-muted">
                          {file.size ? `${(file.size / 1024).toFixed(1)} KB` : 'Study Resource'}
                        </p>
                      </div>
                    </div>

                    {user ? (
                      <a
                        href={file.url}
                        onClick={(e) => void handleDocumentDownload(e, file)}
                        target="_blank"
                        rel="ugc nofollow noopener noreferrer"
                        download={file.name}
                        className="btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Download size={14} />
                        <span>Download</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requireAuth('download this study material')}
                        className="btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Download size={14} />
                        <span>Sign in to Download</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Action Row with custom Boardly icons & subject-themed animations */}
          <div className="pt-2">
            <FeedActionRow
              subject={detectPostSubject(post)}
              likesCount={upvotes}
              commentsCount={comments.length}
              sharesCount={post.sharesCount || 0}
              isLiked={hasVoted}
              isSaved={isSaved}
              copied={copied}
              likeLabel="Like"
              commentLabel="Comment"
              shareLabel="Share"
              copiedLabel="Copied"
              saveLabel="Save"
              savedLabel="Saved"
              onLike={() => void handleLike()}
              onComment={() => {
                commentInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                commentInputRef.current?.focus();
              }}
              onShare={() => void handleShare()}
              onSave={() => void handleBookmark()}
            />
          </div>
        </article>

        {/* Public Comments Section */}
        <section
          id="comments"
          className="glass-panel p-5 sm:p-8 mb-8 w-full max-w-full min-w-0 box-border overflow-x-hidden scroll-mt-24"
        >
          <div className="flex items-center justify-between mb-6 min-w-0">
            <h2 className="font-dot text-xl font-bold text-primary flex items-center gap-2">
              <MessageSquare size={18} className="text-[#D71921]" />
              <span>Discussion ({comments.length})</span>
            </h2>
          </div>

          {/* Comment Composer (Requires Login on Submit/Focus) */}
          <form onSubmit={handleCommentSubmit} className="mb-6 space-y-3 min-w-0">
            {replyingTo && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#D71921]/15 border border-[#D71921]/30 text-xs text-primary">
                <span>
                  Replying to <strong>{replyingTo.authorName}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="text-muted hover:text-primary font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
            <textarea
              ref={commentInputRef}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onFocus={() => {
                if (!user) requireAuth('join the discussion and post a comment');
              }}
              placeholder={
                user
                  ? 'Write a helpful answer, explanation, or follow-up question...'
                  : 'Sign in to post a comment or answer...'
              }
              rows={3}
              className="w-full max-w-full rounded-xl bg-surface-muted border border-border p-3.5 text-sm text-primary placeholder:text-muted focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonComment}
                  onChange={(e) => setIsAnonComment(e.target.checked)}
                  className="accent-[#D71921]"
                />
                <span>Comment anonymously</span>
              </label>

              <button
                type="submit"
                disabled={submittingComment}
                className="relative overflow-hidden btn-primary px-5 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer min-w-[160px] justify-center disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {submittingComment ? (
                  <>
                    <span>Posting...</span>
                    <ButtonLineLoader />
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>{user ? 'Post Comment' : 'Sign in to Comment'}</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {commentsError ? (
            <div className="glass-card p-5 text-center space-y-2">
              <p className="text-sm font-semibold text-primary">Could not load comments</p>
              <p className="text-xs text-muted">{commentsError}</p>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-[#D71921] text-white text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                Retry
              </button>
            </div>
          ) : comments.length === 0 ? (
            <p className="text-xs text-muted text-center py-6">
              No comments yet. Be the first to contribute to this discussion.
            </p>
          ) : (
            <div className="space-y-3 w-full max-w-full min-w-0">
              {comments.slice(0, visibleCommentsLimit).map((c) => {
                const liveCAuthor =
                  !c.isAnonymous && c.authorUid ? liveAuthors[c.authorUid] : undefined;
                const cAuthor = c.isAnonymous
                  ? (c as any).anonymousAlias || 'Anonymous Student'
                  : getDisplayName({
                      display_name: liveCAuthor?.displayName,
                      authorName: c.authorName,
                      username: liveCAuthor?.username || c.authorUsername,
                    });
                const cAvatar =
                  liveCAuthor?.equippedAvatar ||
                  liveCAuthor?.avatar ||
                  (c as any).authorEquippedAvatar ||
                  c.authorAvatar ||
                  undefined;
                const cFrame = liveCAuthor?.frame || (c as any).authorFrame || undefined;
                const cProBadge =
                  liveCAuthor?.proBadge !== undefined
                    ? liveCAuthor.proBadge
                    : c.authorProBadge || c.proBadge;
                const cPlusBadge =
                  liveCAuthor?.plusBadge !== undefined
                    ? liveCAuthor.plusBadge
                    : c.authorPlusBadge ?? c.plusBadge ?? null;
                const cProfileId = liveCAuthor?.username || c.authorUsername || c.authorUid;
                const isHighlighted = highlightedCommentId === c.id;
                const isCommentCopied = copiedCommentId === c.id;
                const commentTime = formatRelativeTimePkt(c, nowMs);
                const commentTitle = `${formatAbsoluteDateTimePkt(c)} PKT`;

                return (
                  <div
                    key={c.id}
                    id={`comment-${c.id}`}
                    className={`boardly-post-card glass-card p-4 w-full max-w-full min-w-0 box-border overflow-x-hidden transition-all scroll-mt-28 ${
                      isHighlighted
                        ? 'border-[#D71921] ring-2 ring-[#D71921]/40 bg-[#D71921]/[0.08]'
                        : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        {!c.isAnonymous && c.authorUid ? (
                          <Link
                            to={`/u/${encodeURIComponent(cProfileId || '')}`}
                            className="inline-flex items-center gap-2 text-xs font-bold text-primary hover:text-[#D71921] transition-colors min-w-0"
                          >
                            <BoardlyAvatar
                              uid={c.authorUid}
                              equippedAvatar={cAvatar}
                              frame={cFrame}
                              name={cAuthor}
                              size={26}
                            />
                            <span className="truncate">{cAuthor}</span>
                          </Link>
                        ) : (
                          <span className="text-xs font-bold text-primary truncate">{cAuthor}</span>
                        )}
                        {!c.isAnonymous && (
                          <UserBadges
                            user={{
                              role: (c as any).authorRole,
                              isAdmin:
                                (c as any).authorRole === 'admin' ||
                                (c as any).authorRole === 'superadmin',
                              isExaminer:
                                (c as any).authorRole === 'examiner' ||
                                (c as any).authorRole === 'captain',
                              planTier: (c as any).authorPlanTier,
                            }}
                            plusBadgeId={typeof cPlusBadge === 'number' ? cPlusBadge : null}
                            proBadgeDesign={cProBadge || null}
                            size={14}
                          />
                        )}
                        <span className="text-muted">·</span>
                        <a
                          href={`${canonicalPath}#comment-${c.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            handleCopyCommentLink(c.id);
                          }}
                          className="text-[11px] text-muted hover:text-primary hover:underline"
                          title={commentTitle}
                        >
                          {commentTime}
                        </a>
                        {isHighlighted && (
                          <span className="px-2 py-0.5 rounded-full bg-[#D71921]/20 border border-[#D71921]/40 text-[10px] font-semibold text-[#D71921] dark:text-[#FCA5A5]">
                            Linked Comment
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReplyToComment(c.id, cAuthor)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-muted hover:bg-surface-raised border border-border text-[11px] text-secondary hover:text-primary transition-colors cursor-pointer"
                          title="Reply to this comment"
                        >
                          <Reply size={12} />
                          <span>Reply</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyCommentLink(c.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-muted hover:bg-surface-raised border border-border text-[11px] text-secondary hover:text-primary transition-colors cursor-pointer"
                          title="Copy permalink to this comment"
                        >
                          {isCommentCopied ? (
                            <>
                              <Check size={12} className="text-emerald-500" />
                              <span className="text-emerald-500 font-semibold">Link Copied</span>
                            </>
                          ) : (
                            <>
                              <Link2 size={12} />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="boardly-post-content text-xs sm:text-sm text-secondary whitespace-pre-wrap leading-relaxed min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]">
                      <MathText text={maskPublicUserText((c as any).body || c.text)} block />
                    </div>
                  </div>
                );
              })}

              {comments.length > visibleCommentsLimit && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCommentsLimit((prev) => prev + 15)}
                    className="px-4 py-2 rounded-xl bg-surface-muted hover:bg-surface-raised border border-border text-xs font-semibold text-secondary hover:text-primary transition-colors cursor-pointer"
                  >
                    Load more comments ({comments.length - visibleCommentsLimit} remaining)
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Related Posts */}
        {relatedPosts.length > 0 && (
          <section className="glass-panel p-5 sm:p-8 w-full max-w-full min-w-0 box-border overflow-x-hidden">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-dot text-xl font-bold text-primary">
                Related Posts in {resolvedPractice.subjectSlug ? resolvedPractice.label : post.subject || 'Boardly Commons'}
              </h2>
              <Link
                to={commonsSubjectHref}
                className="text-xs text-[#D71921] hover:underline font-semibold"
              >
                View All →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
              {relatedPosts.map((rp) => (
                <Link
                  key={rp.id}
                  to={`/commons/post/${buildEntitySlug(rp.id, rp.title)}`}
                  className="boardly-post-card glass-card-interactive p-4 block min-w-0 max-w-full box-border overflow-x-hidden"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#D71921] font-semibold uppercase">
                      {rp.subject || 'Commons'}
                    </span>
                    <span className="text-[11px] text-muted">
                      {formatRelativeTimePkt(rp, nowMs)} · 👍 {getPostLikeSnapshot(rp.id, rp.upvotes || 0).count} · 💬 {rp.commentCount || 0}
                    </span>
                  </div>
                  <h3 className="boardly-post-title text-sm font-bold text-primary mt-1 line-clamp-2 [overflow-wrap:anywhere] [word-break:break-word]">
                    <MathText text={rp.title} />
                  </h3>
                  <div className="boardly-post-content text-xs text-secondary mt-1 line-clamp-2 [overflow-wrap:anywhere] [word-break:break-word]">
                    <MathText text={maskPublicUserText(rp.description)} />
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      <CommonsImageViewerModal
        isOpen={Boolean(viewerImage)}
        imageUrl={viewerImage?.url || null}
        imageAlt={viewerImage?.name || post.title}
        onClose={() => setViewerImage(null)}
      />

      <CommonsReportModal
        post={post}
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        reporterUid={user?.uid || null}
      />
    </div>
  );
};

export default PublicPostDetailPage;
