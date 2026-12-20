import { SheetDismissGrip, dismissSlidingPanel } from '@/components/ui/SheetDismissGrip';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import type { CommonsFileAttachment, CommonsPost, CommonsUserPreview } from '@/types/commons';
import { fetchCommonsPosts, searchPeople } from '@/services/commonsService';
import { resolveCommonsAttachmentUrl } from '@/services/commonsUploadService';
import {
  COMPOSER_SUBJECT_NAMES,
  formatFileSize,
  inferSubjectFromQuestion,
  isQuestionLike,
  nameHue,
} from './commonsTheme';
import { CommonsIcon } from './CommonsIcons';
import { tabCrossesPanel, visibleTabStops } from './commonsKeyboard';
import { CommonsMathText } from './CommonsMathText';
import { CommonsPostCardV2 } from './CommonsPostCardV2';
import { UserBadges } from '@/components/ui/UserBadges';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useBodyScrollLock } from '@/utils/scrollLock';
import {
  buildBoardlyAiChatUrl,
  COMMONS_AI_ERROR_MESSAGE,
  isDiagramOrVisualRequest,
  requestCommonsAiMentorAnswer,
} from './commonsAiMentorHelper';

const RECENT_SEARCHES_KEY = 'bc_rs';

const STOP_WORDS = new Set(
  'a an the is are was were of to in on for and or why how what when where which who does do did can i my me it this that with from by as at be about tell please not no kya hai ka ki ke'.split(
    ' '
  )
);

const EXAMPLE_QUESTIONS = [
  'Why does a pendulum’s period not depend on mass?',
  'How do I find the roots of a quadratic?',
  'Explain binary search in simple words',
];

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).slice(0, 6) : [];
  } catch {
    return [];
  }
}

function persistRecentSearches(list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list.slice(0, 6)));
  } catch {
    // ignore storage errors
  }
}

function normalizeStr(s: string): string {
  return ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')}`;
}

function tokenizeQuery(q: string): string[] {
  return normalizeStr(q)
    .trim()
    .split(' ')
    .filter((w) => w && !STOP_WORDS.has(w) && (w.length > 1 || /\d/.test(w)));
}

function isImageFile(f: CommonsFileAttachment): boolean {
  return (
    Boolean(f.type?.startsWith('image/')) ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name || '') ||
    /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(f.url || '')
  );
}

interface CommonsSearchSheetProps {
  isOpen: boolean;
  initialQuery?: string;
  anchorRef?: React.RefObject<HTMLElement | null>;
  posts: CommonsPost[];
  currentUserId?: string | null;
  isAdmin?: boolean;
  onClose: () => void;
  onOpenPost: (post: CommonsPost, jumpToComments?: boolean) => void;
  onOpenImage: (url: string, alt?: string) => void;
  onAuthorClick?: (uid: string) => void;
  onPostAsDoubt: (question: string, subject: string | null) => void;
  onRequireAuth: (reason: string) => void;
  onToast: (msg: string) => void;
  onReportPost?: (post: CommonsPost) => void;
  onDeletePost?: (post: CommonsPost) => void;
}

export const CommonsSearchSheet: React.FC<CommonsSearchSheetProps> = ({
  isOpen,
  initialQuery = '',
  anchorRef,
  posts,
  currentUserId,
  isAdmin = false,
  onClose,
  onOpenPost,
  onOpenImage,
  onAuthorClick,
  onPostAsDoubt,
  onRequireAuth,
  onToast,
  onReportPost,
  onDeletePost,
}) => {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const initialQueryRef = useRef(initialQuery);
  initialQueryRef.current = initialQuery;

  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 390
  );
  const [desktopAnchorRect, setDesktopAnchorRect] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: string;
  } | null>(null);

  const isDesktop = viewportWidth >= 1024;
  useBodyScrollLock(isOpen && !isDesktop, 'commons-search-sheet');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setViewportWidth(window.innerWidth);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!isOpen || !isDesktop) {
      setDesktopAnchorRect(null);
      return;
    }

    const updateAnchorRect = () => {
      const el = anchorRef?.current;
      if (!el) {
        setDesktopAnchorRect(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) {
        setDesktopAnchorRect(null);
        return;
      }
      const width = Math.round(rect.width);
      const top = Math.max(8, Math.round(rect.bottom + 8));
      const left = Math.max(12, Math.min(Math.round(rect.left), window.innerWidth - width - 12));
      const availableBelow = Math.max(220, Math.round(window.innerHeight - top - 16));
      const maxHeightPx = Math.min(Math.round(window.innerHeight * 0.7), availableBelow);
      setDesktopAnchorRect({
        top,
        left,
        width,
        maxHeight: `${maxHeightPx}px`,
      });
    };

    updateAnchorRect();
    window.addEventListener('resize', updateAnchorRect);
    window.addEventListener('scroll', updateAnchorRect, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', updateAnchorRect);
      window.removeEventListener('scroll', updateAnchorRect, true);
    };
  }, [isOpen, isDesktop, anchorRef]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const focused = document.activeElement;
    lastTriggerRef.current = focused instanceof HTMLElement ? focused : null;
    // Focusing the input when a tag already opened its results would reset the view.
    const firstFocus = initialQueryRef.current?.trim() ? panelRef.current : inputRef.current;
    firstFocus?.focus({ preventScroll: true });
  }, [isOpen]);

  function closeSearch(restoreFocus = true) {
    onClose();
    if (!restoreFocus) return;
    const previousFocus = lastTriggerRef.current;
    const target = previousFocus && previousFocus !== document.body && previousFocus.isConnected
      ? previousFocus
      : anchorRef?.current;
    target?.focus({ preventScroll: true });
  }

  function onPanelKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = event.currentTarget;
    const stops = visibleTabStops(panel);
    const focused = document.activeElement;
    if (!tabCrossesPanel(event.shiftKey, stops.findIndex((stop) => stop === focused), stops.length)) return;

    event.preventDefault();
    if (!isDesktop) {
      const next = event.shiftKey ? stops[stops.length - 1] : stops[0];
      (next ?? panel).focus({ preventScroll: true });
      return;
    }
    // Desktop search is a non-modal popup. Resume keyboard navigation at the
    // logical position of its toggle, rather than at the end of the portal.
    const trigger = anchorRef?.current;
    const pageStops = visibleTabStops(document).filter((stop) => !panel.contains(stop));
    const index = trigger ? pageStops.indexOf(trigger) : -1;
    const next = !event.shiftKey && index >= 0 ? pageStops[index + 1] ?? trigger : trigger;
    closeSearch(false);
    next?.focus();
  }

  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [inputValue, setInputValue] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [viewMode, setViewMode] = useState<'idle' | 'results'>('idle');
  const [activeTab, setActiveTab] = useState<'All' | 'Posts' | 'Photos' | 'Files' | 'People'>(
    'All'
  );
  const [askAi, setAskAi] = useState(false);

  const [remotePosts, setRemotePosts] = useState<CommonsPost[]>([]);
  const [peopleResults, setPeopleResults] = useState<CommonsUserPreview[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [photoGridItems, setPhotoGridItems] = useState<
    Array<{ url: string; name: string; post: CommonsPost }>
  >([]);

  type AiCacheEntry = {
    status: 'loading' | 'done' | 'error' | 'visual';
    text?: string;
    stage?: string;
    detail?: string;
    aiChatUrl?: string;
  };
  const [aiCache, setAiCache] = useState<Record<string, AiCacheEntry>>({});
  const aiCacheRef = useRef<Record<string, AiCacheEntry>>({});
  aiCacheRef.current = aiCache;
  const [aiLoading, setAiLoading] = useState(false);
  const [aiRetryNonce, setAiRetryNonce] = useState(0);

  const runSearch = React.useCallback(
    (rawQ: string, forceAi = false) => {
      const q = rawQ.trim().slice(0, 400);
      if (!q) return;

      setRecentSearches((prev) => {
        const next = [q, ...prev.filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 6);
        persistRecentSearches(next);
        return next;
      });
      const willAskAi = forceAi || isQuestionLike(q) || isDiagramOrVisualRequest(q);
      setInputValue(q);
      setSubmittedQuery(q);
      setActiveTab('All');
      setAskAi(willAskAi);
      const cachedEntry = aiCacheRef.current[q];
      const alreadyResolved =
        cachedEntry && (cachedEntry.status === 'done' || cachedEntry.status === 'visual');
      setAiLoading(willAskAi && !isDiagramOrVisualRequest(q) && !alreadyResolved);
      setViewMode('results');
      inputRef.current?.blur();
      if (bodyRef.current) bodyRef.current.scrollTop = 0;

      // Also fetch real backend matches & people
      setSearchingRemote(true);
      void Promise.all([
        fetchCommonsPosts({ searchQuery: q, pageSize: 25, currentUid: currentUserId })
          .then((r) => r.posts)
          .catch(() => [] as CommonsPost[]),
        searchPeople(q).catch(() => [] as CommonsUserPreview[]),
      ])
        .then(([fetchedPosts, fetchedPeople]) => {
          setRemotePosts(fetchedPosts);
          setPeopleResults(fetchedPeople);
        })
        .finally(() => setSearchingRemote(false));
    },
    [currentUserId]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (initialQuery && initialQuery.trim()) {
      runSearch(initialQuery, false);
    } else {
      setViewMode('idle');
      setInputValue('');
      setSubmittedQuery('');
      setRemotePosts([]);
      setPeopleResults([]);
    }
  }, [isOpen, initialQuery, runSearch]);

  // Trigger AI Mentor call when askAi is active for submittedQuery
  useEffect(() => {
    if (!isOpen || viewMode !== 'results' || !askAi || !submittedQuery) {
      setAiLoading(false);
      return;
    }

    const q = submittedQuery;
    const cached = aiCacheRef.current[q];
    if (cached && (cached.status === 'done' || cached.status === 'visual')) {
      setAiLoading(false);
      return;
    }

    if (isDiagramOrVisualRequest(q)) {
      const aiChatUrl = buildBoardlyAiChatUrl(q, { visual: true });
      setAiCache((prev) => ({ ...prev, [q]: { status: 'visual', aiChatUrl } }));
      setAiLoading(false);
      return;
    }

    const subj = inferSubjectFromQuestion(q);
    const controller = new AbortController();
    let active = true;

    setAiLoading(true);
    setAiCache((prev) => ({ ...prev, [q]: { status: 'loading' } }));

    void (async () => {
      try {
        const result = await requestCommonsAiMentorAnswer({
          question: q,
          subject: subj,
          signal: controller.signal,
        });
        if (!active) return;

        if (result.ok && result.mode === 'visual') {
          setAiCache((prev) => ({
            ...prev,
            [q]: { status: 'visual', aiChatUrl: result.aiChatUrl },
          }));
        } else if (result.ok && result.mode === 'answer') {
          setAiCache((prev) => ({
            ...prev,
            [q]: { status: 'done', text: result.answer },
          }));
        } else {
          setAiCache((prev) => ({
            ...prev,
            [q]: {
              status: 'error',
              text: result.error || COMMONS_AI_ERROR_MESSAGE,
              stage: result.stage,
              detail: result.detail,
            },
          }));
        }
      } catch (err: unknown) {
        if (!active) return;
        setAiCache((prev) => ({
          ...prev,
          [q]: {
            status: 'error',
            text: COMMONS_AI_ERROR_MESSAGE,
            stage: 'upstream_error',
            detail: err instanceof Error ? err.message : String(err),
          },
        }));
      } finally {
        if (active) {
          setAiLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
      setAiLoading(false);
    };
  }, [isOpen, viewMode, askAi, submittedQuery, aiRetryNonce]);

  const highlightTokens = useMemo(
    () => (viewMode === 'results' ? tokenizeQuery(submittedQuery) : []),
    [viewMode, submittedQuery]
  );

  // Merge local matches + remote backend matches deduplicated by id
  const matchedPosts = useMemo(() => {
    const q = viewMode === 'results' ? submittedQuery : inputValue;
    const tokens = tokenizeQuery(q);
    const need = Math.min(tokens.length, tokens.length > 2 ? 2 : 1);

    const byId = new Map<string, CommonsPost>();
    if (viewMode === 'results') {
      remotePosts.forEach((p) => byId.set(p.id, p));
    }

    if (tokens.length > 0) {
      for (const p of posts) {
        const hay = normalizeStr(
          [
            p.title || '',
            (p.tags || []).join(' '),
            p.description || '',
            p.subject || '',
            p.authorName || '',
            p.classLevel || '',
            p.target || '',
            ...(p.files || []).map((f) => f.name || ''),
          ].join(' ')
        );
        const hits = tokens.filter((w) => hay.includes(` ${w}`)).length;
        if (hits >= need) {
          byId.set(p.id, p);
        }
      }
    }

    return Array.from(byId.values()).sort((a, b) => (b.upvotes || 0) - (a.upvotes || 0));
  }, [viewMode, submittedQuery, inputValue, posts, remotePosts]);

  // Resolve photos for Photos tab
  useEffect(() => {
    if (!isOpen || viewMode !== 'results') {
      setPhotoGridItems([]);
      return;
    }
    let active = true;
    const rawImgs: Array<{ file: CommonsFileAttachment; post: CommonsPost }> = [];
    for (const p of matchedPosts) {
      for (const f of p.files || []) {
        if (isImageFile(f) && (f.url || f.r2Key)) {
          rawImgs.push({ file: f, post: p });
        }
      }
    }
    void Promise.all(
      rawImgs.slice(0, 30).map(async ({ file, post }) => ({
        url: await resolveCommonsAttachmentUrl(file.url, file.r2Key),
        name: file.name || post.title || 'Photo',
        post,
      }))
    ).then((resolved) => {
      if (active) setPhotoGridItems(resolved.filter((item) => Boolean(item.url)));
    });
    return () => {
      active = false;
    };
  }, [isOpen, viewMode, matchedPosts]);

  const matchedFiles = useMemo(() => {
    const out: Array<{ file: CommonsFileAttachment; post: CommonsPost }> = [];
    for (const p of matchedPosts) {
      for (const f of p.files || []) {
        if (!isImageFile(f) && (f.url || f.r2Key)) {
          out.push({ file: f, post: p });
        }
      }
    }
    return out;
  }, [matchedPosts]);

  // Combine people from searchPeople + authors in local posts
  const matchedPeople = useMemo(() => {
    const tokens = tokenizeQuery(submittedQuery);
    const byName = new Map<
      string,
      {
        uid?: string;
        name: string;
        subtitle?: string;
        avatar?: string | null;
        avatarUrl?: string | null;
        equippedAvatar?: string | null;
        frame?: string | null;
        plusBadge?: number | null;
        proBadge?: string | null;
      }
    >();
    for (const person of peopleResults) {
      byName.set(person.uid, {
        uid: person.uid,
        name: person.displayName || person.username || 'Student',
        subtitle: person.targetUniversity || (person.username ? `@${person.username}` : undefined),
        avatar: person.equippedAvatar || person.avatarUrl || null,
        avatarUrl: person.avatarUrl || person.photoURL || null,
        equippedAvatar: person.equippedAvatar || null,
        frame: person.frame || null,
        plusBadge: person.plusBadge ?? null,
        proBadge: person.proBadge ?? null,
      });
    }
    if (tokens.length > 0) {
      for (const p of posts) {
        if (p.isAnonymous || !p.authorName) continue;
        const normName = normalizeStr(p.authorName);
        if (tokens.some((w) => normName.includes(` ${w}`))) {
          const key = p.authorUid || p.authorName;
          if (!byName.has(key)) {
            byName.set(key, {
              uid: p.authorUid || undefined,
              name: p.authorName,
              subtitle: p.subject || undefined,
              avatar: p.authorAvatar ?? null,
              avatarUrl: p.authorAvatarUrl ?? p.avatar_url ?? p.authorPhotoURL ?? null,
              equippedAvatar: p.authorEquippedAvatar ?? null,
              frame: p.authorFrame ?? null,
              plusBadge: p.authorPlusBadge ?? p.plusBadge ?? null,
              proBadge: p.authorProBadge ?? p.proBadge ?? null,
            });
          }
        }
      }
    }
    return Array.from(byName.values());
  }, [submittedQuery, peopleResults, posts]);

  if (!isOpen || typeof document === 'undefined') return null;

  const trimmedInput = inputValue.trim();
  const lcInput = trimmedInput.toLowerCase();
  const liveSuggestions = trimmedInput
    ? Array.from(
        new Set([
          ...matchedPosts.slice(0, 3).map((p) => {
            const words = (p.title || p.description || '').split(/\s+/);
            return words.slice(0, 9).join(' ') + (words.length > 9 ? '…' : '');
          }),
          ...recentSearches.filter(
            (s) => s.toLowerCase() !== lcInput && s.toLowerCase().includes(lcInput)
          ),
          ...COMPOSER_SUBJECT_NAMES.filter((s) => s.toLowerCase().startsWith(lcInput)),
        ])
      )
        .filter(Boolean)
        .slice(0, 5)
    : [];

  const handleBack = () => {
    if (viewMode === 'results') {
      setViewMode('idle');
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      closeSearch();
    }
  };

  const aiEntry = aiCache[submittedQuery];
  const detectedSubj = inferSubjectFromQuestion(submittedQuery);

  const handleOpenInAiChat = (url: string) => {
    onClose();
    navigate(url);
  };

  const handleRetryAi = () => {
    setAiCache((prev) => {
      const next = { ...prev };
      delete next[submittedQuery];
      aiCacheRef.current = next;
      return next;
    });
    setAiRetryNonce((n) => n + 1);
  };

  const renderAiCard = () => {
    const isVisual = aiEntry?.status === 'visual';
    const isDone = aiEntry?.status === 'done' && Boolean(aiEntry.text);
    const isLoading = !isVisual && !isDone && (aiLoading || aiEntry?.status === 'loading');
    const isError = !isVisual && !isDone && !isLoading;

    return (
      <section className="cm-mc" style={{ marginTop: 12 }}>
        <div className="cm-ph">
          <div className="cm-av sm ai">
            <CommonsIcon name="ai" size={18} />
          </div>
          <div className="cm-pm">
            <b>AI Mentor</b>
            <small>{detectedSubj || 'General'} · can be wrong, check your textbook</small>
          </div>
        </div>

        {isLoading ? (
          <>
            <div className="cm-sk" />
            <div className="cm-sk" />
            <div className="cm-sk" />
          </>
        ) : isVisual ? (
          <div className="cm-mc-body">
            Visual diagrams work best in Boardly AI chat.
          </div>
        ) : isDone ? (
          <div className="cm-mc-body">
            <CommonsMathText text={aiEntry.text || ''} />
          </div>
        ) : (
          <div className="cm-mc-body">
            <div>{COMMONS_AI_ERROR_MESSAGE}</div>
          </div>
        )}

        <div className="cm-cw">
          {isVisual && (
            <button
              type="button"
              className="cm-ch ai"
              onClick={() =>
                handleOpenInAiChat(
                  aiEntry.aiChatUrl || buildBoardlyAiChatUrl(submittedQuery, { visual: true })
                )
              }
            >
              <CommonsIcon name="ai" size={16} />
              <span>Open in AI chat</span>
            </button>
          )}
          {isDone && (
            <button
              type="button"
              className="cm-ch ai"
              onClick={() => handleOpenInAiChat(buildBoardlyAiChatUrl(submittedQuery))}
            >
              <CommonsIcon name="ai" size={16} />
              <span>Open full answer in AI</span>
            </button>
          )}
          {isError && (
            <button
              type="button"
              className="cm-ch"
              onClick={handleRetryAi}
            >
              <CommonsIcon name="ref" size={16} />
              <span>Retry</span>
            </button>
          )}
          <button
            type="button"
            className="cm-ch k"
            onClick={() => {
              onClose();
              onPostAsDoubt(submittedQuery, detectedSubj);
            }}
          >
            <CommonsIcon name="doubt" size={18} />
            <span>Post as doubt</span>
          </button>
        </div>
      </section>
    );
  };

  const resultTabs: Array<{ id: 'All' | 'Posts' | 'Photos' | 'Files' | 'People'; count?: number }> =
    [
      { id: 'All' },
      { id: 'Posts', count: matchedPosts.length },
      { id: 'Photos', count: photoGridItems.length },
      { id: 'Files', count: matchedFiles.length },
      { id: 'People', count: matchedPeople.length },
    ];

  const panelStyle: React.CSSProperties = {
    '--cm-ac': 'var(--cm-red)',
    ...(isDesktop && desktopAnchorRect
      ? {
          top: `${desktopAnchorRect.top}px`,
          left: `${desktopAnchorRect.left}px`,
          width: `${desktopAnchorRect.width}px`,
          maxHeight: desktopAnchorRect.maxHeight,
        }
      : {}),
  } as React.CSSProperties;

  return createPortal(
    <>
      <div
        className="cm-portal cm-ss-backdrop"
        aria-hidden="true"
        onClick={() => {
          if (isDesktop) closeSearch();
          else dismissSlidingPanel(panelRef.current, () => closeSearch());
        }}
      />
      <div
        ref={panelRef}
        className={`cm-portal cm-ss on${isDesktop && desktopAnchorRect ? ' is-desktop-dropdown' : ''}`}
        data-boardly-swipe-panel={isDesktop ? undefined : "enter"}
        role="dialog"
        aria-modal={isDesktop ? undefined : true}
        aria-label="Search Boardly"
        tabIndex={-1}
        onKeyDown={onPanelKeyDown}
        onBlur={(event) => {
          if (isDesktop && event.relatedTarget instanceof Node &&
              !event.currentTarget.contains(event.relatedTarget)) {
            closeSearch(false);
          }
        }}
        style={panelStyle}
      >
      {!isDesktop && <SheetDismissGrip label="Close search" onDismiss={() => closeSearch()} />}
      <div className="cm-sbar">
        <button type="button" className="cm-rb" aria-label="Back" onClick={handleBack}>
          <CommonsIcon name="back" size={22} />
        </button>
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Search Boardly or ask AI Mentor"
          aria-label="Search"
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            setViewMode('idle');
          }}
          onFocus={() => {
            if (viewMode === 'results') setViewMode('idle');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              runSearch(inputValue);
            }
          }}
        />
        {inputValue && (
          <button
            type="button"
            className="cm-rb"
            aria-label="Clear search"
            onClick={() => {
              setInputValue('');
              setViewMode('idle');
              inputRef.current?.focus();
            }}
          >
            <CommonsIcon name="x" size={18} />
          </button>
        )}
      </div>

      <div ref={bodyRef} className="cm-sbd">
        {viewMode === 'idle' ? (
          !trimmedInput ? (
            <>
              {recentSearches.length > 0 && (
                <>
                  <h4>Recent searches</h4>
                  {recentSearches.map((term) => (
                    <div key={term} className="cm-sr">
                      <button
                        type="button"
                        className="cm-go"
                        onClick={() => runSearch(term)}
                      >
                        <span className="cm-ico">
                          <CommonsIcon name="clock" size={18} />
                        </span>
                        <span className="cm-sr-t">{term}</span>
                      </button>
                      <button
                        type="button"
                        className="cm-rm-btn"
                        aria-label={`Remove ${term}`}
                        onClick={() => {
                          const next = recentSearches.filter((s) => s !== term);
                          setRecentSearches(next);
                          persistRecentSearches(next);
                        }}
                      >
                        <CommonsIcon name="x" size={16} />
                      </button>
                    </div>
                  ))}
                </>
              )}

              <h4>Ask AI Mentor</h4>
              {EXAMPLE_QUESTIONS.map((q) => (
                <div key={q} className="cm-sr ai">
                  <button type="button" className="cm-go" onClick={() => runSearch(q, true)}>
                    <span className="cm-ico">
                      <CommonsIcon name="ai" size={18} />
                    </span>
                    <span className="cm-sr-t">{q}</span>
                  </button>
                </div>
              ))}

              <h4>Browse by subject</h4>
              <div className="cm-cw">
                {COMPOSER_SUBJECT_NAMES.map((subj) => (
                  <button
                    key={subj}
                    type="button"
                    className="cm-ch"
                    onClick={() => runSearch(subj)}
                  >
                    {subj}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {isQuestionLike(trimmedInput) && (
                <div className="cm-sr ai">
                  <button
                    type="button"
                    className="cm-go"
                    onClick={() => runSearch(trimmedInput, true)}
                  >
                    <span className="cm-ico">
                      <CommonsIcon name="ai" size={18} />
                    </span>
                    <span className="cm-sr-t">
                      Ask AI Mentor: <b>{trimmedInput}</b>
                    </span>
                  </button>
                </div>
              )}

              <div className="cm-sr">
                <button
                  type="button"
                  className="cm-go"
                  onClick={() => runSearch(trimmedInput, false)}
                >
                  <span className="cm-ico">
                    <CommonsIcon name="search" size={18} />
                  </span>
                  <span className="cm-sr-t">Search “{trimmedInput}”</span>
                </button>
              </div>

              {liveSuggestions.map((s) => (
                <div key={s} className="cm-sr">
                  <button type="button" className="cm-go" onClick={() => runSearch(s)}>
                    <span className="cm-ico">
                      <CommonsIcon name="search" size={18} />
                    </span>
                    <span className="cm-sr-t">{s}</span>
                  </button>
                </div>
              ))}

              {!isQuestionLike(trimmedInput) && (
                <div className="cm-sr ai">
                  <button
                    type="button"
                    className="cm-go"
                    onClick={() => runSearch(trimmedInput, true)}
                  >
                    <span className="cm-ico">
                      <CommonsIcon name="ai" size={18} />
                    </span>
                    <span className="cm-sr-t">
                      Ask AI Mentor: <b>{trimmedInput}</b>
                    </span>
                  </button>
                </div>
              )}
            </>
          )
        ) : (
          <>
            <div className="cm-chs cm-rt">
              {resultTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`cm-ch ${activeTab === t.id ? 'on' : ''}`}
                  onClick={() => {
                    setActiveTab(t.id);
                    if (bodyRef.current) bodyRef.current.scrollTop = 0;
                  }}
                >
                  {t.id}
                  {t.count ? ` ${t.count}` : ''}
                </button>
              ))}
            </div>

            {activeTab === 'All' && (
              <>
                {askAi && renderAiCard()}
                {searchingRemote && matchedPosts.length === 0 ? (
                  <div className="cm-empty">Searching Boardly…</div>
                ) : matchedPosts.length > 0 ? (
                  <>
                    <h4>Posts on Boardly</h4>
                    {matchedPosts.map((p, idx) => (
                      <CommonsPostCardV2
                        key={p.id}
                        post={p}
                        index={idx}
                        disableEntrance
                        highlightTerms={highlightTokens}
                        currentUserId={currentUserId}
                        isAdmin={isAdmin}
                        onOpenPost={onOpenPost}
                        onOpenImage={onOpenImage}
                        onTagClick={(tag) => runSearch(tag)}
                        onAuthorClick={onAuthorClick}
                        onReportPost={onReportPost}
                        onDeletePost={onDeletePost}
                        onRequireAuth={onRequireAuth}
                        onToast={onToast}
                      />
                    ))}
                    {!askAi && (
                      <div className="cm-cw" style={{ marginTop: 16 }}>
                        <button
                          type="button"
                          className="cm-ch k"
                          onClick={() => setAskAi(true)}
                        >
                          <CommonsIcon name="ai" size={18} />
                          <span>Ask AI Mentor about this</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="cm-empty">
                      {askAi ? (
                        <>
                          No posts about this on Boardly yet.
                          <br />
                          Post it as a doubt so other students can answer too.
                        </>
                      ) : (
                        <>Nothing on Boardly for “{submittedQuery}” yet.</>
                      )}
                    </div>
                    {!askAi && (
                      <div className="cm-cw" style={{ justifyContent: 'center' }}>
                        <button
                          type="button"
                          className="cm-ch k"
                          onClick={() => setAskAi(true)}
                        >
                          <CommonsIcon name="ai" size={18} />
                          <span>Ask AI Mentor</span>
                        </button>
                        <button
                          type="button"
                          className="cm-ch"
                          onClick={() => {
                            onClose();
                            onPostAsDoubt(submittedQuery, detectedSubj);
                          }}
                        >
                          <CommonsIcon name="doubt" size={18} />
                          <span>Post as doubt</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {activeTab === 'Posts' &&
              (matchedPosts.length > 0 ? (
                matchedPosts.map((p, idx) => (
                  <CommonsPostCardV2
                    key={p.id}
                    post={p}
                    index={idx}
                    disableEntrance
                    highlightTerms={highlightTokens}
                    currentUserId={currentUserId}
                    isAdmin={isAdmin}
                    onOpenPost={onOpenPost}
                    onOpenImage={onOpenImage}
                    onTagClick={(tag) => runSearch(tag)}
                    onAuthorClick={onAuthorClick}
                    onReportPost={onReportPost}
                    onDeletePost={onDeletePost}
                    onRequireAuth={onRequireAuth}
                    onToast={onToast}
                  />
                ))
              ) : (
                <div className="cm-empty">No posts match this search.</div>
              ))}

            {activeTab === 'Photos' &&
              (photoGridItems.length > 0 ? (
                <div className="cm-pg">
                  {photoGridItems.map((item, idx) => (
                    <button
                      key={`${item.url}-${idx}`}
                      type="button"
                      aria-label={`Open ${item.name}`}
                      onClick={() => onOpenImage(item.url, item.name)}
                    >
                      <img src={item.url} alt={item.name} loading="lazy" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="cm-empty">No photos match this search.</div>
              ))}

            {activeTab === 'Files' &&
              (matchedFiles.length > 0 ? (
                matchedFiles.map(({ file, post: p }, idx) => (
                  <button
                    key={`${p.id}-${file.name}-${idx}`}
                    type="button"
                    className="cm-pf"
                    style={{ width: '100%', textAlign: 'left' }}
                    onClick={() => onOpenPost(p, false)}
                  >
                    <CommonsIcon name="file" size={19} />
                    <div className="cm-fi">
                      <b>
                        <CommonsMathText text={file.name} highlightTerms={highlightTokens} />
                      </b>
                      <small>
                        {p.isAnonymous ? 'Anonymous' : p.authorName} · {p.subject}
                        {file.size ? ` · ${formatFileSize(file.size)}` : ''}
                      </small>
                    </div>
                  </button>
                ))
              ) : (
                <div className="cm-empty">No files match this search.</div>
              ))}

            {activeTab === 'People' &&
              (matchedPeople.length > 0 ? (
                matchedPeople.map((person, idx) => (
                  <div key={`${person.uid || person.name}-${idx}`} className="cm-sr">
                    <button
                      type="button"
                      className="cm-go"
                      onClick={() => {
                        if (person.uid && onAuthorClick) {
                          onAuthorClick(person.uid);
                        } else {
                          runSearch(person.name);
                        }
                      }}
                    >
                      <span className="cm-pfp sm cm-pfp-host">
                        <UserAvatar
                          user={{
                            uid: person.uid,
                            displayName: person.name,
                            equippedAvatar: person.equippedAvatar,
                            avatar: person.avatar,
                            avatarUrl: person.avatarUrl,
                            frame: person.frame,
                          }}
                          size={36}
                        />
                      </span>
                      <span className="cm-sr-t">
                        <b className="inline-flex items-center gap-1.5 flex-wrap">
                          <CommonsMathText text={person.name} highlightTerms={highlightTokens} />
                          <UserBadges
                            uid={person.uid}
                            user={person as any}
                            size={14}
                          />
                        </b>
                        {person.subtitle && (
                          <small style={{ display: 'block', color: 'var(--cm-mut)' }}>
                            {person.subtitle}
                          </small>
                        )}
                      </span>
                    </button>
                  </div>
                ))
              ) : (
                <div className="cm-empty">No students match this search.</div>
              ))}
          </>
        )}
      </div>
      </div>
    </>,
    document.body
  );
};
