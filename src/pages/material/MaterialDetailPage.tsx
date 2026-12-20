import { getStudyMaterialSubjectLabel, getStudyMaterialSubjectSlug } from '@/utils/studyMaterialSubjects';
import { SYLLABUS_MAP } from '@/constants/syllabusMap';
import { publicChapterPosition, publicChapterSlug } from '@/pages/mcqs/publicChapters';
import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useMaterialFeed, MATERIAL_TIMEOUT } from './useMaterialFeed';
import { useParams, Link, useLocation } from 'react-router-dom';
import {
  FileText,
  Download,
  Share2,
  Flag,
  Check,
  BookOpen,
  Eye,
  Lock,
  AlertTriangle,
} from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { GuestUpgradeModal } from '@/components/auth/GuestUpgradeModal';
import { LineLoader } from '@/components/ui/LineLoader';
import { MathText } from '@/components/ui/MathText';
import { CommonsImageAttachment } from '@/components/commons/CommonsImageAttachment';
import { CommonsImageViewerModal } from '@/components/commons/CommonsImageViewerModal';
import { CommonsReportModal } from '@/components/commons/CommonsReportModal';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { GonePage } from '@/pages/GonePage';
import { fetchCommonsPostById } from '@/services/commonsService';
import { downloadCommonsAttachment } from '@/services/commonsUploadService';
import { getStudyMaterialDownloadUrl, getStudyMaterialFileKind, hasStudyMaterialContent } from '@/utils/studyMaterialAttachments';
import { stripMarkdown } from '@/utils/stripMarkdown';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import {
  getLocalPdfDownloadTimestamps,
  recordLocalPdfDownloadTimestamp,
} from '@/services/formulaVaultService';
import {
  computePdfQuotaStatus,
  formatPdfQuotaText,
} from '@/utils/formulaVaultDisplay';
import {
  sanitizeStudentDisplayName,
  maskPublicUserText,
  extractIdFromSlug,
  buildEntitySlug,
} from '@/utils/privacy';
import { routes } from '@/utils/routes';
import { COMMONS_POST_TYPES } from '@/types/commons';
import { MaterialLibraryPage } from './MaterialLibraryPage';

const KNOWN_SUBJECT_SLUGS = new Set([
  'all',
  'general',
  'mathematics',
  'math',
  'maths',
  'physics',
  'chemistry',
  'biology',
  'computer-science',
  'computer',
  'english',
  'urdu',
  'islamiat',
  'pakistan-studies',
  'mdcat',
  'ecat',
  'nust',
  'net',
  'fast',
  'giki',
  'nums',
]);

export const MaterialDetailPage: React.FC = () => {
  const { idSlug, slug, itemId } = useParams<{ idSlug?: string; slug?: string; itemId?: string }>();
  const location = useLocation();
  const basePrefix: '/material' | '/study-material' = location.pathname.startsWith('/study-material')
    ? '/study-material'
    : '/material';
  const rawSlugParam = (idSlug || slug || itemId || '').trim();
  const isSubjectRoute = Boolean(getStudyMaterialSubjectSlug(rawSlugParam)) || KNOWN_SUBJECT_SLUGS.has(rawSlugParam.toLowerCase());
  const materialId = isSubjectRoute ? '' : extractIdFromSlug(rawSlugParam);
  const { user, isGuest, authStatus } = useAuth();
  const { requireAuth } = useAuthGate();
  const effectivePlan = useEffectivePlan();

  const detail = useQuery({
    queryKey: ['material-detail', user?.uid ?? null, materialId],
    enabled: Boolean(materialId && !isSubjectRoute),
    queryFn: async ({ signal }) => {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal.addEventListener('abort', cancel, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          fetchCommonsPostById(materialId, controller.signal),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error('Material request timed out'));
              cancel();
            }, MATERIAL_TIMEOUT);
          }),
        ]);
      } catch (error) {
        if (!signal.aborted) console.error('[material] detail request failed', error);
        throw error;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
      }
    },
    networkMode: 'always', retry: false, staleTime: 60000, refetchOnWindowFocus: false,
  });
  const material = detail.data;
  const status = !materialId ? 'not_found' : detail.isPending ? 'loading' : detail.isError ? 'error'
    : !material ? 'not_found' : material.isHidden || ('status' in material && material.status === 'removed') ? 'gone' : 'ready';
  const related = useMaterialFeed(user?.uid, '', 'all', status === 'ready');
  const relatedMaterials = React.useMemo(() =>
    (related.data?.pages[0]?.posts ?? []).filter(post => post.id !== material?.id).slice(0, 4),
    [related.data, material?.id]);
  const [copied, setCopied] = useState(false);
  const [viewerImage, setViewerImage] = useState<{ url: string; name?: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [activeFile, setActiveFile] = useState<number | null>(null);
  const transfer = React.useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<{ url: string; index: number; uid: string; id: string } | null>(null);
  useEffect(() => {
    setPreview(null);
    setDownloadNotice(null);
    setActiveFile(null);
    return () => { transfer.current?.abort(); transfer.current = null; };
  }, [materialId, user?.uid, isGuest]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);
  const [guestUpgradeOpen, setGuestUpgradeOpen] = useState(false);

  useEffect(() => { setViewerImage(null); }, [materialId]);

  if (isSubjectRoute) {
    return <MaterialLibraryPage />;
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6 flex items-center justify-center">
        <LineLoader context="generic" variant="section" />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6 flex items-center justify-center">
        <div className="glass-panel p-8 max-w-md w-full text-center">
          <AlertTriangle size={28} className="text-danger mx-auto mb-3" />
          <h1 className="font-heading text-xl font-bold text-[var(--text)] mb-2">Could not load study material</h1>
          <p className="text-xs text-[var(--text-secondary)] mb-6">
            Please check your connection and try again.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void detail.refetch()}
              className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Retry</span>
            </button>
            <Link to={basePrefix} className="btn-secondary px-5 py-2.5 text-xs font-semibold">
              Back to Study Material
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'gone') {
    return <GonePage />;
  }

  if (status === 'not_found' || !material) {
    return <NotFoundPage />;
  }

  const canonicalSlug = buildEntitySlug(material.id, material.title);
  const canonicalPath = `/commons/post/${canonicalSlug}`;
  const typeMeta = COMMONS_POST_TYPES[material.type] || COMMONS_POST_TYPES.notes;
  const uploaderName = material.isAnonymous
    ? material.anonymousAlias || 'Anonymous Student'
    : sanitizeStudentDisplayName(material.authorName, material.authorUid);

  const files = (Array.isArray(material.files) ? material.files : []).flatMap((file) => {
    if (!file) return [];
    const url = getStudyMaterialDownloadUrl(file);
    return url ? [{ ...file, url, downloadUrl: url }] : [];
  });
  const notesText = maskPublicUserText(material.description);
  const hasContent = hasStudyMaterialContent(stripMarkdown(material.title) || material.title, stripMarkdown(notesText) || notesText, files.length);
  const resourceLabel = hasContent ? typeMeta.badgeLabel : 'Incomplete resource';
  const noNotesMessage = 'This resource does not have notes or attachments yet.';
  const imageFiles = files.filter((file) => getStudyMaterialFileKind(file) === 'IMG');
  const docFiles = files.filter((file) => getStudyMaterialFileKind(file) !== 'IMG');

  const practiceTarget = routes.practiceFromMaterial(material);
  const syllabus = practiceTarget.subjectSlug ? SYLLABUS_MAP[practiceTarget.subjectSlug] : undefined;
  const chapterNames = syllabus
    ? [...syllabus.chaptersClass11, ...syllabus.chaptersClass12].map(chapter => chapter.name)
    : [];
  const exactChapter = material.chapter && chapterNames[publicChapterPosition(chapterNames, material.chapter)];
  const practiceHref = exactChapter ? practiceTarget.href + '/' + publicChapterSlug(exactChapter) : practiceTarget.href;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LearningResource',
    name: material.title,
    description: hasContent ? notesText : noNotesMessage,
    learningResourceType: resourceLabel,
    educationalLevel: material.target || 'Class 11 & 12 / University Entrance',
    author: {
      '@type': 'Person',
      name: uploaderName,
    },
    url: `https://boardly.cfd${canonicalPath}`,
  };

  return (
    <div
      data-student-page="material-detail"
      className="min-h-screen w-full max-w-full min-w-0 box-border overflow-x-hidden bg-[var(--bg)] text-[var(--text)] pt-28 pb-[calc(96px+env(safe-area-inset-bottom,0px))] px-4 sm:px-6"
    >
      <PageMeta
        title={`${material.title} — ${practiceTarget.subjectSlug ? practiceTarget.label : material.subject || 'Study Material'}${hasContent ? ' Study Material' : ''}`}
        description={
          hasContent ? notesText.slice(0, 155) ||
          `View ${material.title} (${resourceLabel}) for ${practiceTarget.label || 'exam'} preparation on Boardly.` : noNotesMessage
        }
        canonicalPath={canonicalPath}
        noindex={true}
        ogType="article"
        jsonLd={jsonLd}
      />

      <div className="boardly-feed-container max-w-3xl mx-auto w-full min-w-0 box-border overflow-x-hidden">
        <Breadcrumbs
          items={[
            { label: 'Study Material', href: '/material' },
            ...(practiceTarget.subjectSlug
              ? [
                  {
                    label: practiceTarget.label,
                    href: routes.studyMaterial(practiceTarget.subjectSlug, '/material'),
                  },
                ]
              : []),
            { label: material.title },
          ]}
        />

        <article className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] [overflow-wrap:anywhere] p-4 sm:p-9 mb-8 w-full max-w-full min-w-0 box-border overflow-x-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 min-w-0">
            <div className="section-chip-red">
              <FileText size={13} />
              <span>{resourceLabel}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}${canonicalPath}`);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="glass-pill px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check size={13} className="text-emerald-500 dark:text-emerald-400" /> : <Share2 size={13} />}
                <span>{copied ? 'Link Copied' : 'Share'}</span>
              </button>

              <button
                type="button"
                onClick={() => requireAuth('report this study material', () => setReportOpen(true))}
                className="glass-pill px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Flag size={13} />
                <span>Report</span>
              </button>
            </div>
          </div>

          <h1 className="boardly-post-title font-heading text-2xl sm:text-3xl font-bold text-[var(--text)] mb-3 min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]">
            <MathText text={stripMarkdown(material.title) || material.title} />
          </h1>

          {/* Public Metadata Table */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6 min-w-0">
            <div className="rounded-2xl bg-[var(--surface-2)] p-3.5 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Subject
              </span>
              <span className="text-xs sm:text-sm font-bold text-[var(--text)] truncate block">
                {getStudyMaterialSubjectLabel(material)}
              </span>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] p-3.5 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Resource Type
              </span>
              <span className="text-xs sm:text-sm font-bold text-[var(--text)] truncate block">
                {resourceLabel}
              </span>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] p-3.5 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Uploader
              </span>
              <span className="text-xs sm:text-sm font-bold text-[var(--text)] truncate block">
                {uploaderName}
              </span>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] p-3.5 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Attachments
              </span>
              <span className="text-xs sm:text-sm font-bold text-[var(--text)] truncate block">
                {files.length > 0 ? `${files.length} File(s)` : 'No attachments'}
              </span>
            </div>
          </div>

          {/* Public Description / Preview */}
          {!hasContent && <p className="mb-6 text-sm text-[var(--text-muted)]">{noNotesMessage}</p>}
          {hasContent && notesText && (
            <div className="rounded-2xl bg-[var(--surface-2)] p-4 sm:p-5 mb-6 min-w-0 max-w-full overflow-x-hidden">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                <Eye size={14} className="text-[var(--accent-text)]" />
                <span>Public Overview &amp; Notes Preview</span>
              </div>
              <div className="boardly-post-content text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]">
                <MathText text={notesText} block />
              </div>
            </div>
          )}

          {/* Public Image Previews */}
          {imageFiles.length > 0 && (
            <div className="space-y-3 mb-6 w-full max-w-full min-w-0">
              {imageFiles.map((file, idx) => (
                <CommonsImageAttachment
                  key={idx}
                  file={file}
                  authorUid={material.isAnonymous ? null : material.authorUid}
                  onOpenViewer={(url, name) =>
                    setViewerImage({ url, name: name || material.title })
                  }
                />
              ))}
            </div>
          )}

          {/* Downloadable Files Section (Requires Login) */}
          <div className="space-y-3 w-full max-w-full min-w-0">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {docFiles.length > 0 ? 'Download Files' : 'Discussion'}
            </h2>
            {docFiles.length > 0 ? (
              docFiles.map((file, idx) => (
                <div
                  key={idx}
                  className="glass-row flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                      <FileText size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        title={file.name}
                        className="text-sm font-bold text-[var(--text)] break-words hyphens-none [word-break:normal] line-clamp-2"
                      >
                        {file.name}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {file.type || 'Document'} ·{' '}
                        {file.size ? `${(file.size / 1024).toFixed(1)} KB` : 'Verified Resource'}
                      </p>
                    </div>
                  </div>

                  {preview && user && !isGuest && preview.uid === user.uid && preview.id === materialId && preview.index === idx && (
                    <a href={preview.url} target="_blank" rel="noopener noreferrer"
                      className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-center text-xs font-semibold text-[var(--accent-text)]">
                      Open PDF
                    </a>
                  )}
                  {authStatus === 'loading' ? (
                    <span role="status" className="text-xs text-[var(--text-muted)]">Checking sign-in…</span>
                  ) : user && !isGuest ? (
                    <button
                      type="button"
                      onClick={async () => {
                        setDownloadNotice(null);
                        const isPdf = getStudyMaterialFileKind(file) === 'PDF';
                        if (isPdf && !effectivePlan.isSuperAdmin) {
                          if (effectivePlan.status !== 'ready') {
                            setDownloadNotice(effectivePlan.status === 'loading' ? 'Checking your plan. Try again in a moment.' : 'Could not check your plan. Refresh this page and try again.');
                            return;
                          }
                          const now = Date.now();
                          const quota = computePdfQuotaStatus(
                            effectivePlan.plan, getLocalPdfDownloadTimestamps(user.uid, now), now
                          );
                          if (quota.limit <= 0) {
                            setDownloadNotice('PDF downloads are not included on Free. Upgrade to a paid plan to download.');
                            return;
                          }
                          if (quota.left <= 0) {
                            setDownloadNotice(`Hourly PDF download limit reached (${quota.limit}/hr). Next download available in ${quota.nextInMin} min.`);
                            return;
                          }
                        }

                        if (transfer.current) return;
                        const controller = new AbortController();
                        transfer.current = controller;
                        setActiveFile(idx);
                        try {
                          if (file.url.startsWith('/api/')) {
                            // Same-origin only: the helper attaches an account token.
                            await downloadCommonsAttachment({
                              name: file.name, url: file.url, expectedUid: user.uid,
                              signal: controller.signal,
                              onPdfReady: isPdf ? pdf => setPreview({
                                url: URL.createObjectURL(pdf), index: idx, uid: user.uid, id: materialId,
                              }) : undefined,
                            });
                          } else {
                            const link = document.createElement('a');
                            link.href = file.url;
                            link.target = '_blank';
                            link.rel = 'ugc nofollow noopener noreferrer';
                            document.body.appendChild(link);
                            link.click();
                            link.remove();
                          }
                          if (isPdf && !effectivePlan.isSuperAdmin) {
                            const now = Date.now();
                            setDownloadNotice(formatPdfQuotaText(computePdfQuotaStatus(
                              effectivePlan.plan, recordLocalPdfDownloadTimestamp(user.uid, now), now
                            )));
                          }
                        } catch (error) {
                          if (!controller.signal.aborted) setDownloadNotice(
                            error instanceof Error && error.message === 'Please sign in again'
                              ? 'Your session expired. Sign in again to download.'
                              : 'Could not download this file. Please try again.'
                          );
                        } finally {
                          if (transfer.current === controller) {
                            transfer.current = null;
                            setActiveFile(null);
                          }
                        }
                      }}
                      disabled={activeFile !== null || (getStudyMaterialFileKind(file) === 'PDF' && !effectivePlan.isSuperAdmin && effectivePlan.status === 'loading')}
                      aria-busy={activeFile === idx}
                      className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                    >
                      <Download size={15} />
                      <span aria-live="polite">{activeFile === idx ? 'Downloading…'
                        : getStudyMaterialFileKind(file) === 'PDF' && !effectivePlan.isSuperAdmin && effectivePlan.status === 'loading'
                          ? 'Checking plan…' : 'Download File'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (isGuest) setGuestUpgradeOpen(true);
                        else requireAuth('download this study material file');
                      }}
                      className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                    >
                      <Lock size={14} />
                      <span>{isGuest ? 'Create account to download' : 'Sign in to download'}</span>
                    </button>
                  )}
                </div>
              ))
            ) : (
              <div className="rounded-2xl bg-[var(--surface-2)] p-4 flex flex-wrap items-center justify-between gap-4 min-w-0">
                <span className="text-xs text-[var(--text-secondary)] min-w-0">
                  No downloadable files attached. You can still read the discussion in Commons.
                </span>
                <Link
                  to={`/commons/post/${canonicalSlug}`}
                  className="btn-secondary px-4 py-2 text-xs font-semibold shrink-0"
                >
                  Open in Commons →
                </Link>
              </div>
            )}
            {downloadNotice && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-[var(--text)]">
                <span>{downloadNotice}</span>
                {effectivePlan.plan === 'free' && (
                  <Link
                    to="/dashboard/plans"
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    View Plans →
                  </Link>
                )}
              </div>
            )}
          </div>
        </article>

        {/* Related Practice Link */}
        <div className="glass-panel p-5 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-4 mb-8 w-full max-w-full min-w-0 box-border overflow-x-hidden">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <BookOpen size={20} className="text-[var(--accent-text)] shrink-0" />
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-lg font-bold text-[var(--text)]">
                Practice {practiceTarget.label} MCQs
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Test your understanding with chapter-by-chapter MCQs and step-by-step KaTeX derivations.
              </p>
            </div>
          </div>
          <Link
            to={practiceHref}
            className="btn-primary px-5 py-2.5 text-xs font-semibold shrink-0"
          >
            Practice {practiceTarget.label} →
          </Link>
        </div>

        {/* Related Study Materials */}
        {relatedMaterials.length > 0 && (
          <section className="glass-panel p-5 sm:p-8 w-full max-w-full min-w-0 box-border overflow-x-hidden">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-heading text-xl font-bold text-[var(--text)]">
                More Study Materials in Library
              </h2>
              <Link
                to={basePrefix}
                className="text-xs text-[var(--accent-text)] hover:underline font-semibold shrink-0"
              >
                Browse All →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
              {relatedMaterials.map((rm) => (
                <Link
                  key={rm.id}
                  to={routes.studyMaterialItem(rm.id, rm.title, basePrefix)}
                  className="boardly-post-card glass-card-interactive p-4 block min-w-0 max-w-full box-border overflow-x-hidden"
                >
                  <span className="text-[11px] text-[var(--accent-text)] font-semibold uppercase">
                    {rm.subject || 'Study Material'}
                  </span>
                  <h3 className="boardly-post-title text-sm font-bold text-[var(--text)] mt-1 line-clamp-2 [overflow-wrap:anywhere] [word-break:break-word]">{rm.title}</h3>
                  <p className="boardly-post-content text-xs text-[var(--text-secondary)] mt-1 line-clamp-2 [overflow-wrap:anywhere] [word-break:break-word]">
                    {maskPublicUserText(rm.description)}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {isGuest && guestUpgradeOpen && (
        <GuestUpgradeModal isOpen onClose={() => setGuestUpgradeOpen(false)} onUpgraded={() => setGuestUpgradeOpen(false)} />
      )}
      <CommonsImageViewerModal
        isOpen={Boolean(viewerImage)}
        imageUrl={viewerImage?.url || null}
        imageAlt={viewerImage?.name || material.title}
        onClose={() => setViewerImage(null)}
      />

      <CommonsReportModal
        post={material}
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        reporterUid={user?.uid || null}
      />
    </div>
  );
};

export default MaterialDetailPage;
