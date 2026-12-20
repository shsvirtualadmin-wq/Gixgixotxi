import {Notebook} from '@/components/settings/customize/StudyKit';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bookmark,
  BookOpen,
  ExternalLink,
  MessageSquare,
  Search,
  Sigma,
  ThumbsUp,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageMeta } from '@/components/ui/PageMeta';
import { MathText } from '@/components/ui/MathText';
import { AdSlot } from '@/components/AdSlot';
import {
  fetchBookmarkedFormulas,
  toggleFormulaBookmark,
} from '@/services/formulaVaultService';
import type { D1FormulaItemRow } from '@/constants/formulaVaultSeed';
import { fetchUserSavedPosts, toggleSavePost } from '@/services/commonsService';
import type { CommonsPost } from '@/types/commons';
import { buildEntitySlug, maskPublicUserText } from '@/utils/privacy';
import { stripMarkdown } from '@/utils/stripMarkdown';
import { bookmarkRefreshMessage, mergeBookmarkRefresh, type BookmarkListState } from '@/utils/bookmarkRefresh';

type BookmarkTab = 'all' | 'formulas' | 'posts';

type BookmarkedFormulaItem = D1FormulaItemRow & {
  chapter_title?: string;
  chapter_no?: number;
  category_name?: string;
};

function formatRelativeDate(value: unknown): string {
  if (!value) return '';
  let ts = 0;
  if (typeof value === 'number') {
    ts = value < 1e12 ? value * 1000 : value;
  } else if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) ts = parsed;
  } else if (typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    ts = (value as { toMillis: () => number }).toMillis();
  }
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(ts).toLocaleDateString('en-PK', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function parseBookmarkTab(raw: string | null): BookmarkTab {
  if (raw === 'formulas' || raw === 'posts') return raw;
  return 'all';
}

export const BookmarksPage: React.FC = () => {
  const { user, isGuest } = useAuth();
  // Reset account-owned bookmark state before a new account can render it.
  return <AccountBookmarks key={`${isGuest ? 'guest' : 'account'}:${user?.uid ?? ''}`} />;
};

const AccountBookmarks: React.FC = () => {
  const { user, isGuest, authStatus } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTabState] = useState<BookmarkTab>(() =>
    parseBookmarkTab(searchParams.get('tab'))
  );
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const nextTab = parseBookmarkTab(searchParams.get('tab'));
    setActiveTabState((prev) => (prev === nextTab ? prev : nextTab));
  }, [searchParams]);

  const setActiveTab = useCallback(
    (tab: BookmarkTab) => {
      setActiveTabState(tab);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (tab === 'all') {
            next.delete('tab');
          } else {
            next.set('tab', tab);
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  const [formulaList, setFormulaList] = useState<BookmarkListState<BookmarkedFormulaItem>>({ items: [], unavailable: false });
  const [postList, setPostList] = useState<BookmarkListState<CommonsPost>>({ items: [], unavailable: false });
  const formulas = formulaList.items;
  const posts = postList.items;
  const loadWarning = bookmarkRefreshMessage(formulaList.unavailable, postList.unavailable);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removingIds, setRemovingIds] = useState<Record<string, boolean>>({});
  const refreshInFlight = useRef(false);
  const removalLocks = useRef(new Set<string>());

  const loadBookmarks = useCallback(
    async (isManualRefresh = false) => {
      if (!user?.uid || isGuest) {
        setFormulaList({ items: [], unavailable: false });
        setPostList({ items: [], unavailable: false });
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (refreshInFlight.current || removalLocks.current.size > 0) return;
      refreshInFlight.current = true;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const [formulaResult, postResult] = await Promise.allSettled([
          fetchBookmarkedFormulas(),
          fetchUserSavedPosts(user.uid),
        ]);

        setFormulaList((before) => mergeBookmarkRefresh(before, formulaResult));
        setPostList((before) => mergeBookmarkRefresh(before, postResult));
      } finally {
        refreshInFlight.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.uid, isGuest]
  );

  useEffect(() => {
    if (authStatus === 'loading') return;
    void loadBookmarks(false);
  }, [authStatus, loadBookmarks]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredFormulas = useMemo(() => {
    if (!normalizedQuery) return formulas;
    return formulas.filter((f) => {
      const hay = [
        f.title,
        f.formula_no,
        f.plain_text,
        f.formula_latex,
        f.note,
        f.category_name,
        f.chapter_title,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [formulas, normalizedQuery]);

  const filteredPosts = useMemo(() => {
    if (!normalizedQuery) return posts;
    return posts.filter((p) => {
      const hay = [
        p.title,
        p.description,
        p.subject,
        p.authorName,
        p.authorUsername,
        ...(Array.isArray(p.tags) ? p.tags : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [posts, normalizedQuery]);

  const totalCount = filteredFormulas.length + filteredPosts.length;
  const otherMatches = activeTab === 'posts' ? filteredFormulas.length : activeTab === 'formulas' ? filteredPosts.length : 0;
  const category = activeTab === 'all' ? 'bookmarks' : activeTab;
  const visibleFormulas = activeTab === 'posts' ? [] : filteredFormulas;
  const visiblePosts = activeTab === 'formulas' ? [] : filteredPosts;
  const visibleCount = visibleFormulas.length + visiblePosts.length;

  const removeBookmark = async (key: string, remove: () => Promise<void>, message: string) => {
    if (!user?.uid || loading || refreshInFlight.current || removalLocks.current.has(key)) return;
    removalLocks.current.add(key);
    setRemovingIds((s) => ({ ...s, [key]: true }));
    setError(null);
    try {
      await remove();
    } catch {
      setError(message);
    } finally {
      removalLocks.current.delete(key);
      setRemovingIds((s) => {
        const next = { ...s };
        delete next[key];
        return next;
      });
    }
  };

  const handleRemoveFormula = (formulaId: string) =>
    removeBookmark(`f:${formulaId}`, async () => {
      const result = await toggleFormulaBookmark(formulaId);
      if (result.bookmarked) throw new Error('Bookmark still saved');
      setFormulaList((list) => ({ ...list, items: list.items.filter((item) => item.id !== formulaId) }));
    }, 'Could not remove formula bookmark. Please try again.');

  const handleRemovePost = (postId: string) => {
    const userId = user?.uid;
    if (!userId) return;
    return removeBookmark(`p:${postId}`, async () => {
      const result = await toggleSavePost(postId, userId);
      if (result.saved) throw new Error('Post still saved');
      setPostList((list) => ({ ...list, items: list.items.filter((item) => item.id !== postId) }));
    }, 'Could not remove saved post. Please try again.');
  };

  const visibleListUnavailable =
    (activeTab !== 'posts' && formulaList.unavailable) ||
    (activeTab !== 'formulas' && postList.unavailable);

  return (
    <div className="saved-library w-full pb-10 space-y-6">
      <PageMeta
        title="Bookmarks — Boardly"
        description="Access your saved Formula Vault sheets and bookmarked Boardly Commons posts in one place."
        canonicalPath="/bookmarks"
        noindex={true}
      />

      <Notebook uid={user?.uid}/>
      {/* Header */}
      <div className="rounded-3xl bg-[var(--card)] border border-[var(--border)] p-3 sm:p-6">
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Bookmark size={21} />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="font-heading text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight">
                Bookmarks
              </h1>
              <p role="status" className="text-sm text-[var(--muted)] mt-0.5">
                {loading || isGuest || visibleListUnavailable ? 'Saved formulas and Commons posts.'
                  : normalizedQuery ? `${visibleCount} ${visibleCount === 1 ? 'match' : 'matches'} in ${activeTab === 'all' ? 'all bookmarks' : category}`
                  : `${visibleCount} saved ${visibleCount === 1 ? category.slice(0, -1) : category}`}
              </p>
            </div>
          </div>

        </div>

        {/* Tabs & Search */}
        {!isGuest && (
          <div className="mt-5 pt-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
            <div className="relative isolate grid grid-cols-3 p-1 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] w-full lg:w-auto lg:flex-1 lg:min-w-[320px]">
              <span aria-hidden="true"
                className="absolute inset-y-1 left-1 z-0 rounded-xl bg-[var(--accent)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out"
                style={{ width: 'calc((100% - 0.5rem) / 3)', transform: `translateX(${activeTab === 'all' ? 0 : activeTab === 'formulas' ? 100 : 200}%)` }}
              />
              {(
                [
                  { id: 'all', label: 'All', count: loading || loadWarning ? '—' : totalCount },
                  { id: 'formulas', label: 'Formulas', count: loading || formulaList.unavailable ? '—' : filteredFormulas.length },
                  { id: 'posts', label: 'Posts', count: loading || postList.unavailable ? '—' : filteredPosts.length },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative z-10 min-w-0 min-h-11 py-1 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex flex-col sm:flex-row justify-center items-center gap-0.5 sm:gap-1 ${
                      active
                        ? 'text-white'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded-md ${
                        active ? 'bg-white/20 text-white' : 'bg-[var(--card)] text-[var(--muted)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-64">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search bookmarks…"
                aria-label="Search bookmarks"
                className="w-full min-h-11 pl-9 pr-16 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]/60 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 -translate-y-1/2 grid place-items-center w-16 h-11 rounded-lg text-xs font-semibold text-[var(--accent-text)] hover:text-[var(--text)] cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {loadWarning && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] px-4 py-3 text-sm text-[var(--text)]">
          <p role="status">{loadWarning}</p>
          <button
            type="button"
            onClick={() => void loadBookmarks(true)}
            disabled={refreshing || loading || Object.keys(removingIds).length > 0}
            className="min-h-11 rounded-xl px-4 border border-[var(--border)] text-xs font-semibold disabled:opacity-50"
          >
            {refreshing ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-sm text-[var(--danger)] flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Guest prompt */}
      {isGuest ? (
        <div className="rounded-3xl bg-[var(--card)] border border-[var(--border)] p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--accent-text)] flex items-center justify-center mx-auto">
            <UserPlus size={24} />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-heading text-xl font-bold text-[var(--text)]">
              Create an account to save bookmarks
            </h2>
            <p className="text-sm text-[var(--muted)]">
              Bookmarks sync across devices for registered accounts so your saved formulas and
              Commons posts stay with you.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              to="/signup"
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              Create free account
            </Link>
            <Link
              to="/dashboard/formulas"
              className="px-5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm font-semibold text-[var(--text)] hover:border-[var(--accent)]/50 transition-colors"
            >
              Browse Formula Vault
            </Link>
          </div>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3 animate-pulse"
            >
              <div className="h-4 w-28 rounded bg-[var(--surface-2)]" />
              <div className="h-5 w-3/4 rounded bg-[var(--surface-2)]" />
              <div className="h-14 w-full rounded-xl bg-[var(--surface-2)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--surface-2)]" />
            </div>
          ))}
        </div>
      ) : visibleCount === 0 ? (
        <div className="rounded-3xl bg-[var(--card)] border border-[var(--border)] p-8 sm:p-10 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--muted)] flex items-center justify-center mx-auto">
            <Bookmark size={24} />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-heading text-xl font-bold text-[var(--text)]">
              {visibleListUnavailable ? 'Bookmarks could not be checked' : normalizedQuery ? 'No matching bookmarks' : `No saved ${category} yet`}
            </h2>
            <p className="text-sm text-[var(--muted)]">
              {visibleListUnavailable
                ? 'Try again to check your saved items.'
                : normalizedQuery
                ? `No saved ${category} matched "${searchQuery.trim()}".`
                : 'Bookmark high-yield formulas in the Formula Vault or save helpful study notes in Boardly Commons to find them quickly here.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {otherMatches > 0 && (
              <button type="button" onClick={() => setActiveTab('all')}
                className="min-h-11 rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-[var(--accent-text)]">
                Show {otherMatches} saved {activeTab === 'posts' ? 'formula' : 'post'}{otherMatches === 1 ? '' : 's'}
              </button>
            )}
            {normalizedQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
              >
                Clear search
              </button>
            ) : (
              <>
                <Link
                  to="/dashboard/formulas"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  <Sigma size={16} />
                  <span>Explore Formula Vault</span>
                </Link>
                <Link
                  to="/dashboard/commons"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm font-semibold text-[var(--text)] hover:border-[var(--accent)]/50 transition-colors"
                >
                  <BookOpen size={16} />
                  <span>Browse Commons</span>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Saved Formulas Section */}
          {visibleFormulas.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sigma size={17} className="text-[var(--accent-text)]" />
                  <h2 className="font-heading text-lg font-bold text-[var(--text)]">
                    Saved Formulas
                  </h2>
                  <span className="text-xs tabular-nums text-[var(--muted)]">
                    ({visibleFormulas.length})
                  </span>
                </div>
                <Link
                  to="/dashboard/formulas"
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline"
                >
                  Open Formula Vault →
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleFormulas.map((formula) => {
                  const busy = Boolean(removingIds[`f:${formula.id}`]);
                  return (
                    <article
                      key={formula.id}
                      className="rounded-2xl bg-[var(--card)] border border-[var(--border)] min-w-0 [overflow-wrap:anywhere] p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent)]/40 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5 text-[11px] tabular-nums text-[var(--muted)] mb-1">
                              {formula.category_name && (
                                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)]">
                                  {formula.category_name}
                                </span>
                              )}
                              {formula.chapter_title && (
                                <span className="truncate">
                                  {formula.chapter_no ? `Ch. ${formula.chapter_no} · ` : ''}
                                  {formula.chapter_title}
                                </span>
                              )}
                            </div>
                            <h3 className="font-heading text-base font-bold text-[var(--text)] leading-snug">
                              {formula.title}
                            </h3>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleRemoveFormula(formula.id)}
                            disabled={busy || refreshing}
                            title="Remove bookmark"
                            aria-label={`Remove ${formula.title} from bookmarks`}
                            className="grid place-items-center min-w-11 min-h-11 rounded-xl text-[var(--muted)] hover:text-[var(--accent-text)] hover:bg-[var(--accent)]/10 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>

                        <div
                          dir="ltr"
                          className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-4 py-3 overflow-x-auto text-[var(--text)]"
                        >
                          {formula.formula_latex ? (
                            <MathText text={`$$${formula.formula_latex}$$`} block />
                          ) : (
                            <p className="font-mono text-sm">{formula.plain_text || formula.title}</p>
                          )}
                        </div>

                        {formula.note && (
                          <p className="text-xs text-[var(--muted)] line-clamp-2 leading-relaxed">
                            {formula.note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                        <span className="text-[11px] tabular-nums text-[var(--muted)]">
                          {formula.formula_no ? `#${formula.formula_no}` : 'Formula Vault'}
                        </span>
                        <Link
                          to={`/dashboard/formulas/${encodeURIComponent(formula.id)}`}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:underline"
                        >
                          <span>View in Vault</span>
                          <ExternalLink size={13} />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Saved Commons Posts Section */}
          {visiblePosts.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen size={17} className="text-[var(--accent-text)]" />
                  <h2 className="font-heading text-lg font-bold text-[var(--text)]">
                    Saved Commons Posts
                  </h2>
                  <span className="text-xs tabular-nums text-[var(--muted)]">
                    ({visiblePosts.length})
                  </span>
                </div>
                <Link
                  to="/dashboard/commons"
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline"
                >
                  Open Commons →
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visiblePosts.map((post) => {
                  const busy = Boolean(removingIds[`p:${post.id}`]);
                  const slugPath = `/commons/post/${encodeURIComponent(
                    buildEntitySlug(post.title || 'post', post.id)
                  )}`;
                  const authorLabel = post.isAnonymous
                    ? 'Anonymous'
                    : post.authorName || (post.authorUsername ? `@${post.authorUsername}` : 'Student');
                  const relTime = formatRelativeDate(post.createdAt);

                  return (
                    <article
                      key={post.id}
                      className="rounded-2xl bg-[var(--card)] border border-[var(--border)] min-w-0 [overflow-wrap:anywhere] p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent)]/40 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5 text-[11px] tabular-nums text-[var(--muted)] mb-1">
                              {post.subject && (
                                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] capitalize">
                                  {post.subject}
                                </span>
                              )}
                              <span>{authorLabel}</span>
                              {relTime && <span>· {relTime}</span>}
                            </div>
                            <Link
                              to={slugPath}
                              className="block font-heading text-base font-bold text-[var(--text)] hover:text-[var(--accent-text)] transition-colors leading-snug line-clamp-2"
                            >
                              {post.title || 'Untitled Commons Post'}
                            </Link>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleRemovePost(post.id)}
                            disabled={busy || refreshing}
                            title="Remove from bookmarks"
                            aria-label={`Remove ${post.title || 'post'} from bookmarks`}
                            className="grid place-items-center min-w-11 min-h-11 rounded-xl text-[var(--muted)] hover:text-[var(--accent-text)] hover:bg-[var(--accent)]/10 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>

                        {stripMarkdown(maskPublicUserText(post.description)) && (
                          <p className="text-sm text-[var(--muted)] line-clamp-3 leading-relaxed">
                            {stripMarkdown(maskPublicUserText(post.description))}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                        <div className="flex items-center gap-3 text-xs tabular-nums text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1">
                            <ThumbsUp size={13} />
                            {Number(post.upvotes || 0)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare size={13} />
                            {Number(post.commentCount || 0)}
                          </span>
                        </div>

                        <Link
                          to={slugPath}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:underline"
                        >
                          <span>Open Post</span>
                          <ExternalLink size={13} />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      <AdSlot
        slotId="formula_feed"
        instanceKey="bookmarks-mobile"
        wrapperClassName="pt-2 lg:hidden"
      />
    </div>
  );
};

export default BookmarksPage;
