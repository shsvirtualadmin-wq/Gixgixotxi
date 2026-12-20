import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Heart,
  Image as ImageIcon,
  Send,
  Trash2,
  X,
  Loader2,
  CornerDownRight,
  RefreshCw,
  FileText,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { UserBadges } from '@/components/ui/UserBadges';
import { auth } from '@/lib/firebase';
import { commonsViewerFlag } from '@/lib/commonsDisplay';
import { profilePostTags } from '@/lib/profilePostPresentation';
import { resolveCreatedAtMs, formatRelativeTimePkt } from '@/utils/dateFormat';
import { getDisplayName, getUsernameHandle } from '@/utils/displayName';
import { useDailyPostQuota } from '@/hooks/useDailyPostQuota';
import { PostLimitBanner } from '@/components/commons/PostLimitBanner';
import { FeedActionRow } from '@/components/commons/FeedActionRow';
import { detectPostSubject } from '@/utils/subjectDetector';
import { formatPostLimitReachedMessage } from '@/config/postLimits';
import type { PlanTier } from '@/lib/planTier';
import { useLanguage } from '@/contexts/LanguageContext';
import { CommonsMarkdown } from '@/components/commons/v2/CommonsMarkdown';
import { CommonsMathText } from '@/components/commons/v2/CommonsMathText';
import { decodeHtmlEntities } from '@/utils/decodeHtmlEntities';
import {
  getPostShareSnapshot,
  recordPostShare,
  subscribePostShare,
} from '@/services/commonsService';

export interface CommonsCommentItem {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorUsername?: string | null;
  authorRole?: string | null;
  authorAvatar?: string | null;
  authorFrame?: string | null;
  authorProBadge?: string | null;
  authorPlusBadge?: number | null;
  parentId?: string | null;
  text: string;
  likesCount?: number;
  likedByMe?: boolean;
  createdAt: number;
}

async function getCommonsAuthHeaders(
  includeJsonContentType = true
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    const token = await auth.currentUser?.getIdToken(false);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // ignore
  }
  return headers;
}

async function fetchCommonsComments(postId: string): Promise<CommonsCommentItem[]> {
  try {
    const headers = await getCommonsAuthHeaders(false);
    const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/comments`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.comments)
      ? data.comments
      : Array.isArray(data)
      ? data
      : [];
    return list.map((c: any) => ({
      id: String(c.id || ''),
      postId: String(c.postId || c.post_id || postId),
      authorId: String(c.authorId || c.author_id || ''),
      authorName: String(c.authorName || c.author_name || 'Student'),
      authorUsername: c.authorUsername || c.author_username || null,
      authorRole: c.authorRole || c.author_role || 'student',
      authorAvatar: c.authorAvatar || c.author_avatar || null,
      authorFrame: c.authorFrame || c.author_frame || null,
      authorProBadge: c.authorProBadge || c.author_pro_badge || null,
      authorPlusBadge: typeof c.authorPlusBadge === 'number' ? c.authorPlusBadge : typeof c.author_plus_badge === 'number' ? c.author_plus_badge : null,
      parentId: c.parentId || c.parent_id || null,
      text: String(c.text || c.content || ''),
      likesCount: Number(c.likesCount ?? c.likes_count ?? 0),
      likedByMe: Boolean(c.likedByMe ?? c.liked_by_me ?? false),
      createdAt: resolveCreatedAtMs(c).ms ?? 0,
    }));
  } catch {
    return [];
  }
}

async function createCommonsComment(
  postId: string,
  payload: {
    text: string;
    parentId?: string | null;
    authorName?: string;
    authorUsername?: string | null;
    authorRole?: string;
    authorAvatar?: string;
    authorFrame?: string;
    authorProBadge?: string | null;
    authorPlusBadge?: number | null;
  }
): Promise<CommonsCommentItem | null> {
  try {
    const headers = await getCommonsAuthHeaders(true);
    const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/comments`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        text: payload.text,
        content: payload.text,
        parentId: payload.parentId || null,
        authorName: payload.authorName,
        authorUsername: payload.authorUsername,
        authorRole: payload.authorRole,
        authorAvatar: payload.authorAvatar,
        authorFrame: payload.authorFrame,
        authorProBadge: payload.authorProBadge,
        authorPlusBadge: payload.authorPlusBadge,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.comment || data;
    return {
      id: String(raw?.id || `c_${Date.now()}`),
      postId,
      authorId: auth.currentUser?.uid || '',
      authorName: payload.authorName || 'Student',
      authorUsername: payload.authorUsername || null,
      authorRole: payload.authorRole || 'student',
      authorAvatar: payload.authorAvatar || null,
      authorFrame: payload.authorFrame || null,
      authorProBadge: raw?.authorProBadge ?? payload.authorProBadge ?? null,
      authorPlusBadge: typeof raw?.authorPlusBadge === 'number' ? raw.authorPlusBadge : payload.authorPlusBadge ?? null,
      parentId: payload.parentId || null,
      text: payload.text,
      likesCount: 0,
      likedByMe: false,
      createdAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function deleteCommonsComment(
  postId: string,
  commentId: string
): Promise<boolean> {
  try {
    const headers = await getCommonsAuthHeaders(true);
    const res = await fetch(
      `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function toggleCommonsCommentLike(
  postId: string,
  commentId: string
): Promise<{ liked?: boolean; likesCount?: number } | null> {
  try {
    const headers = await getCommonsAuthHeaders(true);
    const res = await fetch(
      `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
      {
        method: 'POST',
        headers,
        credentials: 'include',
      }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export interface ProfilePostItem {
  id: string;
  slug?: string;
  authorId: string;
  authorName: string;
  authorUsername?: string | null;
  authorRole?: string | null;
  authorCustomRole?: string | null;
  authorAvatar?: string | null;
  authorFrame?: string | null;
  authorProBadge?: string | null;
  authorPlusBadge?: number | null;
  isAnonymous?: boolean;
  title?: string;
  description: string;
  type?: string;
  board?: string;
  classLevel?: string;
  subject?: string;
  tags?: string[];
  files?: Array<{
    url?: string;
    downloadUrl?: string;
    name?: string;
    mimeType?: string;
    type?: string;
    size?: number;
  }>;
  likesCount: number;
  commentsCount: number;
  shareCount: number;
  viewsCount?: number;
  likedByMe?: boolean;
  bookmarkedByMe?: boolean;
  createdAt: number;
}

export interface ProfilePostsSectionProps {
  targetUid: string;
  isOwnProfile: boolean;
  authorDisplayName: string;
  authorUsername?: string | null;
  authorAvatar?: string | null;
  authorFrame?: string | null;
  authorRole?: string | null;
  authorProBadge?: string | null;
  authorPlusBadge?: number | null;
  authorPlan?: PlanTier;
  isPro?: boolean;
  accentColor?: string;
  theme?: 'dark' | 'light';
  variant?: 'default' | 'retro' | 'compact';
  discussions?: boolean;
  onCountChange?: (count: number) => void;
}

function formatRelativeDate(timestamp: number): string {
  return formatRelativeTimePkt(timestamp);
}

function parseIsAnonymous(raw: any): boolean {
  const val = raw?.isAnonymous ?? raw?.is_anonymous ?? raw?.anonymous;
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    return normalized === '1' || normalized === 'true';
  }
  return false;
}

function normalizeServerPost(raw: any): ProfilePostItem {
  const createdMs = resolveCreatedAtMs(raw).ms ?? 0;

  let parsedFiles: any[] = [];
  if (Array.isArray(raw.files)) {
    parsedFiles = raw.files;
  } else if (typeof raw.files_json === 'string') {
    try {
      const f = JSON.parse(raw.files_json);
      if (Array.isArray(f)) parsedFiles = f;
    } catch {
      // ignore
    }
  }

  const isAnon = parseIsAnonymous(raw);

  return {
    id: String(raw.id || ''),
    slug: typeof raw.slug === 'string' && raw.slug ? raw.slug : undefined,
    authorId: isAnon
      ? ''
      : String(raw.authorUid || raw.authorId || raw.author_uid || raw.author_id || ''),
    authorName: isAnon
      ? String(raw.anonymousAlias || raw.anonymous_alias || 'Anonymous Student')
      : String(raw.authorName || raw.author_name || 'Student'),
    authorUsername: isAnon ? null : raw.authorUsername || raw.author_username || null,
    authorRole: isAnon ? 'student' : raw.authorRole || raw.author_role || 'student',
    authorCustomRole: isAnon ? null : raw.authorCustomRole || raw.author_custom_role || null,
    authorAvatar: isAnon ? null : raw.authorAvatar || raw.author_avatar || null,
    authorFrame: isAnon ? null : raw.authorFrame || raw.author_frame || null,
    authorProBadge: isAnon ? null : raw.authorProBadge || raw.author_pro_badge || null,
    authorPlusBadge: isAnon
      ? null
      : typeof raw.authorPlusBadge === 'number'
      ? raw.authorPlusBadge
      : typeof raw.author_plus_badge === 'number'
      ? raw.author_plus_badge
      : typeof raw.plusBadge === 'number'
      ? raw.plusBadge
      : null,
    isAnonymous: isAnon,
    title: typeof raw.title === 'string' ? raw.title : '',
    description: String(raw.description ?? raw.body ?? raw.content ?? ''),
    type: String(raw.type || 'post'),
    board: String(raw.board || 'All Boards'),
    classLevel: String(raw.classLevel || raw.class_level || 'All Classes'),
    subject: String(raw.subject || 'General'),
    tags: profilePostTags(raw.tags, raw.tags_json),
    files: parsedFiles,
    likesCount: Math.max(0, Number(raw.likesCount ?? raw.likes_count ?? raw.upvotes ?? 0)),
    commentsCount: Math.max(
      0,
      Number(raw.commentsCount ?? raw.comments_count ?? raw.commentCount ?? 0)
    ),
    shareCount: Math.max(0, Number(raw.shareCount ?? raw.sharesCount ?? raw.shares_count ?? 0)),
    viewsCount: Math.max(0, Number(raw.viewsCount ?? raw.views_count ?? raw.views ?? 0)),
    likedByMe: commonsViewerFlag(raw.likedByMe ?? raw.votedByMe ?? raw.voted_by_me),
    bookmarkedByMe: commonsViewerFlag(raw.bookmarkedByMe ?? raw.savedByMe ?? raw.saved_by_me),
    createdAt: createdMs,
  };
}

// Keep the first paint and each tab switch small even when the profile API returns 100 posts.
const PROFILE_POST_BATCH = 12;

export const ProfilePostsSection = React.memo(function ProfilePostsSection({
  targetUid,
  isOwnProfile,
  authorDisplayName,
  authorUsername,
  authorAvatar,
  authorFrame,
  authorProBadge,
  authorPlusBadge,
  discussions=false,
  onCountChange,
}: ProfilePostsSectionProps) {
  const { user, profile: viewerProfile, isGuest } = useAuth();
  const { t, formatNumber } = useLanguage();
  const [posts, setPosts] = useState<ProfilePostItem[]>([]);
  const [shareCountsByPost, setShareCountsByPost] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Composer state (own profile only)
  const [composerText, setComposerText] = useState('');
  const [composerImageFile, setComposerImageFile] = useState<File | null>(null);
  const [composerImagePreview, setComposerImagePreview] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { quota, quotaReady, applyServerQuota, incrementLocalUsed } = useDailyPostQuota(
    Boolean(isOwnProfile && !isGuest)
  );
  const postLimitReached = quotaReady && quota.limitReached;

  // Expanded long posts (>6 lines)
  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({});

  // Expanded inline comments
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommonsCommentItem[]>>({});
  const [commentsLoadingByPost, setCommentsLoadingByPost] = useState<Record<string, boolean>>({});
  const [commentDraftByPost, setCommentDraftByPost] = useState<Record<string, string>>({});
  const [replyToByPost, setReplyToByPost] = useState<
    Record<string, { id: string; authorName: string } | null>
  >({});
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null);
  const [shareToastPostId, setShareToastPostId] = useState<string | null>(null);

  const [totalPostsCount, setTotalPostsCount] = useState<number>(0);
  const [visibleCounts, setVisibleCounts] = useState({ posts: PROFILE_POST_BATCH, comments: PROFILE_POST_BATCH });
  const activeFeed = discussions ? 'comments' : 'posts';
  const matchingPosts = useMemo(
    () => discussions ? posts.filter((p) => p.commentsCount > 0) : posts,
    [posts, discussions]
  );
  const visiblePosts = matchingPosts.slice(0, visibleCounts[activeFeed]);
  const hasMoreVisiblePosts = visiblePosts.length < matchingPosts.length;


  const loadUserPosts = useCallback(async () => {
    if (!targetUid) {
      setPosts([]);
      setTotalPostsCount(0);
      onCountChange?.(0);
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const headers = await getCommonsAuthHeaders(false).catch(() => ({} as Record<string, string>));
      const params = new URLSearchParams({
        authorUid: targetUid,
        limit: '100',
      });
      const viewerUid = user?.uid || '';
      if (isOwnProfile && viewerUid && viewerUid === targetUid) {
        params.set('includeOwnAnonymous', 'true');
      }
      const res = await fetch(`/api/posts?${params.toString()}`, {
        headers,
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error('Could not load posts.');
      }
      const data = await res.json().catch(() => ({}));
      const rawList = Array.isArray(data?.posts) ? data.posts : [];
      const filtered = rawList
        .filter((r: any) => {
          const aid = String(r.authorUid || r.authorId || r.author_uid || r.author_id || '');
          const isAnon = parseIsAnonymous(r);
          if (isAnon) {
            // Anonymous posts are strictly only shown on the user's own profile (when verified by server)
            return Boolean(isOwnProfile && viewerUid && viewerUid === targetUid);
          }
          return aid === targetUid;
        })
        .map(normalizeServerPost)
        .sort((a: ProfilePostItem, b: ProfilePostItem) => b.createdAt - a.createdAt);

      const serverTotal =
        typeof data?.total === 'number' && data?.hasMore
          ? Math.max(filtered.length, Number(data.total))
          : filtered.length;

      setPosts(filtered);
      setTotalPostsCount(serverTotal);
      onCountChange?.(serverTotal);
    } catch (err) {
      setLoadError(
        err instanceof Error && err.name === 'AbortError'
          ? t('profile.postsTimeoutError')
          : t('profile.postsLoadError')
      );
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  }, [targetUid, isOwnProfile, user?.uid, onCountChange, t]);

  useEffect(() => {
    void loadUserPosts();
  }, [loadUserPosts]);

  useEffect(() => {
    const handlePostsChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ authorUid?: string }>).detail;
      if (!detail?.authorUid || detail.authorUid === targetUid) {
        void loadUserPosts();
      }
    };
    window.addEventListener('boardly:posts-changed', handlePostsChanged);
    return () => {
      window.removeEventListener('boardly:posts-changed', handlePostsChanged);
    };
  }, [loadUserPosts, targetUid]);

  const handleSelectImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setComposerError(t('profile.onlyImageError'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setComposerError(t('profile.imageTooLargeError'));
      return;
    }
    setComposerError(null);
    setComposerImageFile(file);
    const reader = new FileReader();
    reader.onload = () => setComposerImagePreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const clearComposerImage = () => {
    setComposerImageFile(null);
    setComposerImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed && !composerImageFile) return;
    if (!user?.uid || isGuest) {
      setComposerError(t('profile.signInToPost'));
      return;
    }
    if (postLimitReached) {
      setComposerError(formatPostLimitReachedMessage(quota));
      return;
    }

    setPublishing(true);
    setComposerError(null);

    try {
      const headers = await getCommonsAuthHeaders();
      const uploadedFiles: Array<{
        url: string;
        name: string;
        mimeType: string;
        size: number;
      }> = [];

      if (composerImageFile) {
        const formData = new FormData();
        formData.append('file', composerImageFile);
        const upRes = await fetch('/api/commons/upload', {
          method: 'POST',
          headers: {
            ...(headers.Authorization ? { Authorization: headers.Authorization } : {}),
          },
          body: formData,
          credentials: 'include',
        });
        const upJson = await upRes.json().catch(() => ({}));
        if (upRes.ok && (upJson.url || upJson.file?.url)) {
          uploadedFiles.push({
            url: String(upJson.url || upJson.file?.url),
            name: composerImageFile.name,
            mimeType: composerImageFile.type,
            size: composerImageFile.size,
          });
        } else if (composerImagePreview) {
          uploadedFiles.push({
            url: composerImagePreview,
            name: composerImageFile.name,
            mimeType: composerImageFile.type,
            size: composerImageFile.size,
          });
        }
      }

      const firstLine = trimmed.split('\n')[0]?.trim() || 'Profile Update';
      const postTitle =
        firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine || 'Profile Post';

      const createRes = await fetch('/api/posts', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          title: postTitle,
          description: trimmed || 'Shared an image',
          type: 'discussion',
          board: viewerProfile?.board || 'All Boards',
          classLevel: String(viewerProfile?.grade ?? '').trim() || 'All Classes',
          subject: 'General',
          tags: ['profile-post'],
          files: uploadedFiles,
          isAnonymous: false,
        }),
      });

      const createJson = await createRes.json().catch(() => ({}));
      if (!createRes.ok || createJson?.ok === false) {
        if (createRes.status === 429 && createJson?.quota) {
          applyServerQuota(createJson.quota);
          window.dispatchEvent(
            new CustomEvent('boardly:post-quota-updated', { detail: { uid: user.uid, quota: createJson.quota } })
          );
        }
        throw new Error(createJson?.error || 'Could not publish post.');
      }

      if (createJson?.quota) {
        applyServerQuota(createJson.quota);
        window.dispatchEvent(
          new CustomEvent('boardly:post-quota-updated', { detail: { uid: user.uid, quota: createJson.quota } })
        );
      } else {
        incrementLocalUsed();
      }

      const createdPost = createJson?.post
        ? normalizeServerPost(createJson.post)
        : normalizeServerPost({
            id: createJson?.id || `local_${Date.now()}`,
            authorId: user.uid,
            authorName: authorDisplayName,
            authorUsername,
            authorAvatar,
            authorFrame,
            authorProBadge,
            authorPlusBadge,
            title: postTitle,
            description: trimmed,
            type: 'discussion',
            files: uploadedFiles,
            likesCount: 0,
            commentsCount: 0,
            createdAt: Date.now(),
          });

      setPosts((prev) => {
        const alreadyPresent = prev.some((p) => p.id === createdPost.id);
        const next = [createdPost, ...prev.filter((p) => p.id !== createdPost.id)];
        const nextTotal = alreadyPresent ? Math.max(totalPostsCount, next.length) : Math.max(next.length, totalPostsCount + 1);
        setTotalPostsCount(nextTotal);
        onCountChange?.(nextTotal);
        return next;
      });
      window.dispatchEvent(
        new CustomEvent('boardly:posts-changed', {
          detail: { action: 'create', authorUid: user.uid, postId: createdPost.id },
        })
      );
      setComposerText('');
      clearComposerImage();
    } catch (err: any) {
      setComposerError(err?.message || 'Failed to publish post.');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleLike = async (post: ProfilePostItem) => {
    if (!user?.uid) return;
    const prevLiked = Boolean(post.likedByMe);
    const optimisticLiked = !prevLiked;
    const optimisticCount = Math.max(0, post.likesCount + (optimisticLiked ? 1 : -1));

    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, likedByMe: optimisticLiked, likesCount: optimisticCount }
          : p
      )
    );

    try {
      const headers = await getCommonsAuthHeaders();
      const res = await fetch(`/api/posts/${encodeURIComponent(post.id)}/like`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.likesCount === 'number') {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? {
                  ...p,
                  likedByMe: typeof data.liked === 'boolean' ? data.liked : optimisticLiked,
                  likesCount: data.likesCount,
                }
              : p
          )
        );
      }
    } catch {
      // keep optimistic update
    }
  };

  const handleToggleBookmark = async (post: ProfilePostItem) => {
    if (!user?.uid) return;
    const prevSaved = Boolean(post.bookmarkedByMe);
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, bookmarkedByMe: !prevSaved } : p))
    );

    try {
      const headers = await getCommonsAuthHeaders();
      await fetch(`/api/posts/${encodeURIComponent(post.id)}/bookmark`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      });
    } catch {
      // ignore
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!isOwnProfile) return;
    const previous = posts;
    const previousTotal = totalPostsCount;
    const next = posts.filter((p) => p.id !== postId);
    const nextTotal = Math.max(next.length, previousTotal - 1);
    setPosts(next);
    setTotalPostsCount(nextTotal);
    onCountChange?.(nextTotal);

    try {
      const headers = await getCommonsAuthHeaders();
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}`, {
        method: 'DELETE',
        headers,
        credentials: 'include',
      });
      if (!res.ok) {
        setPosts(previous);
        setTotalPostsCount(previousTotal);
        onCountChange?.(previousTotal);
      } else {
        window.dispatchEvent(
          new CustomEvent('boardly:posts-changed', {
            detail: { action: 'delete', authorUid: targetUid, postId },
          })
        );
      }
    } catch {
      setPosts(previous);
      setTotalPostsCount(previousTotal);
      onCountChange?.(previousTotal);
    }
  };

  const handleToggleCommentsDrawer = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    if (!commentsByPost[postId]) {
      setCommentsLoadingByPost((prev) => ({ ...prev, [postId]: true }));
      try {
        const list = await fetchCommonsComments(postId);
        setCommentsByPost((prev) => ({ ...prev, [postId]: Array.isArray(list) ? list : [] }));
      } catch {
        setCommentsByPost((prev) => ({ ...prev, [postId]: [] }));
      } finally {
        setCommentsLoadingByPost((prev) => ({ ...prev, [postId]: false }));
      }
    }
  };

  const handleSendComment = async (postId: string) => {
    const text = (commentDraftByPost[postId] || '').trim();
    if (!text || !user?.uid) return;
    setSubmittingCommentPostId(postId);
    try {
      const replyTarget = replyToByPost[postId] || null;
      const viewerDisplayName = getDisplayName({
        display_name: viewerProfile?.display_name ?? viewerProfile?.displayName,
        realName: viewerProfile?.realName ?? viewerProfile?.name ?? user.displayName,
        username: viewerProfile?.username,
      });
      const created = await createCommonsComment(postId, {
        text,
        parentId: replyTarget?.id || null,
        authorName: viewerDisplayName,
        authorUsername: viewerProfile?.username || null,
        authorRole: viewerProfile?.role || 'student',
        authorAvatar: viewerProfile?.photoURL || undefined,
        authorFrame: undefined,
        authorPlusBadge: null,
        authorProBadge: null,
      });
      if (created) {
        setCommentsByPost((prev) => ({
          ...prev,
          [postId]: [...(prev[postId] || []), created],
        }));
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p
          )
        );
        setCommentDraftByPost((prev) => ({ ...prev, [postId]: '' }));
        setReplyToByPost((prev) => ({ ...prev, [postId]: null }));
      }
    } catch {
      // ignore
    } finally {
      setSubmittingCommentPostId(null);
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    try {
      await deleteCommonsComment(postId, commentId);
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).filter((c) => c.id !== commentId),
      }));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, commentsCount: Math.max(0, p.commentsCount - 1) }
            : p
        )
      );
    } catch {
      // ignore
    }
  };

  const handleLikeComment = async (postId: string, commentId: string) => {
    try {
      const res = await toggleCommonsCommentLike(postId, commentId);
      if (!res) return;
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).map((c) =>
          c.id === commentId
            ? {
                ...c,
                likedByMe: res.liked ?? c.likedByMe,
                likesCount: res.likesCount ?? c.likesCount,
              }
            : c
        ),
      }));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (posts.length === 0) return;
    const unsubs: Array<() => void> = [];
    const initial: Record<string, number> = {};
    for (const p of posts) {
      if (!p.id) continue;
      const base = p.shareCount || 0;
      initial[p.id] = getPostShareSnapshot(p.id, base, user?.uid).shareCount;
      unsubs.push(
        subscribePostShare(p.id, base, user?.uid, ({ shareCount: next }) => {
          setShareCountsByPost((prev) => (prev[p.id] === next ? prev : { ...prev, [p.id]: next }));
        })
      );
    }
    setShareCountsByPost((prev) => ({ ...prev, ...initial }));
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [posts, user?.uid]);

  const handleSharePost = async (post: ProfilePostItem) => {
    const url = `${window.location.origin}/commons/post/${encodeURIComponent(post.id)}`;
    let didShare = false;
    try {
      if (navigator.share) {
        await navigator.share({
          title: decodeHtmlEntities(post.title || '') || `${authorDisplayName} on Boardly`,
          text: decodeHtmlEntities(post.description || '').slice(0, 120),
          url,
        });
        didShare = true;
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
    if (!didShare) {
      try {
        await navigator.clipboard.writeText(url);
        didShare = true;
        setShareToastPostId(post.id);
        setTimeout(() => {
          setShareToastPostId((curr) => (curr === post.id ? null : curr));
        }, 2000);
      } catch {
        // ignore
      }
    }
    if (didShare) {
      const baseCount = shareCountsByPost[post.id] ?? post.shareCount ?? 0;
      void recordPostShare(post.id, user?.uid, baseCount).then((res) => {
        setShareCountsByPost((prev) => ({ ...prev, [post.id]: res.shareCount }));
      });
    }
  };

  const shouldCollapsePost = (text: string) => {
    if (!text) return false;
    const lineCount = text.split('\n').length;
    return lineCount > 6 || text.length > 340;
  };

  return (
    <div className="space-y-4">
      {discussions ? <p className="text-sm text-[var(--text-muted)]">Comments on this profile’s posts. Select a thread to read replies.</p> : <>

      <div className="flex items-center justify-between px-1">
        <h3 className="text-[14px] font-medium text-[var(--text-muted)]">{t('profile.posts')}</h3>
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[12px] font-semibold font-inter-num ltr-nums text-[var(--text-muted)] bg-[var(--card)] border border-[var(--border)]">
          {loading || loadError ? '—' : totalPostsCount === 1
            ? t('profile.postSingleCount', { count: formatNumber(totalPostsCount) })
            : t('profile.postsCount', { count: formatNumber(totalPostsCount) })}
        </span>
      </div>

      {/* Composer (Only on own profile) */}
      {isOwnProfile && !isGuest && (
        <form
          onSubmit={handlePublishPost}
          className="rounded-[24px] bg-[var(--card)] border border-[var(--border)] shadow-[var(--settings-card-shadow)] p-4 transition-all"
        >
          <div className="flex items-start gap-3">
            <div className="shrink-0 pt-0.5">
              <BoardlyAvatar
                size={40}
                uid={targetUid}
                equippedAvatar={authorAvatar}
                equippedFrameId={authorFrame}
                alt={authorDisplayName}
              />
            </div>
            <div className="flex-1 min-w-0">
              <textarea
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder={t('profile.postPlaceholder')}
                className="w-full resize-none bg-transparent border-0 outline-none text-[15px] leading-relaxed text-[var(--text)] placeholder:text-[var(--text-muted)] text-start"
              />

              {composerImagePreview && (
                <div className="relative mt-2.5 inline-block rounded-2xl overflow-hidden border border-[var(--border)]">
                  <img
                    src={composerImagePreview}
                    alt={t('profile.attachmentPreview')}
                    className="max-h-48 w-auto object-cover rounded-2xl"
                  />
                  <button
                    type="button"
                    onClick={clearComposerImage}
                    aria-label={t('profile.removeImage')}
                    className="absolute top-2 end-2 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {postLimitReached && (
                <PostLimitBanner quota={quota} variant="modal" className="mt-2.5" />
              )}

              {composerError && !postLimitReached && (
                <p className="mt-1.5 text-[12px] font-medium text-[var(--danger)]">{composerError}</p>
              )}

              <div className="mt-3 pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleSelectImage}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={postLimitReached}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 min-h-[42px] px-3.5 rounded-full text-[13px] font-semibold text-[var(--text)] bg-[var(--bg)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] disabled:opacity-45 transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-[var(--accent)]" />
                    <span>{t('profile.attachImage')}</span>
                  </button>
                  {quotaReady && !postLimitReached && (
                    <PostLimitBanner quota={quota} variant="inline" />
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    publishing ||
                    postLimitReached ||
                    (!composerText.trim() && !composerImageFile)
                  }
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-full bg-[var(--accent)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-45 transition cursor-pointer"
                >
                  {publishing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t('commons.posting')}</span>
                    </>
                  ) : postLimitReached ? (
                    <span>{t('profile.limitReached')}</span>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5 rtl-mirror" />
                      <span>{t('commons.post')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      </>}
      {/* Posts Feed */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-[24px] bg-[var(--card)] border border-[var(--border)] p-4 animate-pulse space-y-3"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[var(--border)]" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-32 rounded bg-[var(--border)]" />
                  <div className="h-2.5 w-20 rounded bg-[var(--border)]/70" />
                </div>
              </div>
              <div className="h-12 w-full rounded-xl bg-[var(--bg)]" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="rounded-[24px] p-5 bg-[var(--card)] border border-[var(--border)] flex items-center justify-between gap-3">
          <p className="text-[13px] text-[var(--text-muted)]">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadUserPosts()}
            className="min-h-[38px] px-4 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[13px] font-semibold text-[var(--text)] inline-flex items-center gap-1.5 hover:bg-[var(--settings-row-hover)] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('common.retry')}</span>
          </button>
        </div>
      ) : discussions && matchingPosts.length === 0 ? (
        <p className="text-center p-5">No discussions yet.</p>
      ) : posts.length === 0 ? (
        <div className="rounded-[24px] p-7 text-center border border-dashed border-[var(--border)] bg-[var(--card)]">
          <p className="text-[15px] font-semibold text-[var(--text)]">{t('profile.noPostsTitle')}</p>
          <p className="text-[13px] mt-1 text-[var(--text-muted)]">
            {isOwnProfile
              ? t('profile.noPostsOwnDesc')
              : t('profile.noPostsOtherDesc', { name: authorDisplayName || 'This student' })}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {visiblePosts.map((post) => {
            if (discussions && openCommentsPostId!==post.id) return (
              <button key={post.id} type="button" onClick={()=>void handleToggleCommentsDrawer(post.id)}
                className="block w-full touch-manipulation text-start bg-[var(--card)] rounded-2xl border border-[var(--border)] p-4">
                <span className="line-clamp-2 break-words">{decodeHtmlEntities(post.title || post.description || 'Post')}</span>
                <span className="text-sm font-semibold text-[var(--accent)]">{post.commentsCount} {post.commentsCount===1?'comment':'comments'} →</span>
              </button>
            );
            const isCommentsOpen = openCommentsPostId === post.id;
            const postComments = commentsByPost[post.id] || [];
            const loadingComments = Boolean(commentsLoadingByPost[post.id]);
            const replyTarget = replyToByPost[post.id] || null;
            const imageAttachments = (post.files || []).filter(
              (f) =>
                f?.url &&
                ((f.mimeType || f.type || '').startsWith('image/') ||
                  /\.(png|jpe?g|gif|webp|avif)$/i.test(f.name || f.url || ''))
            );
            const fileAttachments = (post.files || []).filter(
              (f) =>
                (f?.url || f?.downloadUrl) &&
                !((f.mimeType || f.type || '').startsWith('image/') ||
                  /\.(png|jpe?g|gif|webp|avif)$/i.test(f.name || f.url || ''))
            );

            const trimmedTitle = decodeHtmlEntities((post.title || '').trim());
            const trimmedDesc = decodeHtmlEntities((post.description || '').trim());
            const titleWithoutEllipsis = trimmedTitle.replace(/(?:\.\.\.|…)+$/, '').trim();
            const showDistinctTitle =
              Boolean(trimmedTitle) &&
              Boolean(trimmedDesc) &&
              trimmedTitle !== trimmedDesc &&
              !trimmedDesc.startsWith(trimmedTitle) &&
              !(titleWithoutEllipsis.length >= 12 && trimmedDesc.startsWith(titleWithoutEllipsis));
            const displayTitle = trimmedTitle.replace(/^#{1,6}\s+/, '').trim();
            const bodyText = trimmedDesc || displayTitle;
            const isLong = shouldCollapsePost(bodyText);
            const isExpanded = Boolean(expandedPostIds[post.id]);
            const isAnonOwnPost = Boolean(post.isAnonymous && isOwnProfile);
            const anonVisibilityNote = (() => {
              const full = t('profile.anonOnlyYouSee');
              const prefix = `${t('commons.anonymous')} · `;
              return full.startsWith(prefix) ? full.slice(prefix.length) : full;
            })();
            const resolvedPostAuthor = isAnonOwnPost
              ? t('commons.anonymous')
              : getDisplayName({
                  display_name: post.authorName || authorDisplayName,
                  username: post.authorUsername || authorUsername,
                });
            const resolvedPostHandle = isAnonOwnPost
              ? null
              : getUsernameHandle({
                  username: post.authorUsername || authorUsername,
                });

            return (
              <article
                key={post.id}
                className={`rounded-[24px] bg-[var(--card)] shadow-[var(--settings-card-shadow)] p-4 sm:p-5 transition-all ${
                  isAnonOwnPost
                    ? 'border border-dashed border-[var(--accent)]/50'
                    : 'border border-[var(--border)]'
                }`}
              >
                {isAnonOwnPost && (
                  <div
                    data-testid="profile-anonymous-post-badge"
                    className="mb-3 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[var(--accent)]/10 border border-[var(--accent)]/25 text-[12px]"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
                      <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('commons.anonymous')}</span>
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)] text-end">
                      {anonVisibilityNote}
                    </span>
                  </div>
                )}

                {/* Post Author Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {isAnonOwnPost ? (
                      <div className="w-10 h-10 rounded-full bg-[var(--accent)]/10 border border-[var(--accent)]/30 flex items-center justify-center shrink-0 text-[var(--accent)]">
                        <EyeOff className="w-4 h-4" />
                      </div>
                    ) : (
                      <BoardlyAvatar
                        size={40}
                        uid={post.authorId || targetUid}
                        equippedAvatar={post.authorAvatar || authorAvatar}
                        equippedFrameId={post.authorFrame || authorFrame}
                        alt={resolvedPostAuthor}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[15px] font-semibold text-[var(--text)] truncate">
                          {resolvedPostAuthor}
                        </span>
                        {!isAnonOwnPost && (
                          <UserBadges
                            uid={post.authorId || targetUid}
                            size={18}
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                        {resolvedPostHandle && (
                          <span className="truncate ltr-nums">{resolvedPostHandle}</span>
                        )}
                        {resolvedPostHandle && <span>·</span>}
                        <span>{formatRelativeDate(post.createdAt)}</span>
                      </div>
                    </div>
                  </div>

                  {isOwnProfile && (
                    <button
                      type="button"
                      onClick={() => handleDeletePost(post.id)}
                      title={t('commons.deletePost')}
                      aria-label={t('commons.deletePost')}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Post Body */}
                <div className="mt-3 text-start">
                  {showDistinctTitle && displayTitle && (
                    <h4 className="text-[16px] font-semibold text-[var(--text)] leading-snug mb-1.5">
                      <CommonsMathText text={displayTitle} />
                    </h4>
                  )}
                  <div
                    className={`text-[15px] leading-[1.55] break-words text-[var(--text)] ${
                      isLong && !isExpanded ? 'line-clamp-6' : ''
                    }`}
                  >
                    <CommonsMarkdown text={bodyText} />
                  </div>
                  {isLong && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPostIds((prev) => ({
                          ...prev,
                          [post.id]: !prev[post.id],
                        }))
                      }
                      className="mt-1.5 text-[13px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {isExpanded ? t('common.showLess') : t('common.showMore')}
                    </button>
                  )}
                </div>

                {/* Image Attachments */}
                {imageAttachments.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2 rounded-2xl overflow-hidden">
                    {imageAttachments.map((img, i) => (
                      <img
                        key={`${post.id}_img_${i}`}
                        src={img.url}
                        alt={img.name || 'Post attachment'}
                        loading="lazy"
                        decoding="async"
                        className="w-full max-h-80 object-cover rounded-2xl border border-[var(--border)]"
                      />
                    ))}
                  </div>
                )}

                {/* Non-Image File Attachments */}
                {fileAttachments.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {fileAttachments.map((file, i) => (
                      <a
                        key={`${post.id}_file_${i}`}
                        href={file.downloadUrl || file.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)] text-[13px] font-medium text-[var(--text)] hover:bg-[var(--settings-row-hover)] transition-colors"
                      >
                        <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{file.name || t('profile.attachedFile')}</span>
                      </a>
                    ))}
                  </div>
                )}

                {/* Action Row with custom Boardly icons & subject-themed animations */}
                <div className="mt-2.5">
                  <FeedActionRow
                    subject={detectPostSubject({
                      subject: post.subject,
                      title: post.title,
                      description: post.description,
                      tags: post.tags,
                    })}
                    likesCount={post.likesCount}
                    commentsCount={post.commentsCount}
                    sharesCount={
                      shareCountsByPost[post.id] ??
                      getPostShareSnapshot(post.id, post.shareCount || 0, user?.uid).shareCount
                    }
                    isLiked={Boolean(post.likedByMe)}
                    isSaved={Boolean(post.bookmarkedByMe)}
                    copied={shareToastPostId === post.id}
                    likeLabel={t('commons.like')}
                    commentLabel={t('commons.comment')}
                    shareLabel={t('common.share')}
                    copiedLabel={t('common.copied')}
                    saveLabel={t('commons.savePost')}
                    savedLabel={t('commons.bookmarked')}
                    formatCount={formatNumber}
                    onLike={() => handleToggleLike(post)}
                    onComment={() => handleToggleCommentsDrawer(post.id)}
                    onShare={() => handleSharePost(post)}
                    onSave={() => handleToggleBookmark(post)}
                  />
                </div>

                {/* Inline Comments Drawer */}
                {isCommentsOpen && (
                  <div className="mt-3 pt-3 border-t border-[var(--border)] space-y-3">
                    {loadingComments ? (
                      <div className="py-3 flex items-center justify-center gap-2 text-[12px] text-[var(--text-muted)]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('commons.loadingComments')}</span>
                      </div>
                    ) : postComments.length === 0 ? (
                      <p className="text-[12px] py-2 text-center text-[var(--text-muted)]">
                        {t('commons.noComments')}
                      </p>
                    ) : (
                      <div className="space-y-2.5 max-h-64 overflow-y-auto pe-1">
                        {postComments.map((c) => {
                          const cDisplay = getDisplayName({
                            display_name: c.authorName,
                            username: c.authorUsername,
                          });
                          const cHandle = getUsernameHandle({ username: c.authorUsername });
                          return (
                            <div
                              key={c.id}
                              className={`rounded-2xl p-3 text-[12px] bg-[var(--bg)] border border-[var(--border)] ${
                                c.parentId ? 'ms-5' : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                  <span className="font-semibold text-[var(--text)] truncate">
                                    {cDisplay}
                                  </span>
                                  <UserBadges
                                    uid={c.authorId}
                                    size={18}
                                  />
                                  {cHandle && (
                                    <span className="text-[11px] text-[var(--text-muted)] truncate ltr-nums">
                                      {cHandle}
                                    </span>
                                  )}
                                  <span className="text-[11px] text-[var(--text-muted)]">
                                    {formatRelativeDate(
                                      typeof c.createdAt === 'number' ? c.createdAt : Date.now()
                                    )}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleLikeComment(post.id, c.id)}
                                    className={`inline-flex items-center gap-1 text-[11px] cursor-pointer ${
                                      c.likedByMe ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                                    }`}
                                  >
                                    <Heart
                                      className={`w-3 h-3 ${c.likedByMe ? 'fill-current' : ''}`}
                                    />
                                    {(c.likesCount ?? 0) > 0 && (
                                      <span className="font-inter-num ltr-nums">{formatNumber(c.likesCount ?? 0)}</span>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReplyToByPost((prev) => ({
                                        ...prev,
                                        [post.id]: { id: c.id, authorName: cDisplay },
                                      }))
                                    }
                                    className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                                  >
                                    {t('commons.reply')}
                                  </button>
                                  {(c.authorId === user?.uid || isOwnProfile) && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteComment(post.id, c.id)}
                                      className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                                      aria-label={t('common.delete')}
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="mt-1 leading-relaxed text-[var(--text)] break-words text-start whitespace-pre-wrap">
                                <CommonsMathText text={decodeHtmlEntities(c.text)} />
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Add Comment Input */}
                    {user?.uid && !isGuest && (
                      <div className="space-y-1.5">
                        {replyTarget && (
                          <div className="flex items-center justify-between text-[11px] px-2.5 py-1 rounded-lg bg-[var(--bg)] text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1">
                              <CornerDownRight className="w-3 h-3 rtl-mirror" />
                              {t('profile.replyingTo', {
                                name: replyTarget.authorName || 'Student',
                              })}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setReplyToByPost((prev) => ({ ...prev, [post.id]: null }))
                              }
                              className="hover:underline cursor-pointer"
                            >
                              {t('common.cancel')}
                            </button>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={commentDraftByPost[post.id] || ''}
                            onChange={(e) =>
                              setCommentDraftByPost((prev) => ({
                                ...prev,
                                [post.id]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleSendComment(post.id);
                              }
                            }}
                            placeholder={
                              replyTarget
                                ? t('profile.replyToPlaceholder', {
                                    name: replyTarget.authorName || 'Student',
                                  })
                                : t('commons.writeComment')
                            }
                            className="flex-1 min-h-[42px] px-3.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none text-start"
                          />
                          <button
                            type="button"
                            disabled={
                              submittingCommentPostId === post.id ||
                              !(commentDraftByPost[post.id] || '').trim()
                            }
                            onClick={() => void handleSendComment(post.id)}
                            className="min-h-[42px] px-4 rounded-full bg-[var(--accent)] text-white text-[13px] font-semibold disabled:opacity-40 cursor-pointer"
                          >
                            {submittingCommentPostId === post.id ? '...' : t('commons.reply')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
          {hasMoreVisiblePosts && (
            <button
              type="button"
              className="min-h-[44px] w-full touch-manipulation rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--text)]"
              onClick={() => setVisibleCounts((counts) => ({
                ...counts, [activeFeed]: counts[activeFeed] + PROFILE_POST_BATCH,
              }))}
            >
              {t('common.loadMore')}
            </button>
          )}
        </div>
      )}
    </div>
  );
});
