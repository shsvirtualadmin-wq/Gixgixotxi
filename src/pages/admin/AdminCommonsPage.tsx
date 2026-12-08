import { useState, useEffect, useCallback } from 'react';
import { getBearerToken } from '@/lib/api';
import { Eye, EyeOff, Trash2, Ban, CheckCircle2, RefreshCw, Lock } from 'lucide-react';
import { normalizeCloudflarePost } from '@/services/commonsService';
import type { CommonsPost, CommonsReport } from '@/types/commons';
import { useAuth } from '@/contexts/AuthContext';
import { RequestAccessSheet } from '@/components/admin/RequestAccessSheet';
import {
  AdminButton,
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorRetryCard,
  AdminPageHeader,
  AdminStatGrid,
  Pill,
  SkeletonListRows,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';
import type { PermissionKey } from '@/constants/permissions';

export function AdminCommonsPage() {
  const { hasPermission } = useAuth();
  const { showToast } = useAdminTheme();
  const canBanAuthor = hasPermission('users.suspend');
  const [flaggedPosts, setFlaggedPosts] = useState<CommonsPost[]>([]);
  const [, setReports] = useState<CommonsReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [accessRequestTarget, setAccessRequestTarget] = useState<{
    permission: PermissionKey;
    targetId?: string;
    targetLabel?: string;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'delete' | 'ban';
    post: CommonsPost;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const getAdminHeaders = useCallback(async () => {
    const token = await getBearerToken(false);
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, []);

  const loadModerationQueue = useCallback(async () => {
    setLoading(true);
    setQueueError(null);
    setActionNotice(null);
    try {
      const headers = await getAdminHeaders();
      const resp = await fetch('/api/posts/moderation/queue', { headers });
      if (resp.status === 404) {
        setFlaggedPosts([]);
        setReports([]);
        window.dispatchEvent(
          new CustomEvent('boardly:moderation-updated', { detail: { count: 0 } })
        );
        return;
      }
      const data = await resp.json().catch(() => ({}));

      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'Could not load moderation queue.');
      }

      const posts: CommonsPost[] = Array.isArray(data.flaggedPosts)
        ? data.flaggedPosts.map((p: any) => normalizeCloudflarePost(p))
        : [];
      const reps: CommonsReport[] = Array.isArray(data.reports) ? data.reports : [];

      setFlaggedPosts(posts);
      setReports(reps);
      window.dispatchEvent(
        new CustomEvent('boardly:moderation-updated', {
          detail: { count: Math.max(posts.length, reps.length) },
        })
      );
    } catch (err: any) {
      console.error('[AdminCommonsPage] load error:', err);
      setQueueError(err?.message || 'Could not load moderation queue.');
    } finally {
      setLoading(false);
    }
  }, [getAdminHeaders]);

  useEffect(() => {
    void loadModerationQueue();
  }, [loadModerationQueue]);

  const handleToggleHide = async (post: CommonsPost) => {
    setBusyPostId(post.id);
    try {
      const nextHide = !post.isHidden;
      const headers = await getAdminHeaders();
      const resp = await fetch(`/api/posts/${encodeURIComponent(post.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ isHidden: nextHide }),
      });
      if (!resp.ok) {
        throw new Error('Failed to update post visibility');
      }
      setFlaggedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, isHidden: nextHide } : p))
      );
      const msg = nextHide ? 'Post hidden from public feed' : 'Post restored to public feed';
      setActionNotice(msg);
      showToast(msg);
    } catch (err: any) {
      setActionNotice(`Failed to toggle hide: ${err.message}`);
    } finally {
      setBusyPostId(null);
    }
  };

  const handleDeletePost = (post: CommonsPost) => {
    setConfirmAction({ kind: 'delete', post });
  };

  const executeDeletePost = async (post: CommonsPost) => {
    setConfirmBusy(true);
    try {
      const headers = await getAdminHeaders();
      const resp = await fetch(`/api/posts/${encodeURIComponent(post.id)}`, {
        method: 'DELETE',
        headers,
      });
      if (!resp.ok) {
        throw new Error('Delete request failed');
      }
      setFlaggedPosts((prev) => prev.filter((p) => p.id !== post.id));
      window.dispatchEvent(new CustomEvent('boardly:moderation-updated'));
      const msg = 'Post permanently deleted';
      setActionNotice(msg);
      showToast(msg);
    } catch (err: any) {
      setActionNotice(`Delete failed: ${err.message}`);
    } finally {
      setConfirmBusy(false);
      setConfirmAction(null);
    }
  };

  const handleBanAuthor = (post: CommonsPost) => {
    if (!hasPermission('users.suspend', post.id)) {
      setAccessRequestTarget({
        permission: 'users.suspend',
        targetId: post.id,
        targetLabel: `Author of "${post.title}"`,
      });
      return;
    }
    setConfirmAction({ kind: 'ban', post });
  };

  const executeBanAuthor = async (post: CommonsPost) => {
    setConfirmBusy(true);
    try {
      const authorUid = (post as any).realAuthorUid || post.authorUid;
      const headers = await getAdminHeaders();
      const resp = await fetch('/api/posts/moderation/ban', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          postId: post.id,
          targetUid: authorUid,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'Could not ban author');
      }
      const msg = `Banned author of "${post.title}"`;
      setActionNotice(msg);
      showToast(msg);
    } catch (err: any) {
      setActionNotice(`Ban failed: ${err.message}`);
    } finally {
      setConfirmBusy(false);
      setConfirmAction(null);
    }
  };

  const hiddenCount = flaggedPosts.filter((p) => p.isHidden).length;
  const openCount = flaggedPosts.length - hiddenCount;

  return (
    <section data-admin-page="commons" className="sa-pg">
      <AdminPageHeader
        title="Commons"
        subtitle="Moderate flagged posts, auto-hidden threads, and repeat authors."
        actions={
          <AdminButton
            variant="secondary"
            onClick={() => void loadModerationQueue()}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </AdminButton>
        }
      />

      <AdminStatGrid
        items={[
          { label: 'Flagged', value: loading ? '—' : flaggedPosts.length },
          { label: 'Open', value: loading ? '—' : openCount, tone: 'warning' },
          { label: 'Hidden', value: loading ? '—' : hiddenCount },
        ]}
      />

      {actionNotice && (
        <div className="ag-flat-card px-4 py-3 text-[13px] font-medium text-[var(--sa-ink)]">
          {actionNotice}
        </div>
      )}

      {queueError ? (
        <AdminErrorRetryCard
          title="Could not load moderation queue"
          message={queueError}
          onRetry={() => void loadModerationQueue()}
          retrying={loading}
        />
      ) : loading ? (
        <SkeletonListRows count={4} />
      ) : flaggedPosts.length === 0 ? (
        <AdminEmptyState
          icon={<CheckCircle2 size={24} className="text-[var(--sa-ok)]" />}
          title="Moderation queue clear"
          description="No flagged or reported posts requiring action at this time."
        />
      ) : (
        <div style={{ ['--sa-k' as string]: 2 }}>
          <div className="sa-th">
            <span>Post</span>
            <span>Flags</span>
            <span>Status</span>
            <span />
          </div>

          {flaggedPosts.map((post) => {
            const isBusy = busyPostId === post.id;
            const canBanThis = canBanAuthor || hasPermission('users.suspend', post.id);
            return (
              <div key={post.id} className="sa-row">
                <div className="sa-nm">
                  <span className="sa-av" aria-hidden="true">
                    {(post.title?.[0] || 'P').toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold text-[var(--sa-ink)] truncate">
                      {post.title}
                    </div>
                    <p className="text-[12px] text-[var(--sa-mu)] line-clamp-1 m-0">
                      {post.description || `${post.subject} · ${post.authorName}`}
                    </p>
                    <div className="text-[11px] text-[var(--sa-mu)] mt-0.5 truncate">
                      {post.subject} · {post.target} · {post.authorName} (
                      {post.isAnonymous ? 'Anonymous' : 'Public'})
                    </div>
                  </div>
                </div>

                <div className="sa-c" data-l="Flags">
                  <span className="font-semibold text-[var(--sa-ink)] ag-tabular">
                    {post.reportCount}
                  </span>
                </div>

                <div className="sa-c" data-l="Status">
                  <Pill tone={post.isHidden ? 'danger' : 'warning'}>
                    {post.isHidden ? 'Hidden' : 'Open'}
                  </Pill>
                </div>

                <div className="sa-acs">
                  <AdminButton
                    variant={post.isHidden ? 'primary' : 'secondary'}
                    disabled={isBusy}
                    onClick={() => void handleToggleHide(post)}
                  >
                    {post.isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                    <span>{post.isHidden ? 'Unhide' : 'Hide'}</span>
                  </AdminButton>

                  <AdminButton
                    variant="secondary"
                    onClick={() => handleBanAuthor(post)}
                    title={
                      canBanThis
                        ? 'Ban author from posting'
                        : 'Requires Super Admin approval (users.suspend)'
                    }
                  >
                    {canBanThis ? <Ban size={14} /> : <Lock size={13} />}
                    <span>Ban</span>
                  </AdminButton>

                  <AdminButton
                    variant="danger"
                    onClick={() => handleDeletePost(post)}
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </AdminButton>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AdminConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => !confirmBusy && setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === 'delete') {
            void executeDeletePost(confirmAction.post);
          } else {
            void executeBanAuthor(confirmAction.post);
          }
        }}
        title={
          confirmAction?.kind === 'delete'
            ? 'Permanently delete post?'
            : 'Ban author from Boardly Commons?'
        }
        description={
          confirmAction?.kind === 'delete'
            ? `Are you sure you want to permanently delete "${confirmAction.post.title}"? This cannot be undone.`
            : confirmAction
              ? `Ban author of "${confirmAction.post.title}" from publishing in Boardly Commons?`
              : undefined
        }
        confirmLabel={confirmAction?.kind === 'delete' ? 'Delete post' : 'Ban author'}
        busy={confirmBusy}
        danger
      />

      {accessRequestTarget && (
        <RequestAccessSheet
          open={Boolean(accessRequestTarget)}
          onClose={() => setAccessRequestTarget(null)}
          permission={accessRequestTarget.permission}
          targetId={accessRequestTarget.targetId}
          targetLabel={accessRequestTarget.targetLabel}
        />
      )}
    </section>
  );
}
