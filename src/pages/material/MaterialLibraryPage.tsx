import './libraryShelf.css';
import { KobanIcon } from '@/components/koban/KobanIcon';
import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { navigateToParentRoute } from '@/utils/navigationParentMap';
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Filter,
  Lock,
  Search,
  Upload,
  Eye,
  RefreshCw,
  AlertCircle,
  Archive,
  CheckCircle2,
  Calculator,
  Link2,
} from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { useAuth } from '@/contexts/AuthContext';
import { postingName } from '@/lib/profilePostPresentation';
import { getKobans, subscribeKobans } from '@/utils/userStateSource';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { getHourlyPdfLimitForPlan } from '@/constants/limits';
import { routes, resolveValidMcqSubject } from '@/utils/routes';
import { listMaterialFilterValues, matchesMaterialFilter, normalizeMaterialBoard, normalizeMaterialClass } from '@/utils/studyMaterialFilters';
import type { WizardPostType } from '@/components/commons/PostingWizardModal';
const PostingWizardModal = React.lazy(() => import('@/components/commons/PostingWizardModal').then(m => ({default:m.PostingWizardModal})));
import { useMaterialFeed } from './useMaterialFeed';
import { createCommonsPost } from '@/services/commonsService';
import { uploadCommonsAttachment } from '@/services/commonsUploadService';
import { getStudyMaterialDownloadUrl, getStudyMaterialFileKind, hasStudyMaterialContent } from '@/utils/studyMaterialAttachments';
import { buildEntitySlug, maskPublicUserText, sanitizeStudentDisplayName } from '@/utils/privacy';
import { stripMarkdown } from '@/utils/stripMarkdown';
import { resolveCreatedAtMs, formatRelativeTimePkt } from '@/utils/dateFormat';
import type { CommonsFileAttachment, CommonsPostType } from '@/types/commons';
import { AdSlot } from '@/components/AdSlot';
import { useAdsConfig } from '@/services/adsConfigService';

import { STUDY_MATERIAL_SUBJECTS as SUBJECT_SILOS, classifyStudyMaterialSubject, getStudyMaterialSubjectLabel, getStudyMaterialSubjectSlug } from '@/utils/studyMaterialSubjects';

interface MaterialItem {
  id: string;
  title: string;
  description: string;
  type: string;
  subject: string;
  tags: string[];
  board: string;
  classLevel: string;
  authorName: string;
  authorUsername?: string;
  createdAt: number;
  downloadsCount: number;
  viewsCount: number;
  files: {
    name?: string;
    url?: string;
    size?: number;
    mimeType?: string;
  }[];
}

const RESOURCE_TYPE_OPTIONS: { id: string; label: string }[] = [
  { id: 'all', label: 'All Resource Types' },
  { id: 'notes', label: 'Study Notes' },
  { id: 'past_paper', label: 'Past Papers' },
  { id: 'solved_paper', label: 'Solved Papers' },
  { id: 'formula_sheet', label: 'Formula Sheets' },
  { id: 'resource_link', label: 'Resource Links' },
];



function readShelf(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string'))].slice(0, 6) : [];
  } catch { return []; }
}

function saveVisit(key: string, id: string) {
  const ids = [id, ...readShelf(key).filter(value => value !== id)].slice(0, 6);
  try { sessionStorage.setItem(key, JSON.stringify(ids)); } catch { /* Storage may be disabled. */ }
  return ids;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return 'Size unavailable';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

function formatDateShort(ts?: number): string {
  return formatRelativeTimePkt(ts);
}

function getTypeBadgeAndIcon(type: string) {
  switch (type) {
    case 'past_paper':
      return { label: 'Past Paper', Icon: Archive };
    case 'solved_paper':
      return { label: 'Solved Paper', Icon: CheckCircle2 };
    case 'formula_sheet':
      return { label: 'Formula Sheet', Icon: Calculator };
    case 'resource_link':
      return { label: 'Resource Link', Icon: Link2 };
    default:
      return { label: 'Study Notes', Icon: FileText };
  }
}

export const MaterialLibraryPage: React.FC = () => {
  const { subject, idSlug, itemId } = useParams<{
    subject?: string;
    idSlug?: string;
    itemId?: string;
  }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { user, profile, isGuest, authStatus } = useAuth();
  const effectivePlan = useEffectivePlan();
  const account = user?.uid;
  const subscribeBalance = React.useCallback((notify: () => void) =>
    subscribeKobans(account, notify), [account]);
  const balance = React.useSyncExternalStore(subscribeBalance,
    () => account ? getKobans(account).balance : null, () => null);

  const isSignedIn = Boolean(user && !isGuest);
  const rawSubjectParam = (subject || idSlug || itemId || 'all').toLowerCase();
  const activeSubjectSlug = getStudyMaterialSubjectSlug(rawSubjectParam) ?? rawSubjectParam;
  const activeSilo =
    activeSubjectSlug !== 'all' ? SUBJECT_SILOS.find((silo) => silo.slug === activeSubjectSlug) : undefined;

  const searchQuery = params.get('q') || '';
  const selectedType = params.get('type') || 'all';
  const [query, setQuery] = useState(() => searchQuery.trim().toLowerCase());
  React.useEffect(() => {
    const timer = setTimeout(() => setQuery(searchQuery.trim().toLowerCase()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const { data, isPending: loading, refetch: loadMaterials, isError, error,
    fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = useMaterialFeed(user?.uid, query, selectedType);
  const fetchError = isError
    ? (error instanceof Error && error.message.startsWith('Study material ')
      ? error.message : 'Could not refresh study materials. Please try again.')
    : null;
  const selectedBoard = normalizeMaterialBoard(params.get('board') || undefined);
  const selectedClass = normalizeMaterialClass(params.get('class') || undefined);
  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || (key !== 'q' && value === 'all')) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };
  const resetFilters = () => navigate('/material', { replace: true });
  const selectSubject = (value: string) => navigate({
    pathname: value === 'all' ? '/material' : `/material/subject/${value}`,
    search: params.toString(),
  });
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  const materials = useMemo(() => {
      const rawPosts = Array.from(new Map((data?.pages ?? []).flatMap(page => page.posts)
        .map(post => [post.id, post] as const)).values());
      const normalized: MaterialItem[] = rawPosts.map((p: any) => {
        let parsedFiles: any[] = [];
        if (Array.isArray(p.files)) {
          parsedFiles = p.files;
        } else if (typeof p.files_json === 'string') {
          try {
            const f = JSON.parse(p.files_json);
            if (Array.isArray(f)) parsedFiles = f;
          } catch {
            // ignore
          }
        }
        parsedFiles = parsedFiles.flatMap((f: any) => {
          if (!f || typeof f !== 'object') return [];
          const url = getStudyMaterialDownloadUrl(f);
          return url ? [{ name: f.name, url, size: f.size, mimeType: f.mimeType || f.type }] : [];
        });

        const createdMs = resolveCreatedAtMs(p).ms ?? 0;

        return {
          id: String(p.id || ''),
          title: String(p.title || 'Study Material'),
          description: String(p.description || ''),
          type: String(p.type || 'notes'),
          subject: String(p.subject || 'General'),
          tags: Array.isArray(p.tags) ? p.tags : [],
          board: normalizeMaterialBoard(String(p.board || '')),
          classLevel: normalizeMaterialClass(String(p.classLevel || p.class_level || '')),
          authorName: p.isAnonymous ? String(p.anonymousAlias || "Anonymous Student") : sanitizeStudentDisplayName(p.authorName || p.author_name, p.authorUid || p.author_uid),
          authorUsername: p.authorUsername || p.author_username || undefined,
          createdAt: createdMs,
          downloadsCount: Number(p.downloadsCount ?? p.downloads_count ?? p.saveCount ?? 0),
          viewsCount: Number(p.viewsCount ?? p.views_count ?? p.views ?? 0),
          files: parsedFiles,
        };
      });

      const studyItems = normalized.filter((item) => item.id && item.title);
      return studyItems;
  }, [data?.pages]);

  const boardOptions = useMemo(() => listMaterialFilterValues(materials.map((item) => item.board)), [materials]);
  const classOptions = useMemo(() => listMaterialFilterValues(materials.map((item) => item.classLevel)), [materials]);
  const hasNonSubjectFilters = selectedType !== 'all' || selectedBoard !== 'all' ||
    selectedClass !== 'all' || Boolean(searchQuery.trim());
  const hasActiveFilterOrSearch = Boolean(activeSilo || (subject && !['general', 'all'].includes(rawSubjectParam))) || hasNonSubjectFilters;
  const pdfLocked = isSignedIn && authStatus !== 'loading' && effectivePlan.status === 'ready' &&
    !effectivePlan.isSuperAdmin && getHourlyPdfLimitForPlan(effectivePlan.plan) <= 0;

  const { config: adsConfig } = useAdsConfig();
  const materialFirstAfter = Math.max(1, adsConfig.slots.material_feed?.firstAfter || 4);
  const materialFeedEveryN = Math.max(2, adsConfig.slots.material_feed?.everyN || 5);

  const filteredMaterials = useMemo(() => {
    return materials.filter((item) => {
      const description = maskPublicUserText(item.description).slice(0, 2000);
      if (!hasStudyMaterialContent(stripMarkdown(item.title) || item.title, stripMarkdown(description) || description, item.files?.length || 0)) return false;
      if (subject && !activeSilo && !['general', 'all'].includes(rawSubjectParam)) return false;
      if (activeSilo && classifyStudyMaterialSubject(item) !== activeSilo.slug) return false;
      if (!matchesMaterialFilter(item.board, selectedBoard) || !matchesMaterialFilter(item.classLevel, selectedClass)) return false;
      if (selectedType !== 'all' && item.type !== selectedType) {
        return false;
      }
      if (query) {
        const q = query;
        return (
          (item.title || '').toLowerCase().includes(q) ||
          (item.description || '').toLowerCase().includes(q) ||
          (item.subject || '').toLowerCase().includes(q) ||
          (item.board !== 'all' && item.board.toLowerCase().includes(q)) ||
          (item.classLevel !== 'all' && item.classLevel.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [materials, activeSilo, selectedType, selectedBoard, selectedClass, query, subject, rawSubjectParam]);

  const [compact, setCompact] = useState(false);
  const shelfKey = 'boardly:library:recent:' + (isSignedIn ? user?.uid : 'guest');
  const [shelf, setShelf] = useState(() => ({ key: shelfKey, ids: readShelf(shelfKey) }));
  React.useEffect(() => {
    setShelf({ key: shelfKey, ids: readShelf(shelfKey) });
  }, [shelfKey]);
  const recentItems = useMemo(() => {
    if (shelf.key !== shelfKey || authStatus === 'loading') return [];
    return shelf.ids.map(id => materials.find(item => item.id === id))
      .filter((item): item is MaterialItem => Boolean(item));
  }, [shelf, shelfKey, materials, authStatus]);
  const rememberVisit = React.useCallback((id: string) => {
    if (authStatus !== 'loading') setShelf({ key: shelfKey, ids: saveVisit(shelfKey, id) });
  }, [authStatus, shelfKey]);

  const gridRef = React.useRef<HTMLDivElement>(null);
  const filterKey = JSON.stringify([activeSubjectSlug, selectedType, selectedBoard, selectedClass, query]);
  const [cursor, setCursor] = React.useState({ key: filterKey, page: 0 });
  const pageCount = Math.ceil(filteredMaterials.length / 10);
  const page = cursor.key === filterKey ? Math.min(cursor.page, Math.max(0, pageCount - 1)) : 0;
  const goToPage = async (next: number) => {
    if (next >= pageCount && hasNextPage) {
      const result = await fetchNextPage({ cancelRefetch: false });
      if (result.isError) return;
      // Stay on a partially filled page until ten matching rows exist.
      next = Math.min(next, Math.floor(filteredMaterials.length / 10));
    }
    setCursor({key:filterKey,page:next});
    gridRef.current?.scrollIntoView({block:'start', behavior:'instant'});
  };

  const visibleCards = useMemo(() => filteredMaterials.slice(page * 10, page * 10 + 10).map((item, offset) => {
              const idx = page * 10 + offset;
              const type = getTypeBadgeAndIcon(item.type);
              const publicDescription = maskPublicUserText(item.description).slice(0, 2000);
              const previewText = stripMarkdown(publicDescription);
              const hasContent = hasStudyMaterialContent(stripMarkdown(item.title) || item.title, previewText || publicDescription, item.files?.length || 0);
              const typeLabel = hasContent ? type.label : 'Incomplete resource';
              const TypeIcon = hasContent ? type.Icon : FileText;
              const firstFile = item.files?.[0];
              const fileTypeLabel = firstFile ? getStudyMaterialFileKind(firstFile) : hasContent ? 'Text note' : 'No notes or files';
              const sizeStr = formatFileSize(firstFile?.size);
              const hasPdf = item.files.some((file) => getStudyMaterialFileKind(file) === 'PDF');

              return (
                <React.Fragment key={item.id}>
                  <article data-kind={item.type} className="library-volume min-w-0 max-w-full [overflow-wrap:anywhere] border border-[var(--border)] bg-[var(--surface)] rounded-[24px] p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors hover:border-[var(--border-strong)]"
                  >
                  <div className="space-y-3">
                    {/* Top Row: Type Icon Tile + Title + Subject Chip */}
                    <div className="flex items-start gap-3.5">
                      <div className="library-cover w-12 h-12 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-red-border)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                        <TypeIcon className="w-6 h-6" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--accent-soft)] border border-[var(--accent-red-border)] text-[var(--accent-text)]">
                            {getStudyMaterialSubjectLabel(item)}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-secondary)]">
                            {typeLabel}
                          </span>
                          {previewText && <span className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold border border-[var(--success-border)] text-[var(--text)]">Read free</span>}
                          {hasPdf && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                              {pdfLocked && <Lock size={11} aria-hidden="true" />}
                              {pdfLocked ? 'PDF locked' : isSignedIn ? 'PDF' : 'PDF · paid plan'}
                            </span>
                          )}
                        </div>

                        <Link
                          to={`/material/${buildEntitySlug(item.id, item.title)}`}
                          onClick={() => rememberVisit(item.id)}
                          className="block text-[16px] font-bold text-[var(--text)] hover:text-[var(--accent-text)] transition-colors line-clamp-2 leading-snug"
                        >
                          {stripMarkdown(item.title) || item.title}
                        </Link>
                      </div>
                    </div>

                    {(item.classLevel !== 'all' || item.board !== 'all') && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {[item.classLevel, item.board].filter((value) => value !== 'all').join(' · ')}
                      </p>
                    )}
                    {hasContent && previewText && (
                      <details className="library-preview">
                        <summary>Preview text</summary>
                        <p>{previewText}</p>
                      </details>
                    )}
                  </div>

                  {/* Footer Metadata: Uploader, Date, File Type + Size, Download Button */}
                  <div className="pt-3 nothing-dotted-divider flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 text-[11px] text-[var(--text-muted)] space-y-0.5">
                      <div className="font-semibold text-[var(--text-secondary)] truncate">
                        By {item.authorName}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 font-inter-num">
                        <span>{formatDateShort(item.createdAt)}</span>
                        <span>·</span>
                        <span>
                          {fileTypeLabel}{firstFile?.size ? ` (${sizeStr})` : ''}
                        </span>
                      </div>
                    </div>

                    <Link
                      to={`/material/${buildEntitySlug(item.id, item.title)}`}
                          onClick={() => rememberVisit(item.id)}
                      className="bg-[var(--surface)] border border-[var(--border)] press-scale min-h-[44px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 text-[var(--text)] shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>{firstFile ? 'Open resource' : 'Open note'}</span>
                    </Link>
                  </div>
                  </article>
                  {(idx + 1 === materialFirstAfter ||
                    (idx + 1 > materialFirstAfter &&
                      (idx + 1 - materialFirstAfter) % materialFeedEveryN === 0)) && (
                    <AdSlot
                      slotId="material_feed"
                      instanceKey={`mat-${idx}`}
                      wrapperClassName="md:col-span-2 my-5 sm:my-6"
                    />
                  )}
                </React.Fragment>
              );
            }), [filteredMaterials, page, materialFirstAfter, materialFeedEveryN, pdfLocked, isSignedIn, rememberVisit]);

  const handleOpenUpload = () => {
    if (!user) {
      navigate('/login?redirect=/material');
      return;
    }
    setIsUploadModalOpen(true);
  };

  const handleWizardSubmit = async (data: {
    type: WizardPostType;
    board: any;
    classLevel: any;
    subject: string;
    title: string;
    description: string;
    tags: string[];
    files: File[];
    isAnonymous: boolean;
  }) => {
    if (!user) {
      navigate('/login?redirect=/material');
      return;
    }
    const postId = `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const uploadedAttachments: CommonsFileAttachment[] = [];
    for (const f of data.files) {
      const uploaded = await uploadCommonsAttachment({
        file: f,
        postId,
        uid: user.uid,
      });
      uploadedAttachments.push(uploaded);
    }

    await createCommonsPost({
      postId,
      currentUser: {
        uid: user.uid,
        email: user.email,
        displayName: postingName(profile, user.displayName),
        equippedAvatar: profile?.equippedAvatar || profile?.avatar || 'avatar-1',
        frame: profile?.equippedFrame || profile?.frame || 'none',
        role: profile?.role || 'student',
        customRole: profile?.customRole || null,
      },
      type: (data.type === 'question' ? 'doubt' : data.type) as CommonsPostType,
      title: data.title,
      description: data.description,
      subject: data.subject,
      target: `${data.board} · ${data.classLevel}`,
      tags: data.tags,
      files: uploadedAttachments,
      isAnonymous: data.isAnonymous,
    });
    await loadMaterials();
  };

  const pageTitle = activeSilo
    ? `${activeSilo.name} Study Material, Notes & Formula Sheets | Boardly`
    : 'Study Material Library — Notes, Formula Sheets & Solved Papers | Boardly';

  const pageDescription = activeSilo
    ? `Browse ${activeSilo.name} study notes, chapter summaries, formula sheets, and solved past papers for Matric, FSc, O/A Levels, and Entry Tests.`
    : 'Access free Pakistani board & university entry test study notes, formula sheets, solved papers, and revision guides shared by top students and educators.';

  const legacyPath = location.pathname.startsWith('/study-material');
  const unknownSubject = Boolean(subject && !activeSilo && !['all', 'general'].includes(rawSubjectParam));
  const practiceSubject = activeSilo ? resolveValidMcqSubject(activeSilo.slug) : null;
  const canonicalPath = activeSilo ? `/material/subject/${activeSilo.slug}` : '/material';
  const shouldNoindex = legacyPath || unknownSubject || hasNonSubjectFilters ||
    (Boolean(subject) && !activeSilo) ||
    (!loading && (Boolean(fetchError) || filteredMaterials.length === 0));

  const filterSelectClass = 'min-w-0 w-full min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

  return (
    <div
      data-student-page="material"
      className="relative w-full min-w-0 max-w-full min-h-screen bg-[var(--bg)] text-[var(--text)] boardly-page-safe-bottom overflow-x-hidden"
    >
      <PageMeta
        title={pageTitle}
        description={pageDescription}
        canonicalPath={canonicalPath}
        noindex={shouldNoindex}
      />

      <div className="relative min-w-0 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-16 space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              navigateToParentRoute(navigate, location.pathname, { fallbackHome: '/commons' });
            }}
            aria-label="Go back"
            className="press-scale w-11 h-11 rounded-full flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 flex-wrap pt-0.5"
          >
            <Link
              to="/"
              className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--surface)] hover:bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)] transition-colors"
            >
              Home
            </Link>
            <span className="text-[var(--text-muted)] text-xs">/</span>
            <Link
              to="/material"
              className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                !activeSilo
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-red-border)] text-[var(--accent-text)]'
                  : 'bg-[var(--surface)] hover:bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              Study Material
            </Link>
            {activeSilo && (
              <>
                <span className="text-[var(--text-muted)] text-xs">/</span>
                <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--accent-soft)] border border-[var(--accent-red-border)] text-[var(--accent-text)]">
                  {activeSilo.name}
                </span>
              </>
            )}
          </nav>
          {user && !isGuest && (
            <button
              type="button"
              onClick={() => navigate('/dashboard/plan')}
              aria-label="Kobans balance"
              className="ml-auto press-scale min-h-11 px-3 rounded-full bg-[var(--surface)] border border-[var(--border)] inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text)] font-inter-num cursor-pointer"
            >
              <KobanIcon size={16} decorative />
              <span>{Number(balance || 0).toLocaleString()}</span>
            </button>
          )}
        </div>

        {/* 3. HERO GLASS CARD */}
        <section className="library-intro relative overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 opacity-20 dark:opacity-20"
            style={{
              backgroundImage:
                'radial-gradient(currentColor 1px, transparent 1px)',
              backgroundSize: '12px 12px',
            }}
          />
          <div className="relative z-10 space-y-3">
            <h1 className="font-heading text-[26px] sm:text-[28px] leading-tight text-[var(--text)]">
              {activeSilo
                ? `${activeSilo.name} Study Material`
                : 'Study Material Library'}
            </h1>

            {/* Short Inter description: Signed-in vs Signed-out copy */}
            <p className="text-[14px] sm:text-[15px] text-[var(--text-secondary)] font-sans leading-relaxed max-w-2xl">
              {isSignedIn
                ? 'Read and share notes. PDF downloads depend on your plan.'
                : 'Read notes free. Sign in to upload your own. PDF downloads require a paid plan.'}
            </p>

            {/* Full-width red "Upload Study Material" pill with glow */}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleOpenUpload}
                className="boardly-red-pill press-scale w-full sm:w-auto min-h-[44px] px-5 rounded-full text-sm font-bold tracking-wide flex items-center justify-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Upload Study Material</span>
              </button>
              {activeSilo && practiceSubject?.subjectSlug && (
                <Link to={routes.mcqs(activeSilo.slug)} className="btn-outline min-h-11 px-4 inline-flex items-center justify-center text-sm">
                  Practice {practiceSubject.label} MCQs
                </Link>
              )}
            </div>
          </div>
        </section>

        {!hasActiveFilterOrSearch && recentItems.length > 0 && (
          <section className="library-recent" aria-label="Recently opened">
            <div className="library-tools">
              <h2>Recently opened</h2>
              <button type="button" aria-label="Clear recently opened materials" onClick={() => {
                try { sessionStorage.removeItem(shelfKey); } catch { /* Clear the visible shelf too. */ }
                setShelf({ key: shelfKey, ids: [] });
              }}>Clear</button>
            </div>
            <div className="library-track">
              {recentItems.map(item => (
                <Link key={item.id} to={`/material/${buildEntitySlug(item.id, item.title)}`}
                  onClick={() => rememberVisit(item.id)}>
                  <small>{getStudyMaterialSubjectLabel(item)}</small>
                  <strong>{stripMarkdown(item.title) || item.title}</strong>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="material-filter-title" className="rounded-[24px] border border-[var(--border)] bg-[var(--surface-2)] p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="material-filter-title" className="flex items-center gap-2 text-sm font-bold">
              <Filter size={16} aria-hidden="true" /> Find study material
            </h2>
            {hasActiveFilterOrSearch && (
              <button type="button" onClick={resetFilters} className="min-h-11 px-2 text-xs font-bold text-[var(--accent-text)]">
                Clear filters
              </button>
            )}
          </div>
          <label className="min-w-0 rounded-xl bg-[var(--surface)] border border-[var(--border)] min-h-11 px-3 flex items-center gap-2">
            <Search size={16} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <input type="search" value={searchQuery} onChange={(event) => updateFilter('q', event.target.value)}
              placeholder="Search notes, papers or chapters" aria-label="Search study material"
              className="w-full min-w-0 bg-transparent text-base text-[var(--text)] placeholder:text-[var(--text-muted)]" />
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="min-w-0 space-y-1 text-xs font-semibold">Subject
              <select aria-label="Subject" value={activeSilo?.slug || 'all'} className={filterSelectClass} onChange={(event) => selectSubject(event.target.value)}>
                <option value="all">All subjects</option>
                {SUBJECT_SILOS.map((item) => <option value={item.slug} key={item.slug}>{item.name}</option>)}
              </select>
            </label>
            <label className="min-w-0 space-y-1 text-xs font-semibold">Class
              <select aria-label="Class" value={selectedClass} className={filterSelectClass} onChange={(event) => updateFilter('class', event.target.value)}>
                <option value="all">All classes</option>
                {listMaterialFilterValues([...classOptions, selectedClass]).map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="min-w-0 space-y-1 text-xs font-semibold">Board
              <select aria-label="Board" value={selectedBoard} className={filterSelectClass} onChange={(event) => updateFilter('board', event.target.value)}>
                <option value="all">All boards</option>
                {listMaterialFilterValues([...boardOptions, selectedBoard]).map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="min-w-0 space-y-1 text-xs font-semibold">Resource type
              <select aria-label="Resource type" value={selectedType} className={filterSelectClass} onChange={(event) => updateFilter('type', event.target.value)}>
                {RESOURCE_TYPE_OPTIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          </div>
          {!loading && !fetchError && (
            <div className="library-tools">
            <p role="status" className="text-xs text-[var(--text-secondary)]">
              {filteredMaterials.length}{hasNextPage ? '+' : ''} {filteredMaterials.length === 1 && !hasNextPage ? 'resource' : 'resources'}
            </p>
            <button type="button" aria-pressed={compact} onClick={() => setCompact(value => !value)}>Compact view</button>
            </div>
          )}
        </section>

        {/* 6. RESULTS AS GLASS CARDS / SKELETONS / ERROR / EMPTY STATES */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="boardly-glass-card rounded-[26px] p-5 animate-pulse space-y-3"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-3/4 rounded bg-[var(--surface-2)]" />
                    <div className="h-3 w-1/2 rounded bg-[var(--surface-2)]" />
                  </div>
                </div>
                <div className="h-10 w-full rounded-xl bg-[var(--surface-2)]" />
                <div className="h-9 w-full rounded-full bg-[var(--surface-2)]" />
              </div>
            ))}
          </div>
        ) : fetchError ? (
          <div className="boardly-glass-card rounded-[28px] p-8 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-danger mx-auto" />
            <h2 className="text-base font-bold text-[var(--text)]">
              Could not load study material
            </h2>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">{fetchError}</p>
            <button
              type="button"
              onClick={() => void (isFetchNextPageError ? fetchNextPage() : loadMaterials())}
              className="boardly-red-pill press-scale min-h-[48px] px-6 rounded-full text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          </div>
        ) : filteredMaterials.length === 0 && !hasNextPage ? (
          hasActiveFilterOrSearch ? (
            <div className="boardly-glass-card rounded-[28px] p-10 text-center space-y-3">
              <BookOpen className="w-10 h-10 text-[var(--text-muted)] mx-auto" />
              <h2 className="text-base font-bold text-[var(--text)]">
                No study materials match your current filter
              </h2>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Try a broader search or clear one of your filters.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="bg-[var(--surface)] border border-[var(--border)] press-scale min-h-[48px] px-5 rounded-full text-xs font-bold text-[var(--text)] cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="boardly-glass-card rounded-[28px] p-10 text-center space-y-3">
              <BookOpen className="w-10 h-10 text-[var(--text-muted)] mx-auto" />
              <h2 className="text-base font-bold text-[var(--text)]">
                No study material yet. Be the first to share
              </h2>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Upload your notes, past papers, or formula sheets to help students across
                Pakistan.
              </p>
              <button
                type="button"
                onClick={handleOpenUpload}
                className="boardly-red-pill press-scale min-h-[48px] px-6 rounded-full text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Upload</span>
              </button>
            </div>
          )
        ) : (
          <div ref={gridRef} data-compact={compact} className="library-grid grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0 w-full scroll-mt-32">
            {visibleCards}
            {(pageCount > 1 || hasNextPage) && (
              <nav aria-label="Material pages" className="md:col-span-2 flex items-center justify-center gap-3 flex-wrap py-3 text-sm">
                <button type="button" disabled={!page} onClick={()=>goToPage(page-1)} className="rounded-full border px-4 min-h-11 disabled:opacity-40">Previous</button>
                <span aria-live="polite">{page+1} / {Math.max(1, pageCount)}{hasNextPage ? '+' : ''}</span>
                <button type="button" disabled={isFetching || (!hasNextPage && page+1>=pageCount)} onClick={()=>goToPage(page+1)} className="rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] px-5 min-h-11 disabled:opacity-40">{isFetching ? 'Loading…' : page+1 >= pageCount && hasNextPage ? 'Load more' : 'Next'}</button>
              </nav>
            )}
            {filteredMaterials.length > 0 && filteredMaterials.length < materialFirstAfter && (
              <AdSlot
                slotId="material_feed"
                instanceKey="mat-end"
                wrapperClassName="md:col-span-2 mt-2"
              />
            )}
          </div>
        )}
      </div>

      {/* Share Study Resource Popup (Part 3 Bottom Sheet) */}
      {isUploadModalOpen && <React.Suspense fallback={<p role="status">Opening upload…</p>}><PostingWizardModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSubmit={handleWizardSubmit}
      /></React.Suspense>}
    </div>
  );
};

export default MaterialLibraryPage;
