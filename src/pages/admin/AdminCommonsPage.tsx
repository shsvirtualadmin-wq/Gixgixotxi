import { useState, useEffect, useCallback } from 'react';
import { getBearerToken } from '@/lib/api';
import { Shield, AlertTriangle, Eye, EyeOff, Trash2, Ban, CheckCircle2, RefreshCw, Lock } from 'lucide-react';
import { normalizeCloudflarePost } from '@/services/commonsService';
import type { CommonsPost, CommonsReport } from '@/types/commons';
import { LineLoader } from '@/components/ui/LineLoader';
import { useAuth } from '@/contexts/AuthContext';
import { RequestAccessSheet } from '@/components/admin/RequestAccessSheet';
import { AdminConfirmDialog } from '@/components/admin/AdminGlassPrimitives';
import type { AdminPermissionKey } from '@/constants/permissions';

export function AdminCommonsPage() {
  const { hasPermission, isSuperAdmin } = useAuth();
  const canBanAuthor = hasPermission('users.suspend');
  const [flaggedPosts, setFlaggedPosts] = useState<CommonsPost[]>([]);
  const [, setReports] = useState<CommonsReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [accessRequestTarget, setAccessRequestTarget] = useState<{
    permission: AdminPermissionKey;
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
      setActionNotice(`Post ${nextHide ? 'hidden from public feed' : 'unhidden successfully'}.`);
    } catch (err: any) {
      setActionNotice(`Failed to toggle hide: ${err.message}`);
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
      setActionNotice('Post permanently deleted from Cloudflare D1.');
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

      setActionNotice(`Author of "${post.title}" has been banned from posting.`);
    } catch (err: any) {
      setActionNotice(`Ban failed: ${err.message}`);
    } finally {
      setConfirmBusy(false);
      setConfirmAction(null);
    }
  };

  return (
    <div data-admin-page="commons" className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 text-[var(--accent-text)] font-mono text-xs uppercase">
            <Shield size={16} />
            <span>{isSuperAdmin ? 'Superadmin Moderation Queue' : 'Admin Moderation Queue'}</span>
          </div>
          <h1 className="text-2xl font-bold font-mono tracking-tight text-[var(--text-primary)] mt-1">
            COMMONS MODERATION
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Review reported study posts, manage auto-hidden content, and delete inappropriate posts.
          </p>
        </div>

        <button
          onClick={loadModerationQueue}
          disabled={loading}
          className="flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <RefreshCw size={14} />
          <span>Refresh</span>
        </button>
      </div>

      {queueError && (
        <div className="p-4 rounded-2xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger)] flex items-center justify-between gap-3">
          <span>{queueError}</span>
          <button
            type="button"
            onClick={loadModerationQueue}
            className="px-3.5 py-1.5 rounded-xl bg-[var(--accent)] text-white font-bold hover:bg-[var(--accent-hover)] transition-colors cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {actionNotice && (
        <div className="p-3 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] text-xs text-[var(--text-primary)]">
          {actionNotice}
        </div>
      )}

      {/* Flagged Items */}
      <div className="space-y-4">
        <h2 className="text-sm font-bold text-[var(--text-primary)] font-mono flex items-center gap-2">
          <AlertTriangle size={16} className="text-[var(--warning)]" />
          <span>FLAGGED POSTS ({flaggedPosts.length})</span>
        </h2>

        {loading ? (
          <div className="p-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            <LineLoader context="admin" message="Loading flagged posts..." />
          </div>
        ) : flaggedPosts.length === 0 ? (
          <div className="p-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-center space-y-2">
            <CheckCircle2 size={28} className="mx-auto text-[var(--success)]" />
            <p className="text-xs font-semibold text-[var(--text-primary)]">Moderation Queue Clear</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              No flagged or reported posts requiring action at this time.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {flaggedPosts.map((post) => (
              <div
                key={post.id}
                className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-[var(--text-primary)]">{post.title}</span>
                      {post.isHidden && (
                        <span className="text-[10px] font-mono bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger)] px-1.5 py-0.5 rounded">
                          HIDDEN
                        </span>
                      )}
                      <span className="text-[10px] font-mono bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] px-1.5 py-0.5 rounded">
                        {post.reportCount} Reports
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">
                      {post.description}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] mt-2 font-mono">
                      <span>Subject: {post.subject}</span>
                      <span>·</span>
                      <span>Category: {post.target}</span>
                      <span>·</span>
                      <span>Author: {post.authorName} ({post.isAnonymous ? 'Anonymous' : 'Public'})</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleToggleHide(post)}
                      className="p-2 rounded-lg bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text-primary)] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                      title={post.isHidden ? 'Unhide post' : 'Hide post'}
                    >
                      {post.isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                      <span>{post.isHidden ? 'Unhide' : 'Hide'}</span>
                    </button>
                    <button
                      onClick={() => handleBanAuthor(post)}
                      className="p-2 rounded-lg bg-[var(--warning-bg)] hover:opacity-90 text-[var(--warning)] border border-[var(--warning-border)] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                      title={
                        canBanAuthor || hasPermission('users.suspend', post.id)
                          ? 'Ban author from posting'
                          : 'Requires Super Admin approval (users.suspend)'
                      }
                    >
                      {canBanAuthor || hasPermission('users.suspend', post.id) ? (
                        <Ban size={14} />
                      ) : (
                        <Lock size={13} />
                      )}
                      <span>Ban</span>
                    </button>
                    <button
                      onClick={() => handleDeletePost(post)}
                      className="p-2 rounded-lg bg-[var(--danger-bg)] hover:opacity-90 text-[var(--danger)] border border-[var(--danger-border)] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                      title="Permanently delete post"
                    >
                      <Trash2 size={14} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
    </div>
  );
}
