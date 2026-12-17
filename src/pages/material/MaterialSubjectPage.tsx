import React, { useMemo } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';
import { FolderOpen, Download, ArrowRight, FileText, AlertTriangle, RefreshCw } from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { LineLoader } from '@/components/ui/LineLoader';
import { useMaterialFeed } from './useMaterialFeed';
import { formatSubjectName } from '@/constants/taxonomy';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { sanitizeStudentDisplayName, maskPublicUserText, buildEntitySlug } from '@/utils/privacy';
import { stripMarkdown } from '@/utils/stripMarkdown';
import { routes, resolveValidMcqSubject } from '@/utils/routes';
import { COMMONS_POST_TYPES } from '@/types/commons';
import { AdSlot } from '@/components/AdSlot';
import { useAdsConfig } from '@/services/adsConfigService';

export const MaterialSubjectPage: React.FC = () => {
  const { subject = 'physics' } = useParams<{ subject: string }>();
  const location = useLocation();
  const basePrefix: '/material' | '/study-material' = location.pathname.startsWith('/study-material')
    ? '/study-material'
    : '/material';
  const isGeneralOrAll = ['general', 'all'].includes(subject.trim().toLowerCase());
  const resolvedPractice = resolveValidMcqSubject(subject);
  const subjectTitle = isGeneralOrAll ? 'All Subjects' : formatSubjectName(subject);
  const { user } = useAuth();
  const { requireAuth } = useAuthGate();
  const { config: adsConfig } = useAdsConfig();
  const materialFirstAfter = Math.max(1, adsConfig.slots.material_feed?.firstAfter || 4);
  const materialEveryN = Math.max(2, adsConfig.slots.material_feed?.everyN || 6);

  const { data, isPending, isFetching, isError, refetch: loadMaterials } = useMaterialFeed(user?.uid);
  const materials = useMemo(() => {
    const posts = Array.isArray(data?.posts) ? data.posts.filter(p=>p?.id) : [];
    if (isGeneralOrAll) return posts;
    const cleanSub = (resolvedPractice.subjectSlug || subject).toLowerCase().replace(/-/g, ' ');
    return posts.filter((p) => {
      const s = String(p.subject || '').toLowerCase();
      const tags = Array.isArray(p.tags) ? p.tags.map(String) : [];
      const inferred = resolveValidMcqSubject(
        String(p.subject || ''),
        `${p.title || ''} ${p.chapter || ''} ${tags.join(' ')}`,
      );
      return (
        s.includes(cleanSub) ||
        (s.length > 0 && cleanSub.includes(s)) ||
        inferred.subjectSlug === resolvedPractice.subjectSlug ||
        tags.some((t) => t.toLowerCase().includes(cleanSub))
      );
    });
  }, [data, subject, isGeneralOrAll, resolvedPractice.subjectSlug]);
  const gridRef = React.useRef<HTMLDivElement>(null);
  const filterKey = subject;
  const [cursor, setCursor] = React.useState({ key: filterKey, page: 0 });
  const pageCount = Math.ceil(materials.length / 10);
  const page = cursor.key === filterKey ? Math.min(cursor.page, Math.max(0, pageCount - 1)) : 0;
  const goToPage = (next: number) => {
    setCursor({key:filterKey,page:next});
    gridRef.current?.scrollIntoView({block:'start', behavior:'instant'});
  };

  const loading = isPending || (isFetching && !materials.length);
  const loadError = isError && !materials.length;

  const canonicalSubjectSlug = resolvedPractice.subjectSlug || subject.trim().toLowerCase();
  const canonicalPath = isGeneralOrAll ? '/material' : `/material/subject/${canonicalSubjectSlug}`;
  const isLegacyPrefix = basePrefix === '/study-material';
  const shouldNoindex =
    isLegacyPrefix ||
    isGeneralOrAll ||
    !resolvedPractice.subjectSlug ||
    (!loading && (loadError || materials.length === 0));

  return (
    <div className="min-w-0 w-full max-w-full [overflow-wrap:anywhere] min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title={`${subjectTitle} Study Material, Notes & Past Papers — Boardly`}
        description={`Browse free Class 11 & 12 ${subjectTitle} handwritten notes, formula sheets, and solved board past papers on Boardly.`}
        canonicalPath={canonicalPath}
        noindex={shouldNoindex}
      />

      <div className="max-w-5xl mx-auto">
        <Breadcrumbs
          items={[{ label: 'Study Material', href: '/material' }, { label: `${subjectTitle} Material` }]}
        />

        <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6 mb-6 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-4">
          <div>
            <div className="section-chip-red mb-3">
              <FolderOpen size={13} />
              <span>Subject Study Library</span>
            </div>
            <h1 className="font-heading text-3xl sm:text-4xl font-bold text-[var(--text)] mb-2">
              {subjectTitle} Study Material &amp; Notes
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Preview {subjectTitle} notes, formula sheets, and past papers publicly. Sign in to download full
              files.
            </p>
          </div>

          <Link
            to={routes.mcqs(subject)}
            className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex flex-wrap min-w-0 items-center gap-2"
          >
            <span>Practice {resolvedPractice.label} MCQs</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        {loading ? (
          <LineLoader context="generic" variant="section" />
        ) : loadError ? (
          <div className="glass-panel p-10 text-center">
            <AlertTriangle size={28} className="text-danger mx-auto mb-3" />
            <h2 className="font-heading text-xl font-bold text-[var(--text)] mb-2">
              Could not load {subjectTitle} study materials
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mb-6">
              Please check your connection and try again.
            </p>
            <button
              type="button"
              onClick={() => void loadMaterials()}
              className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
          </div>
        ) : materials.length === 0 ? (
          <div className="glass-panel p-10 text-center">
            <FileText size={28} className="text-[var(--text-muted)] mx-auto mb-3" />
            <h2 className="font-heading text-xl font-bold text-[var(--text)] mb-2">
              No {subjectTitle} study materials uploaded yet
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mb-6">
              Explore all study materials or practice {resolvedPractice.label} chapters right away.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link to={basePrefix} className="btn-primary px-5 py-2.5 text-xs font-semibold">
                All Study Material
              </Link>
              <Link to={routes.mcqs(subject)} className="btn-secondary px-5 py-2.5 text-xs font-semibold">
                {resolvedPractice.label} Chapters
              </Link>
            </div>
          </div>
        ) : (
          <div ref={gridRef} className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0 w-full scroll-mt-32">
            {materials.slice(page * 10, page * 10 + 10).map((item, offset) => {
              const idx = page * 10 + offset;
              const slug = buildEntitySlug(item.id, String(item.title || 'Study material'));
              const preview = stripMarkdown(maskPublicUserText(String(item.description || '')).slice(0, 2000));
              const typeMeta = COMMONS_POST_TYPES[item.type] || COMMONS_POST_TYPES.notes;
              const firstFile = Array.isArray(item.files) ? item.files.find(f=>f?.url) : undefined;
              const authorLabel = item.isAnonymous
                ? String(item.anonymousAlias || 'Anonymous Student')
                : sanitizeStudentDisplayName(item.authorName, item.authorUid);
              const itemPos = idx + 1;
              const showFeedAd =
                itemPos === materialFirstAfter ||
                (itemPos > materialFirstAfter && (itemPos - materialFirstAfter) % materialEveryN === 0);

              return (
                <React.Fragment key={item.id}>
                  <div className="rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 flex flex-col justify-between gap-4 w-full max-w-full min-w-0 box-border overflow-x-hidden">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)] block mb-1.5">
                        {typeMeta.badgeLabel}
                      </span>
                      <Link
                        to={`/material/${slug}`}
                        className="boardly-post-title font-heading text-lg font-bold text-[var(--text)] hover:text-[var(--accent-text)] transition-colors block mb-2 min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]"
                      >
                        {String(item.title || 'Study material')}
                      </Link>
                      {preview && (
                        <p className="boardly-post-content text-xs text-[var(--text-secondary)] line-clamp-2 min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word]">
                          {preview}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border)] min-w-0">
                      <span className="text-[11px] text-[var(--text-muted)] truncate min-w-0">
                        By {authorLabel}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          to={`/material/${slug}`}
                          className="btn-secondary px-3 py-1.5 text-xs font-semibold"
                        >
                          Details
                        </Link>
                        {firstFile && (
                          <button
                            type="button"
                            onClick={() =>
                              requireAuth('download this study material', () => {
                                window.open(firstFile.url, '_blank', 'noopener,noreferrer');
                              })
                            }
                            className="btn-primary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download size={12} />
                            <span>Download</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {showFeedAd && (
                    <AdSlot
                      slotId="material_feed"
                      instanceKey={`material-subject-${idx}`}
                      wrapperClassName="md:col-span-2 my-2"
                    />
                  )}
                </React.Fragment>
              );
            })}
            {pageCount > 1 && (
              <nav aria-label="Material pages" className="md:col-span-2 flex items-center justify-center gap-3 flex-wrap py-3 text-sm">
                <button type="button" disabled={!page} onClick={()=>goToPage(page-1)} className="rounded-full border px-4 min-h-11 disabled:opacity-40">Previous</button>
                <span aria-live="polite">{page+1} / {pageCount}</span>
                <button type="button" disabled={page+1>=pageCount} onClick={()=>goToPage(page+1)} className="rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] px-5 min-h-11 disabled:opacity-40">Next</button>
              </nav>
            )}
            {materials.length > 0 && materials.length < materialFirstAfter && (
              <AdSlot
                slotId="material_feed"
                instanceKey="material-subject-end"
                wrapperClassName="md:col-span-2 mt-2"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MaterialSubjectPage;
