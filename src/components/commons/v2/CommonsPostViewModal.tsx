import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CommonsComment, CommonsFileAttachment, CommonsPost } from '@/types/commons';
import { COMMONS_POST_TYPES } from '@/types/commons';
import {
  addPostComment,
  checkUserSaved,
  checkUserVoted,
  fetchPostComments,
  getPostLikeSnapshot,
  subscribePostLike,
  togglePostVote,
  toggleSavePost,
} from '@/services/commonsService';
import { checkIsFollowing, toggleFollowUser } from '@/services/followService';
import {
  downloadCommonsAttachment,
  resolveCommonsAttachmentUrl,
} from '@/services/commonsUploadService';
import { formatRelativeTimePkt, parseTimestampMs, useSharedNow } from '@/utils/dateFormat';
import { buildEntitySlug } from '@/utils/privacy';
import { useBodyScrollLock } from '@/utils/scrollLock';
import {
  burstParticles,
  formatFileSize,
  getSavedPostReactionIndex,
  resolveSubjectTheme,
  setSavedPostReactionIndex,
  triggerCardFlash,
} from './commonsTheme';
import { CommonsIcon } from './CommonsIcons';
import { CommonsMathText, extractDisplayFormula } from './CommonsMathText';
import { CommonsMarkdown } from './CommonsMarkdown';
import { useAuth } from '@/contexts/AuthContext';
import { usePlusBadge } from '@/contexts/PlusBadgeContext';
import { useProBadge } from '@/contexts/ProBadgeContext';
import { UserTierBadge } from '@/components/ui/PlusBadge';
import { UserAvatar } from '@/components/ui/UserAvatar';
import {
  COMMONS_AI_ERROR_MESSAGE,
  requestCommonsAiMentorAnswer,
} from './commonsAiMentorHelper';

const COMMENTS_PAGE_SIZE = 15;

interface ThreadedComment {
  comment: CommonsComment;
  replies: CommonsComment[];
  isBest: boolean;
  roleLabel: string | null;
}

function isImageAttachment(file: CommonsFileAttachment): boolean {
  return (
    Boolean(file.type?.startsWith('image/')) ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name || '') ||
    /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(file.url || '')
  );
}

function resolveRoleLabel(role?: string | null, customRole?: string | null): string | null {
  const custom = String(customRole || '').trim();
  if (custom) return custom;
  const r = String(role || '').toLowerCase();
  if (r === 'teacher' || r === 'mentor') return 'Teacher';
  if (r === 'admin' || r === 'superadmin') return 'Admin';
  if (r === 'captain') return 'Captain';
  if (r === 'moderator') return 'Mod';
  if (r === 'bot') return 'Bot';
  return null;
}

function groupThreadedComments(
  rawComments: CommonsComment[],
  postType: string,
  sortMode: 'top' | 'new',
  localUpvotes: Record<string, boolean>
): ThreadedComment[] {
  const chronological = [...rawComments].sort((a, b) => {
    const am = parseTimestampMs(a.createdAt).ms ?? 0;
    const bm = parseTimestampMs(b.createdAt).ms ?? 0;
    return am - bm;
  });

  const roots: Array<{ comment: CommonsComment; replies: CommonsComment[] }> = [];
  const rootByLowerName = new Map<string, { comment: CommonsComment; replies: CommonsComment[] }>();

  for (const cm of chronological) {
    const text = String(cm.text || cm.body || '');
    const mentionMatch = text.match(/^@([^\n@]{2,40}?)\s+/);
    let attachedToParent = false;
    if (mentionMatch) {
      const targetName = mentionMatch[1].trim().toLowerCase();
      const parent = rootByLowerName.get(targetName);
      if (parent && parent.comment.id !== cm.id) {
        parent.replies.push(cm);
        attachedToParent = true;
      }
    }
    if (!attachedToParent) {
      const entry = { comment: cm, replies: [] as CommonsComment[] };
      roots.push(entry);
      const authorKey = (cm.isAnonymous ? cm.anonymousAlias || 'Anonymous' : cm.authorName || '')
        .trim()
        .toLowerCase();
      if (authorKey) {
        rootByLowerName.set(authorKey, entry);
      }
    }
  }

  let bestId: string | null = null;
  if (postType === 'doubt' && roots.length > 0) {
    const teacherRoot = roots.find((r) => {
      const rl = resolveRoleLabel(r.comment.authorRole, r.comment.authorCustomRole);
      return rl === 'Teacher' || rl === 'Admin' || rl === 'Captain';
    });
    if (teacherRoot) {
      bestId = teacherRoot.comment.id;
    } else {
      const topByLikes = [...roots].sort(
        (a, b) =>
          (b.comment.likesCount || 0) +
          (localUpvotes[b.comment.id] ? 1 : 0) -
          ((a.comment.likesCount || 0) + (localUpvotes[a.comment.id] ? 1 : 0))
      )[0];
      if (
        topByLikes &&
        (topByLikes.comment.likesCount || 0) + (localUpvotes[topByLikes.comment.id] ? 1 : 0) > 0
      ) {
        bestId = topByLikes.comment.id;
      }
    }
  }

  const enriched: ThreadedComment[] = roots.map((r) => ({
    comment: r.comment,
    replies: r.replies,
    isBest: bestId === r.comment.id,
    roleLabel: r.comment.isAnonymous
      ? null
      : resolveRoleLabel(r.comment.authorRole, r.comment.authorCustomRole),
  }));

  enriched.sort((a, b) => {
    if (a.isBest !== b.isBest) return a.isBest ? -1 : 1;
    if (sortMode === 'top') {
      const aScore = (a.comment.likesCount || 0) + (localUpvotes[a.comment.id] ? 1 : 0);
      const bScore = (b.comment.likesCount || 0) + (localUpvotes[b.comment.id] ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
    }
    const am = parseTimestampMs(a.comment.createdAt).ms ?? 0;
    const bm = parseTimestampMs(b.comment.createdAt).ms ?? 0;
    return bm - am;
  });

  return enriched;
}

interface CommonsPostViewModalProps {
  post: CommonsPost | null;
  allPosts: CommonsPost[];
  jumpToComments?: boolean;
  currentUser: {
    uid: string;
    displayName: string;
    equippedAvatar?: string | null;
    frame?: string | null;
  } | null;
  onClose: () => void;
  onSelectPost: (post: CommonsPost, pushToStack?: boolean) => void;
  onPopBackStack?: () => boolean;
  onOpenImage: (url: string, alt?: string) => void;
  onTagClick: (tag: string) => void;
  onAuthorClick?: (uid: string) => void;
  onReportPost?: (post: CommonsPost) => void;
  onRequireAuth: (reason: string) => void;
  onToast: (msg: string) => void;
  onCommentCountChange?: (postId: string, newCount: number) => void;
}

export const CommonsPostViewModal: React.FC<CommonsPostViewModalProps> = ({
  post,
  allPosts,
  jumpToComments = false,
  currentUser,
  onClose,
  onSelectPost,
  onPopBackStack,
  onOpenImage,
  onTagClick,
  onAuthorClick,
  onReportPost,
  onRequireAuth,
  onToast,
  onCommentCountChange,
}) => {
  const nowMs = useSharedNow();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const commentsSectionRef = useRef<HTMLElement | null>(null);
  const postCardRef = useRef<HTMLElement | null>(null);
  const avatarRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sendBtnRef = useRef<HTMLButtonElement | null>(null);

  const [scrolled, setScrolled] = useState(false);
  const [activeSeg, setActiveSeg] = useState<'c' | 'r'>('c');
  const [sortMode, setSortMode] = useState<'top' | 'new'>('top');
  const [comments, setComments] = useState<CommonsComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentsRetryTick, setCommentsRetryTick] = useState(0);
  const [visibleCommentsCount, setVisibleCommentsCount] = useState(COMMENTS_PAGE_SIZE);
  const [newCommentIds, setNewCommentIds] = useState<Set<string>>(new Set());
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [localCommentVotes, setLocalCommentVotes] = useState<Record<string, boolean>>({});
  const [replyingTo, setReplyingTo] = useState<{ id: string; authorName: string } | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [commentAnon, setCommentAnon] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [kbInset, setKbInset] = useState(0);

  const [likesCount, setLikesCount] = useState(0);
  const [hasVoted, setHasVoted] = useState(false);
  const [reactionIdx, setReactionIdx] = useState(-1);
  const [isSaved, setIsSaved] = useState(false);
  const [isFollowingAuthor, setIsFollowingAuthor] = useState(false);
  const [sharesCount, setSharesCount] = useState(0);
  const [resolvedImages, setResolvedImages] = useState<Array<{ url: string; name: string }>>([]);

  const { isAdmin, isSuperAdmin } = useAuth();
  const { effectivePlusBadgeId: myEffectivePlusBadgeId } = usePlusBadge();
  const { effectiveProBadge: myEffectiveProBadge } = useProBadge();
  const showAdminDetails = Boolean(isAdmin || isSuperAdmin);

  // Lock background feed scrolling while full-screen post view is open
  useBodyScrollLock(Boolean(post), 'commons-post-view');

  // Track mobile virtual keyboard height so the sticky comment composer never hides behind it
  useEffect(() => {
    if (!post || typeof window === 'undefined' || !window.visualViewport) {
      setKbInset(0);
      return;
    }
    const vv = window.visualViewport;
    const updateKb = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKbInset(inset > 40 ? inset : 0);
    };
    updateKb();
    vv.addEventListener('resize', updateKb);
    vv.addEventListener('scroll', updateKb);
    return () => {
      vv.removeEventListener('resize', updateKb);
      vv.removeEventListener('scroll', updateKb);
      setKbInset(0);
    };
  }, [post]);

  // AI Mentor answer per postId
  const [aiStateByPost, setAiStateByPost] = useState<
    Record<string, { status: 'loading' | 'done' | 'error'; text?: string; stage?: string; detail?: string }>
  >({});

  const theme = useMemo(() => resolveSubjectTheme(post?.subject), [post?.subject]);

  // Immediately reset scroll to top before paint whenever a different post opens
  useLayoutEffect(() => {
    if (!post?.id) return;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrolled(false);
    setVisibleCommentsCount(COMMENTS_PAGE_SIZE);
  }, [post?.id]);

  // Auto-grow comment textarea up to ~5 lines
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxHeight = 140;
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${Math.max(44, nextHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [draftComment, post?.id]);

  // Load comments, user statuses, and focus scroll container for keyboard scrolling
  useEffect(() => {
    if (!post) return;
    setActiveSeg('c');
    setSortMode('top');
    setReplyingTo(null);
    setDraftComment('');
    setScrolled(false);
    setVisibleCommentsCount(COMMENTS_PAGE_SIZE);
    setSharesCount(post.sharesCount || 0);

    const snap = getPostLikeSnapshot(post.id, post.upvotes || 0, currentUser?.uid);
    setLikesCount(snap.count);
    setHasVoted(snap.hasKnownVote ? snap.voted : Boolean((post as Record<string, unknown>).votedByMe));
    setReactionIdx(getSavedPostReactionIndex(post.id));
    setIsSaved(Boolean((post as Record<string, unknown>).savedByMe));

    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.focus({ preventScroll: true });
    }

    let active = true;
    setCommentsLoading(true);
    setCommentsError(null);
    void fetchPostComments(post.id)
      .then((list) => {
        if (!active) return;
        setComments(list);
        setCommentsError(null);
        onCommentCountChange?.(post.id, list.length);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setComments([]);
        setCommentsError(
          err instanceof Error ? err.message : 'Could not load comments. Please retry.'
        );
      })
      .finally(() => {
        if (active) setCommentsLoading(false);
      });

    if (currentUser?.uid) {
      void Promise.all([
        checkUserVoted(post.id, currentUser.uid),
        checkUserSaved(post.id, currentUser.uid),
        !post.isAnonymous && post.authorUid && post.authorUid !== currentUser.uid
          ? checkIsFollowing(currentUser.uid, post.authorUid)
          : Promise.resolve(false),
      ]).then(([voted, saved, following]) => {
        if (!active) return;
        setHasVoted(voted);
        if (voted) {
          const savedIdx = getSavedPostReactionIndex(post.id);
          setReactionIdx(savedIdx >= 0 ? savedIdx : 0);
        } else {
          setReactionIdx(-1);
        }
        setIsSaved(saved);
        setIsFollowingAuthor(following);
      });
    } else {
      setIsFollowingAuthor(false);
    }

    const entranceTimer = window.setTimeout(() => {
      if (!active) return;
      if (avatarRef.current) {
        burstParticles(avatarRef.current, theme, null, 12);
      }
      if (theme.flash) {
        triggerCardFlash(postCardRef.current);
      }
      if (jumpToComments && scrollRef.current && commentsSectionRef.current) {
        scrollRef.current.scrollTo({
          top: Math.max(0, commentsSectionRef.current.offsetTop - 16),
          behavior: 'smooth',
        });
      }
    }, 280);

    return () => {
      active = false;
      window.clearTimeout(entranceTimer);
    };
  }, [post?.id, commentsRetryTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to shared like store
  useEffect(() => {
    if (!post?.id) return;
    return subscribePostLike(post.id, ({ count, userId, voted }) => {
      setLikesCount(count);
      if (currentUser?.uid && userId === currentUser.uid && typeof voted === 'boolean') {
        setHasVoted(voted);
      }
    });
  }, [post?.id, currentUser?.uid]);

  // Resolve images
  const attachments = useMemo(
    () => (post?.files || []).filter((f) => Boolean(f && (f.url?.trim() || f.r2Key?.trim()))),
    [post?.files]
  );
  const imageFiles = useMemo(() => attachments.filter(isImageAttachment), [attachments]);
  const docFiles = useMemo(() => attachments.filter((f) => !isImageAttachment(f)), [attachments]);

  useEffect(() => {
    let active = true;
    if (!post || imageFiles.length === 0) {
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
  }, [post, imageFiles]);

  // Related posts computed from real loaded posts
  const relevantPosts = useMemo(() => {
    if (!post) return [];
    const postTags = new Set(
      (post.tags || [])
        .map((t) => t.toLowerCase())
        .filter((t) => t !== 'commons-story' && t !== 'subject-pfp')
    );
    const subjLower = String(post.subject || '').toLowerCase();
    return allPosts
      .filter((p) => p.id !== post.id)
      .map((candidate) => {
        const sharedTags = (candidate.tags || []).filter((t) =>
          postTags.has(t.toLowerCase())
        );
        const sameSubject = String(candidate.subject || '').toLowerCase() === subjLower;
        const score = sharedTags.length * 3 + (sameSubject ? 1 : 0);
        return { post: candidate, sharedTags, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [post, allPosts]);

  const threadedComments = useMemo(
    () =>
      groupThreadedComments(
        comments,
        post?.type || 'notes',
        sortMode,
        localCommentVotes
      ),
    [comments, post?.type, sortMode, localCommentVotes]
  );

  const visibleThreadedComments = useMemo(
    () => threadedComments.slice(0, visibleCommentsCount),
    [threadedComments, visibleCommentsCount]
  );

  const remainingCommentsCount = Math.max(0, threadedComments.length - visibleCommentsCount);

  const hasBestAnswer = useMemo(
    () => threadedComments.some((t) => t.isBest),
    [threadedComments]
  );

  const scrollToComments = useCallback(() => {
    setActiveSeg('c');
    if (scrollRef.current && commentsSectionRef.current) {
      scrollRef.current.scrollTo({
        top: Math.max(0, commentsSectionRef.current.offsetTop - 16),
        behavior: 'smooth',
      });
    }
  }, []);

  if (!post || typeof document === 'undefined') return null;

  const { bodyWithoutBox, formulaBox } = extractDisplayFormula(post.description || '');
  const authorName = post.isAnonymous
    ? post.anonymousAlias || 'Anonymous Student'
    : post.authorName || 'Student';
  const isBot =
    !post.isAnonymous &&
    (post.authorRole === 'bot' ||
      String(post.authorCustomRole || '').toLowerCase() === 'bot');
  const useSubjectPfp = (post.tags || []).some((t) => t.toLowerCase() === 'subject-pfp');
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

  const visibleTags = (post.tags || []).filter((t) => {
    const low = t.toLowerCase();
    return low !== 'commons-story' && low !== 'subject-pfp';
  });

  const aiEntry = aiStateByPost[post.id];

  // Compute exact per-reaction count derived from real backend upvotes + current user's selected reaction
  const getReactionCount = (idx: number): number => {
    if (hasVoted) {
      const activeIdx = reactionIdx >= 0 ? reactionIdx : 0;
      if (activeIdx === 0) {
        return idx === 0 ? likesCount : 0;
      }
      if (idx === activeIdx) return 1;
      if (idx === 0) return Math.max(0, likesCount - 1);
      return 0;
    }
    return idx === 0 ? likesCount : 0;
  };

  const handleReact = async (idx: number, triggerEl: HTMLElement | null) => {
    if (!currentUser?.uid) {
      onRequireAuth('react to posts');
      return;
    }

    const rx = theme.reactions[idx] || theme.reactions[0];
    const isRemoving = hasVoted && reactionIdx === idx;
    const isSwitching = hasVoted && reactionIdx !== idx;

    if (isSwitching) {
      setReactionIdx(idx);
      setSavedPostReactionIndex(post.id, idx);
      burstParticles(triggerEl, theme, [rx.emoji, rx.emoji, ...theme.symbols], 12);
      if (theme.flash) triggerCardFlash(postCardRef.current);
      return;
    }

    const prevVoted = hasVoted;
    const prevCount = likesCount;
    const prevIdx = reactionIdx;

    if (isRemoving) {
      setHasVoted(false);
      setLikesCount(Math.max(0, prevCount - 1));
      setReactionIdx(-1);
      setSavedPostReactionIndex(post.id, -1);
    } else {
      setHasVoted(true);
      setLikesCount(prevCount + 1);
      setReactionIdx(idx);
      setSavedPostReactionIndex(post.id, idx);
      burstParticles(triggerEl, theme, [rx.emoji, rx.emoji, ...theme.symbols], 12);
      if (theme.flash) triggerCardFlash(postCardRef.current);
    }

    try {
      const res = await togglePostVote(post.id, currentUser.uid);
      setHasVoted(res.voted);
      setLikesCount(res.newCount);
      if (!res.voted) {
        setReactionIdx(-1);
        setSavedPostReactionIndex(post.id, -1);
      }
    } catch {
      setHasVoted(prevVoted);
      setLikesCount(prevCount);
      setReactionIdx(prevIdx);
      setSavedPostReactionIndex(post.id, prevIdx);
      onToast('Could not update reaction');
    }
  };

  const handleBookmark = async () => {
    if (!currentUser?.uid) {
      onRequireAuth('save posts');
      return;
    }
    const prev = isSaved;
    setIsSaved(!prev);
    onToast(!prev ? 'Saved to your bookmarks' : 'Removed from bookmarks');
    try {
      const res = await toggleSavePost(post.id, currentUser.uid);
      setIsSaved(res.saved);
    } catch {
      setIsSaved(prev);
    }
  };

  const handleFollow = async () => {
    if (!currentUser?.uid) {
      onRequireAuth('follow students');
      return;
    }
    if (post.isAnonymous || !post.authorUid || post.authorUid === currentUser.uid) return;
    const prev = isFollowingAuthor;
    setIsFollowingAuthor(!prev);
    try {
      const res = await toggleFollowUser(currentUser.uid, post.authorUid, {
        followerName: currentUser.displayName,
        followerAvatar: currentUser.equippedAvatar,
        followerFrame: currentUser.frame,
      });
      setIsFollowingAuthor(res.following);
      onToast(res.following ? `Following ${authorName}` : `Unfollowed ${authorName}`);
    } catch {
      setIsFollowingAuthor(prev);
      onToast('Could not update follow status');
    }
  };

  const handleShare = async (triggerEl: HTMLElement | null) => {
    const slug = buildEntitySlug(post.id, post.title);
    const url = `${window.location.origin}/commons/post/${slug}`;
    let ok = true;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title || 'Boardly Commons', url });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        onToast('Link copied');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') ok = false;
    }
    if (ok) {
      setSharesCount((c) => c + 1);
      burstParticles(triggerEl, theme, [theme.shareGlyph, theme.shareGlyph, '↗'], 8);
    }
  };

  const handleAskAiMentor = async () => {
    if (aiEntry?.status === 'loading') return;
    if (aiEntry?.status === 'done') {
      onToast('AI Mentor already answered');
      return;
    }
    setAiStateByPost((prev) => ({ ...prev, [post.id]: { status: 'loading' } }));
    let resolved = false;
    try {
      const prompt = `${post.title}${post.description ? ` — ${post.description}` : ''}`.trim();
      const result = await requestCommonsAiMentorAnswer({
        question: prompt,
        subject: post.subject || 'General',
      });
      if (result.ok && result.mode === 'answer') {
        resolved = true;
        setAiStateByPost((prev) => ({
          ...prev,
          [post.id]: { status: 'done', text: result.answer },
        }));
      } else if (result.ok && result.mode === 'visual') {
        resolved = true;
        setAiStateByPost((prev) => ({
          ...prev,
          [post.id]: {
            status: 'done',
            text: 'Visual diagrams and animations work best in Boardly AI chat.',
          },
        }));
      } else {
        resolved = true;
        setAiStateByPost((prev) => ({
          ...prev,
          [post.id]: {
            status: 'error',
            text: COMMONS_AI_ERROR_MESSAGE,
            stage: result.stage,
            detail: result.detail,
          },
        }));
      }
    } catch (err: unknown) {
      resolved = true;
      setAiStateByPost((prev) => ({
        ...prev,
        [post.id]: {
          status: 'error',
          text: COMMONS_AI_ERROR_MESSAGE,
          stage: 'upstream_error',
          detail: err instanceof Error ? err.message : String(err),
        },
      }));
    } finally {
      if (!resolved) {
        setAiStateByPost((prev) => ({
          ...prev,
          [post.id]: {
            status: 'error',
            text: COMMONS_AI_ERROR_MESSAGE,
          },
        }));
      }
    }
  };

  const handleSendComment = async () => {
    const trimmed = draftComment.trim();
    if (!trimmed || submitting) return;
    if (!currentUser?.uid) {
      onRequireAuth('comment on posts');
      return;
    }
    setSubmitting(true);
    try {
      const created = await addPostComment({
        postId: post.id,
        text: trimmed,
        body: trimmed,
        isAnonymous: commentAnon,
        author: {
          uid: currentUser.uid,
          displayName: currentUser.displayName,
          equippedAvatar: currentUser.equippedAvatar,
          frame: currentUser.frame,
        },
      });
      setComments((prev) => {
        const next = [created, ...prev];
        onCommentCountChange?.(post.id, next.length);
        return next;
      });
      setNewCommentIds((prev) => new Set(prev).add(created.id));
      if (replyingTo) {
        setExpandedReplies((prev) => new Set(prev).add(replyingTo.id));
      }
      setDraftComment('');
      setReplyingTo(null);
      setActiveSeg('c');
      textareaRef.current?.blur();
      burstParticles(sendBtnRef.current, theme, null, 8);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not post comment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    if (onPopBackStack && onPopBackStack()) {
      return;
    }
    onClose();
  };

  const totalComments = Math.max(post.commentCount || 0, comments.length);

  const renderCommentItem = (
    c: CommonsComment,
    isReply: boolean,
    idx: number,
    isBest: boolean,
    roleLabel: string | null,
    replies: CommonsComment[] = []
  ) => {
    const cAuthor = c.isAnonymous
      ? c.anonymousAlias || 'Anonymous'
      : c.authorName || 'Student';
    const isVoted = Boolean(localCommentVotes[c.id]);
    const voteCount = (c.likesCount || 0) + (isVoted ? 1 : 0);
    const isNew = newCommentIds.has(c.id);
    const isRepliesOpen = expandedReplies.has(c.id);

    return (
      <div
        key={c.id}
        className={`cm-cm ${isBest ? 'bst' : ''} ${isNew ? 'nw' : ''} ${isReply ? 'st cm-cm-reply' : 'cm-cm-card'}`}
        style={{ '--cm-i': Math.min(idx, 8) } as React.CSSProperties}
      >
        {c.isAnonymous ? (
          <div className="cm-av sm an" aria-hidden="true">
            <CommonsIcon name="anon" size={16} />
          </div>
        ) : (
          <button
            type="button"
            className="cm-pfp sm cm-pfp-host"
            onClick={() => {
              if (c.authorUid && onAuthorClick) onAuthorClick(c.authorUid);
            }}
            aria-label={`View ${cAuthor}'s profile`}
          >
            <UserAvatar
              user={{
                uid: c.authorUid,
                displayName: cAuthor,
                equippedAvatar: c.authorEquippedAvatar,
                avatar: c.authorAvatar,
                avatarUrl: c.authorAvatarUrl ?? c.avatar_url ?? c.authorPhotoURL,
                frame: c.authorFrame,
                isAnonymous: c.isAnonymous,
              }}
              size={isReply ? 32 : 38}
            />
          </button>
        )}

        <div className="cm-cm-bd">
          {isBest && (
            <div className="cm-bt">
              <CommonsIcon name="check" size={14} />
              <span>Best answer</span>
            </div>
          )}
          <div className="cm-nm inline-flex items-center gap-1.5 flex-wrap">
            <b>{cAuthor}</b>
            {!c.isAnonymous && (
              <UserTierBadge
                plusBadgeId={
                  currentUser?.uid && c.authorUid === currentUser.uid
                    ? myEffectivePlusBadgeId
                    : c.authorPlusBadge ?? c.plusBadge ?? null
                }
                proBadgeDesign={
                  currentUser?.uid && c.authorUid === currentUser.uid
                    ? myEffectiveProBadge
                    : c.authorProBadge ?? c.proBadge ?? null
                }
                size="sm"
                listMode
              />
            )}
            {roleLabel && <span className="cm-rl">{roleLabel}</span>}
            <small>{formatRelativeTimePkt(c, nowMs)}</small>
          </div>
          <p className="cm-cm-txt">
            <CommonsMathText text={c.text || c.body || ''} />
          </p>
          <div className="cm-ca">
            {!isReply && (
              <button
                type="button"
                className="cm-ca-btn"
                onClick={() => {
                  setReplyingTo({ id: c.id, authorName: cAuthor });
                  setDraftComment(`@${cAuthor} `);
                  window.setTimeout(() => textareaRef.current?.focus(), 40);
                }}
              >
                Reply
              </button>
            )}
            <span className="cm-flex-sp" />
            <button
              type="button"
              className={`cm-ca-btn cm-vt ${isVoted ? 'on' : ''}`}
              aria-pressed={isVoted}
              aria-label={theme.likeLabel}
              onClick={(e) => {
                const next = !isVoted;
                setLocalCommentVotes((prev) => ({ ...prev, [c.id]: next }));
                if (next) {
                  burstParticles(e.currentTarget, theme, null, 7);
                }
              }}
            >
              <span className="cm-g">{isVoted ? theme.reactions[0].emoji : theme.glyph}</span>
              <span className="cm-n">{voteCount || ''}</span>
            </button>
          </div>

          {replies.length > 0 && (
            <>
              <button
                type="button"
                className={`cm-vr ${isRepliesOpen ? 'on' : ''}`}
                aria-expanded={isRepliesOpen}
                onClick={() => {
                  setExpandedReplies((prev) => {
                    const next = new Set(prev);
                    if (next.has(c.id)) next.delete(c.id);
                    else next.add(c.id);
                    return next;
                  });
                }}
              >
                <CommonsIcon name="chev" size={16} />
                <span>
                  {isRepliesOpen ? 'Hide' : 'View'} {replies.length}{' '}
                  {replies.length === 1 ? 'reply' : 'replies'}
                </span>
              </button>
              <div className={`cm-rw ${isRepliesOpen ? 'on' : ''}`}>
                <div>
                  {replies.map((rep, rIdx) =>
                    renderCommentItem(
                      rep,
                      true,
                      rIdx,
                      false,
                      rep.isAnonymous
                        ? null
                        : resolveRoleLabel(rep.authorRole, rep.authorCustomRole)
                    )
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      className="cm-portal cm-pv cm-t on"
      role="dialog"
      aria-modal="true"
      aria-label={post.title || 'Post details'}
      data-fullscreen-modal="true"
      style={
        {
          '--cm-ac': theme.color,
          '--cm-kb-inset': `${kbInset}px`,
        } as React.CSSProperties
      }
    >
      {/* Pinned Top Header */}
      <header className={`cm-top-bar ${scrolled ? 'sc' : ''}`}>
        <div className="cm-top">
          <button
            type="button"
            className="cm-rb"
            aria-label="Back"
            onClick={handleBack}
          >
            <CommonsIcon name="back" size={22} />
          </button>
          <div className="cm-tt" title={post.title || 'Post'}>
            {post.title || 'Post'}
          </div>
          <button
            type="button"
            className="cm-rb"
            aria-label="Share"
            onClick={(e) => void handleShare(e.currentTarget)}
          >
            <CommonsIcon name="send" size={20} />
          </button>
        </div>
      </header>

      {/* Single Scroll Container: Post Content + Reactions + Comments scroll together */}
      <div
        ref={scrollRef}
        tabIndex={-1}
        className="cm-pvs"
        onScroll={(e) => {
          const s = e.currentTarget.scrollTop;
          setScrolled(s > 8);
        }}
      >
        <div className="cm-pvw">
          <article ref={postCardRef} className="cm-c cm-pvc">
            {/* Author Row */}
            <div className="cm-ph">
              <div ref={avatarRef}>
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
                    onClick={() => {
                      if (post.authorUid && onAuthorClick) onAuthorClick(post.authorUid);
                    }}
                    aria-label={`View ${authorName}'s profile`}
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
                      size={44}
                    />
                  </button>
                )}
              </div>

              <div className="cm-pm">
                <b className="inline-flex items-center gap-1.5 flex-wrap">
                  <span>{authorName}</span>
                  {!post.isAnonymous && !isBot && (
                    <UserTierBadge
                      plusBadgeId={
                        currentUser?.uid && post.authorUid === currentUser.uid
                          ? myEffectivePlusBadgeId
                          : post.authorPlusBadge ?? post.plusBadge ?? null
                      }
                      proBadgeDesign={
                        currentUser?.uid && post.authorUid === currentUser.uid
                          ? myEffectiveProBadge
                          : post.authorProBadge ?? post.proBadge ?? null
                      }
                      size="sm"
                      priority
                    />
                  )}
                  {isBot && <span className="cm-bot">Bot</span>}
                </b>
                <small>{metaLine}</small>
              </div>

              {!post.isAnonymous &&
                post.authorUid &&
                post.authorUid !== currentUser?.uid && (
                  <button
                    type="button"
                    className={`cm-fol ${isFollowingAuthor ? 'on' : ''}`}
                    aria-pressed={isFollowingAuthor}
                    onClick={() => void handleFollow()}
                  >
                    {isFollowingAuthor ? 'Following' : 'Follow'}
                  </button>
                )}
            </div>

            {/* Category + Secondary Utilities */}
            <div className="cm-pv-meta-row">
              <span className={`cm-tag ${theme.name === 'News' ? 'live' : ''}`}>
                {typeLabel}
              </span>
              {onReportPost && (
                <button
                  type="button"
                  className="cm-tgc cm-pv-report"
                  onClick={() => onReportPost(post)}
                >
                  <CommonsIcon name="flag" size={13} />
                  <span>Report</span>
                </button>
              )}
            </div>

            {/* Post Title */}
            {post.title && (
              <h1 className="cm-pt">
                <CommonsMathText text={post.title} />
              </h1>
            )}

            {/* Full Post Body */}
            {bodyWithoutBox && (
              <div className="cm-body">
                <CommonsMarkdown text={bodyWithoutBox} />
              </div>
            )}

            {formulaBox && (
              <div className={`cm-bx ${theme.boxClass}`}>
                <CommonsMathText text={formulaBox} />
              </div>
            )}

            {resolvedImages.length > 0 && (
              <div className={`cm-ims n${Math.min(resolvedImages.length, 4)}`}>
                {resolvedImages.map((img, i) => (
                  <button
                    key={`${img.url}-${i}`}
                    type="button"
                    className="cm-pimg-btn"
                    onClick={() => onOpenImage(img.url, img.name)}
                    aria-label={`View image ${img.name}`}
                  >
                    <img className="cm-pimg" src={img.url} alt={img.name} />
                  </button>
                ))}
              </div>
            )}

            {docFiles.map((file, i) => (
              <div key={`${file.name}-${i}`} className="cm-pf">
                <CommonsIcon name="file" size={19} />
                <div className="cm-fi">
                  <b>{file.name}</b>
                  {file.size ? <small>{formatFileSize(file.size)}</small> : null}
                </div>
                <button
                  type="button"
                  className="cm-dl"
                  onClick={async () => {
                    if (!currentUser?.uid) {
                      onRequireAuth('download study attachments');
                      return;
                    }
                    try {
                      onToast(`Downloading ${file.name}...`);
                      await downloadCommonsAttachment(file);
                    } catch (err: unknown) {
                      onToast(err instanceof Error ? err.message : 'Download failed');
                    }
                  }}
                >
                  <CommonsIcon name="dl" size={16} />
                  <span>Download</span>
                </button>
              </div>
            ))}

            {post.type === 'doubt' && (
              <button
                type="button"
                className="cm-stt"
                onClick={scrollToComments}
              >
                <CommonsIcon name={hasBestAnswer ? 'check' : 'help'} size={18} />
                <span>
                  {hasBestAnswer
                    ? 'Answered · best answer below'
                    : 'Waiting for an answer'}
                </span>
              </button>
            )}

            {visibleTags.length > 0 && (
              <div className="cm-tgs">
                {visibleTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="cm-tgc"
                    onClick={() => {
                      onClose();
                      onTagClick(tag);
                    }}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}

            {/* Reactions Row directly under Post Content (>= 44px touch targets + counts) */}
            <div className="cm-pv-rx-section" aria-label="Post reactions">
              <div className="cm-pv-rx-header">
                <span className="cm-pv-rx-summary">
                  {hasVoted
                    ? likesCount > 1
                      ? `You and ${likesCount - 1} others reacted`
                      : 'You reacted'
                    : likesCount > 0
                    ? `${likesCount} ${likesCount === 1 ? 'reaction' : 'reactions'}`
                    : 'React to this post'}
                </span>
                <span className="cm-pv-rx-meta">
                  {totalComments} {totalComments === 1 ? 'comment' : 'comments'}
                  {sharesCount > 0 ? ` · ${sharesCount} shares` : ''}
                </span>
              </div>

              <div className="cm-pv-rx-row" role="group" aria-label="Reactions">
                {theme.reactions.map((rx, idx) => {
                  const isOn = hasVoted && (reactionIdx >= 0 ? reactionIdx === idx : idx === 0);
                  const count = getReactionCount(idx);
                  return (
                    <button
                      key={rx.key}
                      type="button"
                      className={`cm-pv-rx-btn ${isOn ? 'on' : ''}`}
                      aria-pressed={isOn}
                      aria-label={`${rx.label}${count > 0 ? `, ${count}` : ''}`}
                      onClick={(e) => void handleReact(idx, e.currentTarget)}
                    >
                      <span className="cm-pv-rx-emoji" aria-hidden="true">
                        {rx.emoji}
                      </span>
                      <span className="cm-pv-rx-label">{rx.label}</span>
                      <span className="cm-pv-rx-count cm-n">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Post Quick Actions (Jump to Comments, Share, Bookmark) */}
            <div className="cm-acts cm-pv-acts">
              <button
                type="button"
                className="cm-ab"
                onClick={() => {
                  scrollToComments();
                  window.setTimeout(() => textareaRef.current?.focus(), 120);
                }}
              >
                <CommonsIcon name="chat" size={19} />
                <span>Comment</span>
                {totalComments > 0 && <span className="cm-n">{totalComments}</span>}
              </button>

              <button
                type="button"
                className="cm-ab"
                onClick={(e) => void handleShare(e.currentTarget)}
              >
                <CommonsIcon name="send" size={19} />
                <span>Share</span>
                {sharesCount > 0 && <span className="cm-n">{sharesCount}</span>}
              </button>

              <button
                type="button"
                className={`cm-ab bk ${isSaved ? 'on' : ''}`}
                aria-pressed={isSaved}
                aria-label={isSaved ? 'Remove bookmark' : 'Bookmark'}
                onClick={() => void handleBookmark()}
              >
                <CommonsIcon name="mark" size={19} />
              </button>
            </div>
          </article>

          {/* Comments & Related Posts Section */}
          <section
            ref={commentsSectionRef}
            className="cm-pv-comments"
            aria-label={`Comments (${totalComments})`}
          >
            <div className="cm-pv-sec-head">
              <div className="cm-pv-tabs" role="tablist" aria-label="Post discussion sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSeg === 'c'}
                  className={`cm-pv-tab ${activeSeg === 'c' ? 'on' : ''}`}
                  onClick={() => setActiveSeg('c')}
                >
                  <span>Comments ({totalComments})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSeg === 'r'}
                  className={`cm-pv-tab ${activeSeg === 'r' ? 'on' : ''}`}
                  onClick={() => setActiveSeg('r')}
                >
                  <span>Relevant ({relevantPosts.length})</span>
                </button>
              </div>

              {activeSeg === 'c' && (
                <div className="cm-pv-controls">
                  <div className="cm-pv-sort" role="group" aria-label="Sort comments">
                    <button
                      type="button"
                      className={`cm-ch ${sortMode === 'top' ? 'on' : ''}`}
                      onClick={() => setSortMode('top')}
                    >
                      Top
                    </button>
                    <button
                      type="button"
                      className={`cm-ch ${sortMode === 'new' ? 'on' : ''}`}
                      onClick={() => setSortMode('new')}
                    >
                      Newest
                    </button>
                  </div>
                  <button
                    type="button"
                    className="cm-ch ai"
                    onClick={() => void handleAskAiMentor()}
                  >
                    <CommonsIcon name="ai" size={16} />
                    <span>Ask AI Mentor</span>
                  </button>
                </div>
              )}
            </div>

            <div key={`${post.id}-${activeSeg}`} className="cm-pane">
              {activeSeg === 'c' ? (
                <>
                  {/* AI Mentor Card */}
                  {aiEntry && (
                    <section className="cm-mc" aria-label="AI Mentor explanation">
                      <div className="cm-ph">
                        <div
                          className="cm-sb"
                          style={{ background: 'var(--cm-ac)', color: '#ffffff' }}
                        >
                          <CommonsIcon name="ai" size={18} />
                        </div>
                        <div className="cm-pm">
                          <b>AI Mentor</b>
                          <small>
                            {post.subject || 'General'} · can be wrong, check your textbook
                          </small>
                        </div>
                      </div>
                      {aiEntry.status === 'loading' ? (
                        <>
                          <div className="cm-sk" />
                          <div className="cm-sk" />
                          <div className="cm-sk" />
                        </>
                      ) : (
                        <div className="cm-mc-body">
                          <CommonsMarkdown text={aiEntry.text || ''} />
                          {aiEntry.status === 'error' &&
                            showAdminDetails &&
                            (aiEntry.stage || aiEntry.detail) && (
                              <div className="cm-mc-debug">
                                Details: {aiEntry.stage ? `[${aiEntry.stage}] ` : ''}
                                {aiEntry.detail || 'No upstream detail'}
                              </div>
                            )}
                        </div>
                      )}
                    </section>
                  )}

                  {commentsLoading ? (
                    <div className="cm-pv-empty">
                      <div className="cm-sk" />
                      <div className="cm-sk" />
                      <p>Loading comments…</p>
                    </div>
                  ) : commentsError ? (
                    <div className="cm-pv-empty">
                      <b>Could not load comments</b>
                      <p>{commentsError}</p>
                      <button
                        type="button"
                        className="cm-ch k"
                        onClick={() => setCommentsRetryTick((n) => n + 1)}
                      >
                        Retry
                      </button>
                    </div>
                  ) : threadedComments.length === 0 ? (
                    <div className="cm-pv-empty">
                      <div className="cm-pv-empty-ic" aria-hidden="true">
                        <CommonsIcon name="chat" size={24} />
                      </div>
                      <p className="cm-pv-empty-title">No comments yet. Start the conversation.</p>
                    </div>
                  ) : (
                    <div className="cm-pv-cm-list">
                      {visibleThreadedComments.map((item, idx) =>
                        renderCommentItem(
                          item.comment,
                          false,
                          idx,
                          item.isBest,
                          item.roleLabel,
                          item.replies
                        )
                      )}

                      {remainingCommentsCount > 0 && (
                        <div className="cm-pv-load-more-wrap">
                          <button
                            type="button"
                            className="cm-pv-load-more"
                            onClick={() =>
                              setVisibleCommentsCount((prev) => prev + COMMENTS_PAGE_SIZE)
                            }
                          >
                            Load more comments ({remainingCommentsCount} remaining)
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="cm-note">
                    Shown because they share tags or a subject with this post.
                  </p>
                  {relevantPosts.length === 0 ? (
                    <div className="cm-pv-empty">
                      <p className="cm-pv-empty-title">Nothing related yet.</p>
                    </div>
                  ) : (
                    relevantPosts.map(({ post: rp, sharedTags }, idx) => {
                      const rt = resolveSubjectTheme(rp.subject);
                      return (
                        <button
                          key={rp.id}
                          type="button"
                          className="cm-rc cm-t"
                          style={
                            {
                              '--cm-ac': rt.color,
                              '--cm-i': idx,
                            } as React.CSSProperties
                          }
                          onClick={() => onSelectPost(rp, true)}
                        >
                          <div className={`cm-th cm-i-${rt.idleAnim}`}>
                            <span>{rt.glyph}</span>
                          </div>
                          <div className="cm-rm">
                            <span className="cm-rr">
                              {sharedTags.length > 0
                                ? `Also tagged #${sharedTags[0]}`
                                : 'Same subject'}
                            </span>
                            <b>
                              <CommonsMathText text={rp.title || rp.description} />
                            </b>
                            <small>
                              {rp.subject || rt.name} · {formatRelativeTimePkt(rp, nowMs)}
                            </small>
                          </div>
                        </button>
                      );
                    })
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Sticky Full-Column Comment Composer Bar */}
      <div
        className="cm-dock"
        style={{ '--cm-ac': theme.color } as React.CSSProperties}
      >
        <div className="cm-dk">
          {replyingTo && (
            <div className="cm-rep">
              <span>
                Replying to <b>{replyingTo.authorName}</b>
              </span>
              <button
                type="button"
                className="cm-rb cm-rep-close"
                aria-label="Cancel reply"
                onClick={() => {
                  setReplyingTo(null);
                  setDraftComment('');
                }}
              >
                <CommonsIcon name="x" size={16} />
              </button>
            </div>
          )}

          <div className="cm-ci">
            <button
              type="button"
              className={`cm-anon-toggle ${commentAnon ? 'on' : ''}`}
              aria-label={commentAnon ? 'Anonymous commenting enabled' : 'Comment anonymously'}
              aria-pressed={commentAnon}
              title={commentAnon ? 'Commenting anonymously' : 'Toggle anonymous comment'}
              onClick={() => {
                const next = !commentAnon;
                setCommentAnon(next);
                onToast(
                  next
                    ? 'Commenting anonymously'
                    : `Commenting as ${currentUser?.displayName || 'yourself'}`
                );
              }}
            >
              <CommonsIcon name="anon" size={20} />
              <span className="cm-anon-label">{commentAnon ? 'Anon' : 'Public'}</span>
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              enterKeyHint="send"
              autoComplete="off"
              aria-label="Write a comment"
              className="cm-ci-ta"
              value={draftComment}
              placeholder={
                commentAnon
                  ? 'Write an anonymous comment…'
                  : currentUser
                  ? `Comment as ${currentUser.displayName}…`
                  : 'Sign in to join the conversation…'
              }
              onChange={(e) => setDraftComment(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void handleSendComment();
                }
              }}
            />

            <button
              ref={sendBtnRef}
              type="button"
              className="cm-rb cm-send"
              aria-label="Send comment"
              disabled={!draftComment.trim() || submitting}
              onClick={() => void handleSendComment()}
            >
              <CommonsIcon name="send" size={20} />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
