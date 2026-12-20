import './vaultCards.css';
import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation, useParams, Link } from 'react-router-dom';
import { navigateToParentRoute } from '@/utils/navigationParentMap';
import { containFormulaDialogFocus } from '@/utils/formulaDialogFocus';
import {
  ArrowLeft,
  Search,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Download,
  Flag,
  Lock,
  Maximize2,
  Share2,
  Bookmark,
} from 'lucide-react';
import { BOARDLY_PLANS } from '@/lib/planTier';
import { useAuth } from '../../contexts/AuthContext';
import {
  D1FormulaCategoryRow,
  D1FormulaChapterRow,
  D1FormulaItemRow,
} from '../../constants/formulaVaultSeed';
import { NotFoundPage } from '../NotFoundPage';
import { PageMeta } from '@/components/ui/PageMeta';
import {
  fetchFormulaVaultOverview,
  fetchFormulaItems,
  fetchChapterFormulas,
  fetchFormulaPdfQuota,
  consumeFormulaPdfQuota,
  toggleFormulaBookmark,
  submitFormulaReport,
  type FormulaItemEnriched,
} from '../../services/formulaVaultService';
import {
  formulaBookmarkButtonState,
  runFormulaBookmarkUpdate,
  type PendingFormulaBookmark,
} from '../../utils/formulaBookmarkFeedback';
import { MathText, ensureKatexLoaded } from '../../components/ui/MathText';
import {
  stripLeadingChapterNumber,
  splitCompoundFormulaLatex,
  buildEnlargedFormulaPool,
  getFormulaTopicAccent,
  hexToRgba,
  normalizeFormulaRecord,
  sortNormalizedFormulas,
  computePdfQuotaStatus,
  formatPdfQuotaText,
  type NormalizedFormulaRecord,
  type FormulaPdfPlanTier,
} from '../../utils/formulaVaultDisplay';
import { createFormulaSearchIndex, distinctFormulaCards, formulaDisplayTitle, formulaSearchTokens, groupFormulaChapters, matchingFormulas } from '../../utils/formulaVaultSearch';
import { useEffectivePlan } from '../../hooks/useEffectivePlan';
import { useBodyScrollLock, safetyCleanupScrollLocks } from '../../utils/scrollLock';
import { AdSlot } from '@/components/AdSlot';
import { useAdsConfig } from '@/services/adsConfigService';

/**
 * Renders KaTeX formulas without clipping or visible scrollbars on cards or in the enlarged popup:
 * - Splits compound multi-clause formulas so clauses wrap cleanly across lines.
 * - Measures true unscaled KaTeX width after render, font load, window resize, and popup open.
 * - Scales down wide equations via CSS transform while keeping them centered; formulas that
 *   already fit stay at their original size.
 */
interface FormulaFitState {
  scale: number;
  contentWidth: number | null;
  scaledHeight: number | null;
}

const DEFAULT_FORMULA_FIT: FormulaFitState = {
  scale: 1,
  contentWidth: null,
  scaledHeight: null,
};

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const FitFormulaMath: React.FC<{
  latex: string;
  className?: string;
  variant?: 'card' | 'enlarged';
}> = ({ latex, className, variant = 'card' }) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const isScaledRef = useRef(false);
  const [fit, setFit] = useState<FormulaFitState>(DEFAULT_FORMULA_FIT);

  const segments = useMemo(() => splitCompoundFormulaLatex(latex), [latex]);
  const horizontalSafety = variant === 'enlarged' ? 12 : 8;

  const measureAndFit = useCallback(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const styles =
      typeof window !== 'undefined' ? window.getComputedStyle(outer) : null;
    const padX = styles
      ? (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0)
      : 0;
    const containerInnerWidth = Math.max(0, outer.clientWidth - padX);
    const availableWidth = Math.max(0, containerInnerWidth - horizontalSafety);
    if (!availableWidth) return;

    const segmentNodes = inner.querySelectorAll<HTMLElement>('[data-formula-segment="true"]');
    let widestNatural = 0;

    if (segmentNodes.length > 0) {
      segmentNodes.forEach((node) => {
        let segWidth = Math.max(node.scrollWidth, node.offsetWidth);
        const katexEls = node.querySelectorAll<HTMLElement>('.katex-html, .katex');
        katexEls.forEach((el) => {
          const w = Math.max(el.scrollWidth, el.offsetWidth);
          if (w > segWidth) segWidth = w;
        });
        if (segWidth > widestNatural) widestNatural = segWidth;
      });
    } else {
      widestNatural = Math.max(inner.scrollWidth, inner.offsetWidth);
    }

    if (!isScaledRef.current && inner.scrollWidth > containerInnerWidth) {
      widestNatural = Math.max(widestNatural, inner.scrollWidth);
    }

    if (!widestNatural || widestNatural <= availableWidth) {
      isScaledRef.current = false;
      setFit((prev) =>
        prev.scale === 1 && prev.contentWidth === null && prev.scaledHeight === null
          ? prev
          : DEFAULT_FORMULA_FIT
      );
      return;
    }

    const contentWidth = Math.ceil(widestNatural) + 8;
    const nextScale = Math.max(
      0.25,
      Math.min(1, Number((availableWidth / contentWidth).toFixed(4)))
    );
    const naturalHeight = Math.max(inner.scrollHeight, inner.offsetHeight);
    const nextScaledHeight =
      naturalHeight > 0 ? Math.ceil(naturalHeight * nextScale) + 8 : null;

    isScaledRef.current = nextScale < 0.999 && nextScaledHeight !== null;

    setFit((prev) => {
      if (
        Math.abs(prev.scale - nextScale) < 0.002 &&
        prev.contentWidth === contentWidth &&
        prev.scaledHeight === nextScaledHeight
      ) {
        return prev;
      }
      return {
        scale: nextScale,
        contentWidth,
        scaledHeight: nextScaledHeight,
      };
    });
  }, [horizontalSafety]);

  useIsomorphicLayoutEffect(() => {
    let active = true;
    let rafId = 0;

    const scheduleMeasure = () => {
      if (!active || typeof window === 'undefined') return;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (active) measureAndFit();
      });
    };

    measureAndFit();
    scheduleMeasure();

    // Catch modal portal transitions and late KaTeX layout settles
    const t1 = typeof window !== 'undefined' ? window.setTimeout(scheduleMeasure, 60) : 0;
    const t2 = typeof window !== 'undefined' ? window.setTimeout(scheduleMeasure, 220) : 0;

    void ensureKatexLoaded().then(() => {
      scheduleMeasure();
    });
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        scheduleMeasure();
      });
    }

    const outer = outerRef.current;
    const inner = innerRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleMeasure());
      if (outer) ro.observe(outer);
      if (inner) ro.observe(inner);
    }

    let mo: MutationObserver | null = null;
    if (inner && typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(() => scheduleMeasure());
      mo.observe(inner, { childList: true, subtree: true, characterData: true });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleMeasure, { passive: true });
      window.addEventListener('orientationchange', scheduleMeasure, { passive: true });
    }

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        if (rafId) window.cancelAnimationFrame(rafId);
        window.clearTimeout(t1);
        window.clearTimeout(t2);
        window.removeEventListener('resize', scheduleMeasure);
        window.removeEventListener('orientationchange', scheduleMeasure);
      }
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [latex, variant, measureAndFit]);

  const isScaled =
    fit.scale < 0.999 &&
    fit.contentWidth !== null &&
    fit.scaledHeight !== null &&
    fit.scaledHeight > 0;

  return (
    <div
      ref={outerRef}
      className={`formula-math-fit formula-math-scroll relative w-full ${className || ''}`}
      style={isScaled && fit.scaledHeight ? { height: `${fit.scaledHeight}px` } : undefined}
    >
      <div
        ref={innerRef}
        style={
          isScaled && fit.contentWidth !== null
            ? {
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: `${fit.contentWidth}px`,
                transform: `translate(-50%, -50%) scale(${fit.scale})`,
                transformOrigin: 'center center',
              }
            : {
                width: '100%',
              }
        }
        className="mx-auto flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5"
      >
        {segments.map((seg, idx) => (
          <div
            key={idx}
            data-formula-segment="true"
            className="inline-flex items-center justify-center max-w-none shrink-0"
          >
            <MathText text={`$$${seg}$$`} />
          </div>
        ))}
      </div>
    </div>
  );
};

const VISIBLE_CHUNK_SIZE = 30;

type DownloadScope = 'topic' | 'chapter' | 'subject' | 'all';

interface FormulaCardItemProps {
  recall: boolean;
  onTag: (tag: string) => void;
  record: NormalizedFormulaRecord;
  isSaved: boolean;
  pendingSave: PendingFormulaBookmark | null;
  onCopyLatex: (record: NormalizedFormulaRecord) => void;
  onToggleSave: (record: NormalizedFormulaRecord, isSaved: boolean) => void;
  onEnlarge: (record: NormalizedFormulaRecord, trigger: HTMLElement) => void;
}

const FormulaCardItem = React.memo(function FormulaCardItem({
  recall,
  onTag,
  record,
  isSaved,
  pendingSave,
  onCopyLatex,
  onToggleSave,
  onEnlarge,
}: FormulaCardItemProps) {
  const [revealed, setRevealed] = useState(false);
  const concealed = recall && !revealed;
  const accent = getFormulaTopicAccent(record.topic);
  const gridTint = hexToRgba(accent, 0.13);
  const saveButton = formulaBookmarkButtonState(record.id, record.title, isSaved, pendingSave);

  return (
    <section
      className="fl-card vault-card"
      style={
        {
          '--ac': accent,
          '--gr': gridTint,
        } as React.CSSProperties
      }
    >
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 [overflow-wrap:anywhere] text-[16px] font-bold leading-snug text-[var(--fl-ink)] break-words">
            {record.title}
          </h3>
          <button
            type="button"
            disabled={concealed}
            onClick={(event) => onEnlarge(record, event.currentTarget)}
            aria-label={`Enlarge ${record.title}`}
            className="shrink-0 w-11 h-11 rounded-xl border border-[var(--border)] flex items-center justify-center text-[var(--fl-mut)] hover:text-[var(--fl-ink)] hover:bg-[var(--fl-bg)] transition-colors"
            title="Expand formula"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="fl-muted mt-0.5 whitespace-normal [overflow-wrap:anywhere]">
          {Array.from(new Set([record.chapter, record.topic, record.subtopic]
            .map(part => part?.trim()).filter(Boolean))).join(' · ')}
        </div>
      </div>

      {concealed ? (
        <button type="button" className="vault-reveal" onClick={() => setRevealed(true)}
          aria-label={`Reveal formula for ${record.title}`}>Reveal formula</button>
      ) : (
      <>
      <div
        role="button"
        tabIndex={0}
        onClick={(event) => onEnlarge(record, event.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onEnlarge(record, e.currentTarget);
          }
        }}
        aria-label={`View ${record.title} larger`}
        className="fl-fx"
      >
        <FitFormulaMath
          latex={record.formula_latex}
          variant="card"
          className="text-[1.06rem] sm:text-[1.12rem]"
        />
      </div>

      {record.note && (
        <details className="vault-note">
          <summary>Explanation</summary>
          <p>{record.note}</p>
        </details>
      )}
      {recall && <button type="button" className="vault-hide" onClick={() => setRevealed(false)}>Hide formula</button>}
      </>
      )}

      {record.tags.length > 0 && (
        <div className="fl-tags" aria-label="Search tags">
          {record.tags.map((tag) => (
            <button type="button" key={tag} onClick={() => onTag(tag)} aria-label={`Search for ${tag}`}>#{tag}</button>
          ))}
        </div>
      )}

      <div className="fl-row">
        <button
          type="button"
          className="fl-pl"
          disabled={concealed}
          onClick={() => onCopyLatex(record)}
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Copy LaTeX</span>
        </button>
        <span className="flex-1" />
        <button
          type="button"
          className="fl-sq"
          aria-pressed={isSaved}
          aria-label={saveButton.label}
          aria-busy={saveButton.busy}
          aria-disabled={saveButton.disabled}
          onClick={() => onToggleSave(record, isSaved)}
        >
          <Bookmark className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} />
          <span>{saveButton.text}</span>
        </button>
      </div>
    </section>
  );
});

export const FormulaVaultPage: React.FC = () => {
  const { user, isGuest } = useAuth();
  // The Saved tab and download allowance belong to this account.
  return <AccountFormulaVault key={`${isGuest ? 'guest' : 'account'}:${user?.uid ?? ''}`} />;
};

const AccountFormulaVault: React.FC = () => {
  const { user, profile, isGuest, isAdmin, isSuperAdmin, authStatus } = useAuth();
  const effectivePlan = useEffectivePlan();
  const { config: adsConfig } = useAdsConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const { formulaId: routeFormulaId } = useParams<{ formulaId?: string }>();

  const isSignedIn = Boolean(user && !isGuest);
  const hasPdfIdentity = Boolean(user?.uid);
  const role = profile?.role;
  const isAdminUser =
    Boolean(isAdmin || isSuperAdmin) ||
    role === 'admin' ||
    role === 'superadmin' ||
    effectivePlan.isSuperAdmin ||
    String(user?.email || '').trim().toLowerCase() === 'shsvirtualadmin@gmail.com';

  const resolvedPlanTier: FormulaPdfPlanTier = useMemo(() => {
    if (!hasPdfIdentity) return 'free';
    if (isAdminUser || effectivePlan.isMax || effectivePlan.planTier === 'max') return 'max';
    if (effectivePlan.isPlus || effectivePlan.planTier === 'plus') return 'plus';
    if (effectivePlan.isPro || effectivePlan.planTier === 'pro') return 'pro';
    return 'free';
  }, [
    hasPdfIdentity,
    isAdminUser,
    effectivePlan.isMax,
    effectivePlan.isPlus,
    effectivePlan.isPro,
    effectivePlan.planTier,
  ]);

  const formulaFeedEveryN = Math.max(2, adsConfig.slots.formula_feed?.everyN || 6);

  // Data state
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categories, setCategories] = useState<D1FormulaCategoryRow[]>([]);
  const [chapters, setChapters] = useState<D1FormulaChapterRow[]>([]);
  const [rawFormulas, setRawFormulas] = useState<FormulaItemEnriched[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [pendingSave, setPendingSave] = useState<PendingFormulaBookmark | null>(null);
  const pendingSaveRef = useRef<PendingFormulaBookmark | null>(null);

  // Filter state (hierarchy: subject > topic > subtopic)
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [selectedSubtopic, setSelectedSubtopic] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInCurrentSection, setSearchInCurrentSection] = useState(false);
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(VISIBLE_CHUNK_SIZE);

  // Real hourly PDF quota state (synced with D1 / API)
  const [quotaTimestamps, setQuotaTimestamps] = useState<number[]>([]);
  const [serverPlanTier, setServerPlanTier] = useState<FormulaPdfPlanTier | null>(null);
  const [quotaTick, setQuotaTick] = useState(0);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfLimitDialog, setPdfLimitDialog] = useState<{
    headline: string;
    message: string;
    targetHash: string;
    canUpgrade: boolean;
  } | null>(null);

  // Download sheet modal state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetScope, setSheetScope] = useState<DownloadScope>('topic');
  const [sheetSubtopics, setSheetSubtopics] = useState<Set<string>>(new Set());
  const [sheetIncludeNotes, setSheetIncludeNotes] = useState(true);

  // Enlarged formula modal + Report state
  const [enlargedFormula, setEnlargedFormula] = useState<{
    formula: D1FormulaItemRow;
    chapterTitle: string;
    chapterNo: number;
    categoryName: string;
    topic: string;
    subtopic: string;
    pool: D1FormulaItemRow[];
  } | null>(null);
  const [formulaNotFound, setFormulaNotFound] = useState(false);
  const [copiedType, setCopiedType] = useState<'latex' | 'plain' | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Wrong formula');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Toast state
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const enlargedDialogRef = useRef<HTMLDivElement>(null);
  const enlargedCloseRef = useRef<HTMLButtonElement>(null);
  const enlargedTriggerRef = useRef<HTMLElement | null>(null);
  const formulaSearchRef = useRef<HTMLInputElement>(null);
  const [recall, setRecall] = useState(false);
  const searchTag = useCallback((tag: string) => {
    setSearchQuery(tag);
    setSearchInCurrentSection(false);
    formulaSearchRef.current?.scrollIntoView({ block: 'center' });
  }, []);
  const enlargePoolRequestSeqRef = useRef(0);
  const chapterPoolCacheRef = useRef<Map<string, D1FormulaItemRow[]>>(new Map());

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      safetyCleanupScrollLocks();
    };
  }, []);

  useBodyScrollLock(Boolean(enlargedFormula) || sheetOpen);

  // Refresh rolling-hour countdown once per minute while page is open
  useEffect(() => {
    const id = window.setInterval(() => setQuotaTick((t) => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Load the overview and live formulas after auth has settled.
  const loadLibrary = useCallback(async () => {
    if (authStatus === 'loading') return;
    setLoading(true);
    setLoadError(null);
    try {
      const [overview, items] = await Promise.all([fetchFormulaVaultOverview(), fetchFormulaItems()]);
      setCategories(overview.categories || []);
      setChapters(overview.chapters || []);
      setRawFormulas(items || []);
      setBookmarkedIds(new Set(overview.bookmarkedIds || []));
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load formulas right now.');
    } finally {
      setLoading(false);
    }
  }, [authStatus]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  // Only the latest quota read can update this account's allowance.
  useEffect(() => {
    if (authStatus === 'loading') return;
    if (!hasPdfIdentity) {
      setQuotaTimestamps([]);
      setServerPlanTier('free');
      return;
    }
    let current = true;
    void fetchFormulaPdfQuota(resolvedPlanTier)
      .then((q) => {
        if (!current) return;
        setQuotaTimestamps(q.timestamps || []);
        setServerPlanTier(q.planTier);
      })
      .catch(() => {});
    return () => { current = false; };
  }, [authStatus, hasPdfIdentity, resolvedPlanTier, user?.uid]);

  const effectiveQuotaPlanTier: FormulaPdfPlanTier = useMemo(() => {
    if (!hasPdfIdentity) return 'free';
    if (isAdminUser) return 'max';
    if (serverPlanTier === 'max' || resolvedPlanTier === 'max') return 'max';
    if (serverPlanTier === 'plus' || resolvedPlanTier === 'plus') return 'plus';
    if (serverPlanTier === 'pro' || resolvedPlanTier === 'pro') return 'pro';
    return 'free';
  }, [hasPdfIdentity, isAdminUser, serverPlanTier, resolvedPlanTier]);

  const quotaStatus = useMemo(() => {
    void quotaTick;
    return computePdfQuotaStatus(effectiveQuotaPlanTier, quotaTimestamps, Date.now());
  }, [effectiveQuotaPlanTier, quotaTimestamps, quotaTick]);

  const quotaText = useMemo(() => formatPdfQuotaText(quotaStatus), [quotaStatus]);

  // Normalize all formulas into subject > chapter > topic > subtopic
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const chapterMap = useMemo(
    () => new Map(chapters.map((c) => [c.id, c])),
    [chapters]
  );

  const normalizedFormulas = useMemo<NormalizedFormulaRecord[]>(() => {
    return rawFormulas
      .map((item) => {
        const cat = categoryMap.get(item.category_id);
        const ch = chapterMap.get(item.chapter_id);
        return normalizeFormulaRecord(item, {
          subjectName: item.category_name || cat?.name || 'Formulas',
          chapterTitle: item.chapter_title || ch?.title || 'General',
          chapterNo: item.chapter_no ?? ch?.chapter_no ?? 1,
        });
      })
      .sort(sortNormalizedFormulas);
  }, [rawFormulas, categoryMap, chapterMap]);

  const formulaCards = useMemo(
    () => distinctFormulaCards(normalizedFormulas, bookmarkedIds),
    [normalizedFormulas, bookmarkedIds],
  );

  // Ordered distinct subjects (respecting category sort_order first, then alphabetical)
  const subjects = useMemo<string[]>(() => {
    const orderByName = new Map<string, number>();
    categories.forEach((c, idx) => {
      orderByName.set(c.name.trim(), Number(c.sort_order || idx + 1));
    });
    const set = new Set<string>();
    for (const r of formulaCards) {
      if (r.subject) set.add(r.subject);
    }
    return Array.from(set).sort((a, b) => {
      const oa = orderByName.get(a) ?? 9999;
      const ob = orderByName.get(b) ?? 9999;
      return oa - ob || a.localeCompare(b);
    });
  }, [formulaCards, categories]);

  // Keep selectedSubject valid
  useEffect(() => {
    if (subjects.length === 0) return;
    if (!selectedSubject || !subjects.includes(selectedSubject)) {
      setSelectedSubject(subjects[0]);
      setSelectedTopic(null);
      setSelectedSubtopic(null);
    }
  }, [subjects, selectedSubject]);

  const formulasInSubject = useMemo(
    () => formulaCards.filter((r) => r.subject === selectedSubject),
    [formulaCards, selectedSubject]
  );

  const topicsInSubject = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of formulasInSubject) {
      if (!seen.has(r.topic)) {
        seen.add(r.topic);
        out.push(r.topic);
      }
    }
    return out;
  }, [formulasInSubject]);

  // Reset topic/subtopic if invalid
  useEffect(() => {
    if (selectedTopic && !topicsInSubject.includes(selectedTopic)) {
      setSelectedTopic(null);
      setSelectedSubtopic(null);
    }
  }, [selectedTopic, topicsInSubject]);

  const formulasInTopic = useMemo(
    () =>
      selectedTopic
        ? formulasInSubject.filter((r) => r.topic === selectedTopic)
        : [],
    [formulasInSubject, selectedTopic]
  );

  const subtopicsInTopic = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of formulasInTopic) {
      if (!seen.has(r.subtopic)) {
        seen.add(r.subtopic);
        out.push(r.subtopic);
      }
    }
    return out;
  }, [formulasInTopic]);

  useEffect(() => {
    if (selectedSubtopic && !subtopicsInTopic.includes(selectedSubtopic)) {
      setSelectedSubtopic(null);
    }
  }, [selectedSubtopic, subtopicsInTopic]);

  // Current scoped view (subject -> optional topic -> optional subtopic)
  const scopedFormulas = useMemo(() => {
    let base = formulasInSubject;
    if (selectedTopic) base = base.filter((r) => r.topic === selectedTopic);
    if (selectedSubtopic) base = base.filter((r) => r.subtopic === selectedSubtopic);
    return base;
  }, [formulasInSubject, selectedTopic, selectedSubtopic]);

  const tokens = useMemo(() => formulaSearchTokens(searchQuery), [searchQuery]);
  const isSearching = tokens.length > 0;
  const globalSearch = isSearching && !searchInCurrentSection;
  const searchIndex = useMemo(() => createFormulaSearchIndex(formulaCards), [formulaCards]);
  const scopedIds = useMemo(() => new Set(scopedFormulas.map(({ id }) => id)), [scopedFormulas]);
  const allMatches = useMemo(() => isSearching
    ? matchingFormulas(searchIndex, tokens, { saved: showSavedOnly ? bookmarkedIds : undefined })
    : [], [isSearching, searchIndex, tokens, showSavedOnly, bookmarkedIds]);
  const sectionMatches = useMemo(() => allMatches.filter(item => scopedIds.has(item.id)), [allMatches, scopedIds]);
  const displayedFormulas = useMemo(() => {
    if (isSearching) return globalSearch ? allMatches : sectionMatches;
    return showSavedOnly ? scopedFormulas.filter(({ id }) => bookmarkedIds.has(id)) : scopedFormulas;
  }, [isSearching, globalSearch, allMatches, sectionMatches, scopedFormulas, showSavedOnly, bookmarkedIds]);
  const chapterGroups = useMemo(
    () => isSearching ? groupFormulaChapters(displayedFormulas) : [],
    [displayedFormulas, isSearching]
  );
  // Keep strong-match chapter order while progressively rendering the heavier KaTeX cards.
  const visibleGroups = useMemo(() => {
    let remaining = visibleCount;
    return chapterGroups.flatMap((group) => {
      const start = visibleCount - remaining;
      const records = group.records.slice(0, remaining);
      remaining -= records.length;
      return records.length ? [{ ...group, records, start, total: group.records.length }] : [];
    });
  }, [chapterGroups, visibleCount]);

  useEffect(() => {
    setVisibleCount(VISIBLE_CHUNK_SIZE);
  }, [selectedSubject, selectedTopic, selectedSubtopic, searchQuery, searchInCurrentSection, showSavedOnly]);

  const coveredChapters = useMemo(() => isSearching ? chapterGroups.length : groupFormulaChapters(displayedFormulas).length, [isSearching, chapterGroups, displayedFormulas]);

  const visibleFormulas = useMemo(
    () => displayedFormulas.slice(0, visibleCount),
    [displayedFormulas, visibleCount]
  );

  const activeScopeName = useMemo(() => {
    const base = selectedTopic || selectedSubject || 'Formulas';
    return selectedSubtopic ? `${base} · ${selectedSubtopic}` : base;
  }, [selectedTopic, selectedSubject, selectedSubtopic]);

  const activeChapterName = useMemo(() => {
    if (!selectedTopic) return '';
    return formulasInTopic[0]?.chapter || '';
  }, [selectedTopic, formulasInTopic]);

  const activeAccent = getFormulaTopicAccent(selectedTopic || selectedSubject || 'Formulas');

  // Update the exact formula URL without consuming history entries while paging.
  const selfRoutedFormulaId = useRef<string | null>(null);
  const formulaBasePath = location.pathname.startsWith('/dashboard') ? '/dashboard/formulas' : '/formulas';
  const routeToFormula = useCallback((id: string) => {
    if (routeFormulaId === id) return;
    selfRoutedFormulaId.current = id;
    navigate({
      pathname: `${formulaBasePath}/${encodeURIComponent(id)}`,
      search: location.search,
      hash: location.hash,
    }, { replace: true, preventScrollReset: true });
  }, [routeFormulaId, formulaBasePath, location.search, location.hash, navigate]);

  const handleCloseEnlarged = useCallback(() => {
    setEnlargedFormula(null);
    setReportModalOpen(false);
    setCopiedType(null);
    selfRoutedFormulaId.current = null;
    if (routeFormulaId) {
      navigate({ pathname: formulaBasePath, search: location.search, hash: location.hash }, {
        replace: true, preventScrollReset: true,
      });
    }
  }, [routeFormulaId, formulaBasePath, location.search, location.hash, navigate]);

  const handleOpenEnlarged = useCallback(
    (
      formula: D1FormulaItemRow,
      pool: D1FormulaItemRow[],
      meta?: {
        chapterTitle?: string;
        chapterNo?: number;
        categoryName?: string;
        topic?: string;
        subtopic?: string;
      },
      options?: { hydrateChapterPool?: boolean }
    ) => {
      const ch = chapterMap.get(formula.chapter_id);
      const cat = categoryMap.get(formula.category_id);
      const resolvedChapterNo = meta?.chapterNo || ch?.chapter_no || 1;
      const resolvedChapterTitle = stripLeadingChapterNumber(
        meta?.chapterTitle || ch?.title || 'Chapter',
        resolvedChapterNo
      );
      const resolvedTopic = meta?.topic || String(formula.topic || '').trim() || resolvedChapterTitle;
      const resolvedSubtopic = meta?.subtopic || String(formula.subtopic || '').trim() || 'General';

      let initialCandidates: D1FormulaItemRow[] = pool;
      if (initialCandidates.length <= 1 && formula.chapter_id) {
        const cached = chapterPoolCacheRef.current.get(formula.chapter_id);
        if (cached && cached.length > 0) {
          initialCandidates = cached;
        }
      }

      const initialPool = buildEnlargedFormulaPool(formula, initialCandidates);

      setEnlargedFormula({
        formula,
        chapterTitle: resolvedChapterTitle,
        chapterNo: resolvedChapterNo,
        categoryName: meta?.categoryName || cat?.name || 'Formulas',
        topic: resolvedTopic,
        subtopic: resolvedSubtopic,
        pool: initialPool,
      });
      setCopiedType(null);
      setReportModalOpen(false);

      const shouldHydrateChapter =
        Boolean(formula.chapter_id) &&
        (Boolean(options?.hydrateChapterPool) ||
          (pool.length <= 1 && !chapterPoolCacheRef.current.has(formula.chapter_id)));

      if (shouldHydrateChapter && formula.chapter_id) {
        const reqSeq = ++enlargePoolRequestSeqRef.current;
        const targetChapterId = formula.chapter_id;
        void fetchChapterFormulas(targetChapterId)
          .then((res) => {
            if (reqSeq !== enlargePoolRequestSeqRef.current) return;
            if (!res.formulas || res.formulas.length === 0) return;
            chapterPoolCacheRef.current.set(targetChapterId, res.formulas);
            setEnlargedFormula((prev) => {
              if (!prev || prev.formula.chapter_id !== targetChapterId) return prev;
              const nextChapterNo = res.chapter?.chapter_no || prev.chapterNo;
              return {
                ...prev,
                chapterNo: nextChapterNo,
                chapterTitle: stripLeadingChapterNumber(
                  res.chapter?.title || prev.chapterTitle,
                  nextChapterNo
                ),
                pool: buildEnlargedFormulaPool(prev.formula, res.formulas),
              };
            });
          })
          .catch(() => {});
      }
    },
    [chapterMap, categoryMap]
  );

  // Resolve deep-linked /formulas/:formulaId
  useEffect(() => {
    if (!routeFormulaId) {
      setFormulaNotFound(false);
      setEnlargedFormula(null);
      return;
    }
    if (loading) return;
    if (selfRoutedFormulaId.current === routeFormulaId) {
      selfRoutedFormulaId.current = null;
      return; // The existing modal already has the correct search/reader context.
    }
    const target = normalizedFormulas.find((r) => r.id === routeFormulaId);
    if (!target) {
      setFormulaNotFound(true);
      return;
    }
    setFormulaNotFound(false);
    setSelectedSubject(target.subject);
    setSelectedTopic(target.topic);
    const sameChapterRaw = normalizedFormulas
      .filter((r) => r.chapter_id === target.chapter_id)
      .map((r) => r.raw);
    handleOpenEnlarged(
      target.raw,
      sameChapterRaw,
      {
        chapterTitle: target.chapter,
        chapterNo: target.chapter_no,
        categoryName: target.subject,
        topic: target.topic,
        subtopic: target.subtopic,
      },
      { hydrateChapterPool: true }
    );
  }, [routeFormulaId, loading, normalizedFormulas, handleOpenEnlarged]);

  const handleEnlargeCard = useCallback(
    (record: NormalizedFormulaRecord, trigger: HTMLElement) => {
      enlargedTriggerRef.current = trigger;
      const pool = displayedFormulas
        .filter((r) => !isSearching || (r.category_id === record.category_id && r.chapter_id === record.chapter_id))
        .map((r) => r.raw);
      handleOpenEnlarged(
        record.raw,
        pool,
        {
          chapterTitle: record.chapter,
          chapterNo: record.chapter_no,
          categoryName: record.subject,
          topic: record.topic,
          subtopic: record.subtopic,
        },
        { hydrateChapterPool: pool.length <= 1 }
      );
      routeToFormula(record.id);
    },
    [displayedFormulas, handleOpenEnlarged, isSearching, routeToFormula]
  );

  const handlePrevNextFormula = useCallback(
    (direction: -1 | 1) => {
      if (!enlargedFormula) return;
      const { formula, pool } = enlargedFormula;
      const idx = pool.findIndex((f) => f.id === formula.id);
      if (idx === -1 || pool.length <= 1) return;
      const nextIdx = (idx + direction + pool.length) % pool.length;
      const nextFormula = pool[nextIdx];
      const ch = chapterMap.get(nextFormula.chapter_id);
      const cat = categoryMap.get(nextFormula.category_id);
      const nextChapterNo = ch?.chapter_no || enlargedFormula.chapterNo;
      const nextChapterTitle = stripLeadingChapterNumber(
        ch?.title || enlargedFormula.chapterTitle,
        nextChapterNo
      );
      setEnlargedFormula({
        ...enlargedFormula,
        formula: nextFormula,
        chapterTitle: nextChapterTitle,
        chapterNo: nextChapterNo,
        categoryName: cat?.name || enlargedFormula.categoryName,
        topic: String(nextFormula.topic || '').trim() || nextChapterTitle,
        subtopic: String(nextFormula.subtopic || '').trim() || 'General',
      });
      setCopiedType(null);
      setReportModalOpen(false);
      routeToFormula(nextFormula.id);
    },
    [enlargedFormula, chapterMap, categoryMap, routeToFormula]
  );

  const enlargedOpen = Boolean(enlargedFormula);
  useLayoutEffect(() => {
    if (!enlargedOpen) return;
    const dialog = enlargedDialogRef.current;
    if (!dialog) return;
    const trigger = enlargedTriggerRef.current;
    const fallback = formulaSearchRef.current;
    const releaseFocus = containFormulaDialogFocus(dialog, enlargedCloseRef.current ?? dialog);
    return () => {
      releaseFocus();
      // Wait for the portal and scroll lock to leave the page before restoring focus.
      queueMicrotask(() => {
        if (dialog.isConnected || enlargedTriggerRef.current !== trigger) return;
        enlargedTriggerRef.current = null;
        const returnTarget = trigger?.isConnected ? trigger : fallback;
        if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
      });
    };
  }, [enlargedOpen]);

  useEffect(() => {
    if (!enlargedFormula && !sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (sheetOpen) setSheetOpen(false);
        else handleCloseEnlarged();
      } else if (enlargedFormula && !sheetOpen && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
        handlePrevNextFormula(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enlargedFormula, sheetOpen, handleCloseEnlarged, handlePrevNextFormula]);

  // Copy helper with clipboard fallback
  const copyToClipboard = useCallback(
    async (text: string, label: string, markType?: 'latex' | 'plain') => {
      try {
        await navigator.clipboard.writeText(text);
        if (markType) {
          setCopiedType(markType);
          window.setTimeout(() => setCopiedType(null), 1800);
        }
        showToast(label);
      } catch {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          if (markType) {
            setCopiedType(markType);
            window.setTimeout(() => setCopiedType(null), 1800);
          }
          showToast(label);
        } catch {
          showToast('Unable to copy to clipboard');
        }
      }
    },
    [showToast]
  );

  const handleCopyCardLatex = useCallback(
    (record: NormalizedFormulaRecord) => {
      void copyToClipboard(record.formula_latex, 'LaTeX copied');
    },
    [copyToClipboard]
  );

  const handleToggleSave = useCallback(
    async (record: NormalizedFormulaRecord, wasSaved: boolean) => {
      if (!isSignedIn) {
        showToast('Sign in to save formulas.');
        return;
      }
      await runFormulaBookmarkUpdate(pendingSaveRef, { id: record.id, wasSaved }, toggleFormulaBookmark, {
        pending: setPendingSave,
        success: (result) => {
          setBookmarkedIds(new Set(result.bookmarkedIds));
          showToast(result.bookmarked ? 'Saved' : 'Removed from saved');
        },
        failure: (error) => showToast(error instanceof Error
          ? error.message : 'Unable to update saved formulas'),
      });
    },
    [isSignedIn, showToast]
  );

  // Authoritative plan-limited PDF download executor
  const executePdfDownload = useCallback(
    async (
      list: NormalizedFormulaRecord[],
      title: string,
      scope: DownloadScope,
      includeNotes: boolean
    ): Promise<boolean> => {
      if (downloadingPdf) return false;
      if (!list || list.length === 0) {
        showToast('Nothing to download here.');
        return false;
      }
      if (!hasPdfIdentity) {
        showToast('Sign in with a Plus, Pro, or Max plan to download PDFs.');
        return false;
      }
      const freshQuota = computePdfQuotaStatus(effectiveQuotaPlanTier, quotaTimestamps, Date.now());
      if (freshQuota.limit <= 0) {
        setPdfLimitDialog({
          headline: 'PDF downloads are locked on Free',
          message: `Your Free plan includes 0 PDF downloads/hour. Upgrade to Plus (${BOARDLY_PLANS.pro.limits.pdfDownloadsPerHour}/hr), Pro (${BOARDLY_PLANS.plus.limits.pdfDownloadsPerHour}/hr), or Max (${BOARDLY_PLANS.max.limits.pdfDownloadsPerHour}/hr) to download formula sheets as PDF.`,
          targetHash: '/dashboard/plan#boardly-pro-card',
          canUpgrade: true,
        });
        return false;
      }
      if (freshQuota.left <= 0) {
        const tierSpec = BOARDLY_PLANS[effectiveQuotaPlanTier];
        const upgradeHint =
          effectiveQuotaPlanTier === 'pro'
            ? `Upgrade to Pro (${BOARDLY_PLANS.plus.limits.pdfDownloadsPerHour}/hr) or Max (${BOARDLY_PLANS.max.limits.pdfDownloadsPerHour}/hr).`
            : effectiveQuotaPlanTier === 'plus'
              ? `Upgrade to Max (${BOARDLY_PLANS.max.limits.pdfDownloadsPerHour}/hr).`
              : '';
        setPdfLimitDialog({
          headline: 'Hourly PDF limit reached',
          message: `You have used ${freshQuota.limit}/${freshQuota.limit} PDF downloads this hour on ${tierSpec.name}. Next download available in ${freshQuota.nextInMin} min. ${upgradeHint}`.trim(),
          targetHash:
            effectiveQuotaPlanTier === 'pro'
              ? '/dashboard/plan#boardly-plus-card'
              : '/dashboard/plan#boardly-max-card',
          canUpgrade: effectiveQuotaPlanTier !== 'max',
        });
        return false;
      }

      setDownloadingPdf(true);
      try {
        const { exportFormulaSheetToPdf } = await import('../../utils/formulaPdfExporter');
        let quotaMessage = '';
        await exportFormulaSheetToPdf({
          title,
          formulas: list,
          includeNotes,
          subjectName: selectedSubject || title,
          beforeDownload: async () => {
            // Charge only a fully rendered, serialized PDF, but require server authorization
            // before allowing the browser to download it.
            const updatedQuota = await consumeFormulaPdfQuota({
              scope,
              title,
              formula_count: list.length,
              planTier: effectiveQuotaPlanTier,
            });
            setQuotaTimestamps(updatedQuota.timestamps || []);
            setServerPlanTier(updatedQuota.planTier);
            const nextStatus = computePdfQuotaStatus(
              updatedQuota.planTier,
              updatedQuota.timestamps,
              Date.now()
            );
            quotaMessage = formatPdfQuotaText(nextStatus);
          },
        });
        showToast(`Download started. ${quotaMessage}`);
        return true;
      } catch (err: any) {
        if (err?.quota) {
          setQuotaTimestamps(err.quota.timestamps || []);
          setServerPlanTier(err.quota.planTier);
        }
        showToast(err?.message || 'Could not generate PDF. Please try again.');
        return false;
      } finally {
        setDownloadingPdf(false);
      }
    },
    [downloadingPdf, hasPdfIdentity, effectiveQuotaPlanTier, quotaTimestamps, selectedSubject, showToast]
  );

  // Download options sheet helpers
  const openDownloadSheet = useCallback(() => {
    const defaultScope: DownloadScope = selectedTopic ? 'topic' : 'subject';
    setSheetScope(defaultScope);
    setSheetSubtopics(new Set(subtopicsInTopic));
    setSheetOpen(true);
  }, [selectedTopic, subtopicsInTopic]);

  const chapterFormulasForSheet = useMemo(() => {
    if (!activeChapterName) return [];
    return formulasInSubject.filter((r) => r.chapter === activeChapterName);
  }, [formulasInSubject, activeChapterName]);

  const sheetSelection = useMemo(() => {
    if (sheetScope === 'topic') {
      const list = formulasInTopic.filter(
        (r) => sheetSubtopics.size === 0 || sheetSubtopics.has(r.subtopic)
      );
      return { list, title: selectedTopic || 'Topic' };
    }
    if (sheetScope === 'chapter') {
      return { list: chapterFormulasForSheet, title: activeChapterName || 'Chapter' };
    }
    if (sheetScope === 'subject') {
      return { list: formulasInSubject, title: selectedSubject || 'Subject' };
    }
    return { list: formulaCards, title: 'All formulas' };
  }, [
    sheetScope,
    formulasInTopic,
    sheetSubtopics,
    selectedTopic,
    chapterFormulasForSheet,
    activeChapterName,
    formulasInSubject,
    selectedSubject,
    formulaCards,
  ]);

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enlargedFormula) return;
    setSubmittingReport(true);
    try {
      await submitFormulaReport({
        formulaId: enlargedFormula.formula.id,
        reason: reportReason,
        details: reportDetails,
      });
      showToast('Formula issue reported.');
      setReportModalOpen(false);
      setReportDetails('');
    } catch (err: any) {
      showToast(err?.message || 'Failed to submit report');
    } finally {
      setSubmittingReport(false);
    }
  };

  if (formulaNotFound) {
    return <NotFoundPage />;
  }

  const isPublicFormulaRoute = !location.pathname.startsWith('/dashboard');

  return (
    <div className="formula-library-page min-h-full pb-28">
      {isPublicFormulaRoute && (
        <PageMeta
          title="Formula Vault — Physics, Mathematics & Chemistry Formulas | Boardly"
          description="Browse 200+ organized Physics, Mathematics, and Chemistry formulas with crisp KaTeX typesetting for Class 11, Class 12, MDCAT, NUST NET, FAST, and ECAT exam revision."
          canonicalPath="/formulas"
          noindex={Boolean(routeFormulaId)}
        />
      )}
      <div className="mx-auto w-full max-w-[600px] md:max-w-[980px] lg:max-w-[1100px] px-3 sm:px-5 pt-4 flex flex-col gap-3.5">
        {/* Top Bar: Back + BOARDLY eyebrow + Doto "Formulas" heading */}
        <header className="flex items-end justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                navigateToParentRoute(navigate, location.pathname, {
                  fallbackHome: '/dashboard',
                });
              }}
              aria-label="Go back"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--fl-ln)] bg-[var(--fl-cd)] text-[var(--fl-ink)] transition-transform active:scale-95"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="fl-eyebrow">
                <span className="fl-dot" />
                <span>BOARDLY</span>
              </div>
              <h1 className="font-heading text-[24px] sm:text-[32px] font-bold leading-tight text-[var(--fl-ink)] m-0">
                Formula Vault
              </h1>
            </div>
          </div>

          {!isAdminUser && quotaStatus.limit === 0 && isSignedIn && (
            <Link
              to="/dashboard/plan"
              className="shrink-0 min-h-[38px] px-3.5 rounded-full border border-[var(--fl-ln)] bg-[var(--fl-cd)] text-[12.5px] font-bold text-[var(--fl-ink)] inline-flex items-center gap-1.5 hover:border-[var(--fl-rd)] transition-colors"
            >
              <span>Upgrade for PDF</span>
            </Link>
          )}
        </header>

        {/* Search Pill */}
        <div className="fl-srch" role="search">
          <Search className="w-[19px] h-[19px] text-[var(--fl-mut)] shrink-0" />
          <input
            ref={formulaSearchRef}
            type="text"
            inputMode="search"
            onKeyDown={event => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) setSearchQuery('');
            }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search formulas, topics or subjects"
            aria-label="Search formulas"
            className="formula-search-input"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => { setSearchQuery(''); formulaSearchRef.current?.focus(); }}
              aria-label="Clear search"
              className="shrink-0 min-h-11 px-2 text-sm font-semibold text-[var(--accent-text)]"
            >
              Clear
            </button>
          )}
        </div>

        {isSearching && (
          <div className="relative grid grid-cols-2 rounded-2xl border border-[var(--border)] bg-[var(--fl-bg)] p-1" role="group" aria-label="Search scope" data-formula-search-scope>
            <span aria-hidden="true" className="absolute inset-y-1 left-1 rounded-xl bg-[var(--accent)] motion-safe:transition-transform motion-safe:duration-300"
              style={{ width: 'calc(50% - 0.25rem)', transform: searchInCurrentSection ? 'translateX(100%)' : 'translateX(0)' }} />
            {(['All subjects', 'Current section'] as const).map((label, index) => {
              const current = index === 1;
              const active = current === searchInCurrentSection;
              return (
                <button key={label} type="button" aria-pressed={active} onClick={() => setSearchInCurrentSection(current)}
                  className={`relative min-h-11 flex flex-wrap items-center justify-center gap-x-2 rounded-xl px-1 py-1 text-xs font-semibold transition-colors ${active ? 'text-white' : 'text-[var(--fl-ink)]'}`}>
                  {label}
                  <span className="tabular-nums">{loading ? '…' : current ? sectionMatches.length : allMatches.length}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Subject Chips */}
        {!globalSearch && subjects.length > 1 && (
          <div className="fl-chips" role="group" aria-label="Subjects">
            {subjects.map((subj) => (
              <button
                key={subj}
                type="button"
                className="fl-chip" data-boardly-motion-choice
                aria-pressed={selectedSubject === subj}
                onClick={() => {
                  setSelectedSubject(subj);
                  setSelectedTopic(null);
                  setSelectedSubtopic(null);
                }}
              >
                {subj}
              </button>
            ))}
          </div>
        )}

        {/* Topic Chips */}
        {!globalSearch && topicsInSubject.length > 0 && (
          <div className="fl-chips" role="group" aria-label="Topics">
            <button
              type="button"
              className="fl-chip" data-boardly-motion-choice
              aria-pressed={selectedTopic === null}
              onClick={() => {
                setSelectedTopic(null);
                setSelectedSubtopic(null);
              }}
            >
              All topics
            </button>
            {topicsInSubject.map((topic) => (
              <button
                key={topic}
                type="button"
                className="fl-chip" data-boardly-motion-choice
                aria-pressed={selectedTopic === topic}
                onClick={() => {
                  setSelectedTopic(topic);
                  setSelectedSubtopic(null);
                }}
              >
                {topic}
              </button>
            ))}
          </div>
        )}

        {/* Subtopic Chips (shown only when a topic is chosen and has 2+ subtopics) */}
        {!globalSearch && selectedTopic && subtopicsInTopic.length >= 2 && (
          <div className="fl-chips" role="group" aria-label="Subtopics">
            <button
              type="button"
              className="fl-chip" data-boardly-motion-choice
              aria-pressed={selectedSubtopic === null}
              onClick={() => setSelectedSubtopic(null)}
            >
              All subtopics
            </button>
            {subtopicsInTopic.map((sub) => (
              <button
                key={sub}
                type="button"
                className="fl-chip" data-boardly-motion-choice
                aria-pressed={selectedSubtopic === sub}
                onClick={() => setSelectedSubtopic(sub)}
              >
                {sub}
              </button>
            ))}
          </div>
        )}

        {/* Loading / Error State */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-1">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[190px] rounded-[24px] border border-[var(--fl-ln)] bg-[var(--fl-cd)] animate-pulse"
              />
            ))}
          </div>
        ) : loadError ? (
          <div className="fl-hd text-center py-8" style={{ '--ac': '#d71921' } as React.CSSProperties}>
            <div className="text-[15px] font-bold">{loadError}</div>
            <button
              type="button"
              className="fl-red max-w-[220px] mx-auto"
              onClick={() => void loadLibrary()}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            {/* Active Topic / Subject Header Card with Quick PDF Download & Quota */}
            <section
              className="fl-hd"
              style={{ '--ac': activeAccent } as React.CSSProperties}
            >
              <div className="md:flex md:items-center md:justify-between md:gap-6">
                <div className="min-w-0">
                  <div className="fl-muted">
                    {globalSearch ? 'All subjects' : isSearching ? `In ${activeScopeName}` : selectedTopic
                      ? `${selectedSubject}${activeChapterName ? ` · ${activeChapterName}` : ''}`
                      : 'Subject'}
                  </div>
                  <h2 className="fl-doto text-[26px] sm:text-[28px] text-[var(--fl-ink)] break-words m-0 mt-0.5">
                    {isSearching ? 'Search results' : activeScopeName}
                  </h2>
                  <div className="fl-muted mt-1" role={isSearching ? 'status' : undefined}>
                    {displayedFormulas.length} formula{displayedFormulas.length === 1 ? '' : 's'}
                    {isSearching || showSavedOnly
                      ? ` across ${coveredChapters} chapter${coveredChapters === 1 ? '' : 's'}`
                      : selectedTopic
                      ? ` · ${subtopicsInTopic.length} subtopic${subtopicsInTopic.length === 1 ? '' : 's'}`
                      : ` · ${coveredChapters} published chapter${coveredChapters === 1 ? '' : 's'}`}
                  </div>
                </div>

                {!globalSearch && <div className="mt-3 md:mt-0 md:min-w-[300px] md:max-w-[360px] flex flex-col gap-1.5">
                  <button
                    type="button"
                    className="fl-red"
                    disabled={downloadingPdf || scopedFormulas.length === 0}
                    aria-label={
                      quotaStatus.limit > 0
                        ? `Download ${activeScopeName} formula sheet as PDF`
                        : 'PDF downloads are locked on Free. Click to upgrade.'
                    }
                    onClick={() =>
                      void executePdfDownload(
                        scopedFormulas,
                        activeScopeName,
                        selectedTopic ? 'topic' : 'subject',
                        true
                      )
                    }
                  >
                    {quotaStatus.limit <= 0 ? (
                      <Lock className="w-[17px] h-[17px] shrink-0" />
                    ) : (
                      <Download className="w-[18px] h-[18px] shrink-0" />
                    )}
                    <span className="truncate">
                      {downloadingPdf
                        ? 'Preparing PDF…'
                        : quotaStatus.limit > 0
                          ? `Download ${activeScopeName} PDF`
                          : 'Download PDF · Locked (Plus+)'}
                    </span>
                  </button>
                  <div className="fl-muted text-center">{quotaText}</div>
                </div>}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-dotted border-[var(--fl-ln)]">
                {!globalSearch && <button
                  type="button"
                  className="fl-lnk"
                  onClick={openDownloadSheet}
                >
                  More download options
                </button>}
                <button
                  type="button"
                  className="fl-lnk"
                  aria-pressed={showSavedOnly}
                  onClick={() => {
                    if (!isSignedIn) {
                      showToast('Sign in to view saved formulas.');
                      return;
                    }
                    setShowSavedOnly((prev) => !prev);
                  }}
                >
                  {showSavedOnly ? 'Showing saved' : 'Saved only'} ({bookmarkedIds.size})
                </button>
              </div>
            </section>

            <div className="vault-mode">
            <span>{recall ? 'Recall each formula before revealing it.' : 'Hide formulas to test yourself.'}</span>
            <button type="button" aria-pressed={recall} onClick={() => setRecall(value => !value)}>Recall mode</button>
          </div>
          {/* Formula Cards Grid (1-col mobile, 2-col desktop) */}
            {visibleFormulas.length > 0 ? (
              <>
                {isSearching ? (
                  <div className="space-y-4" data-formula-chapter-results>
                    {visibleGroups.map((group, groupIndex) => (
                      <section key={group.key} aria-labelledby={`formula-results-chapter-${groupIndex}`}>
                        <div className="fl-card flex items-center justify-between gap-3 p-4 mb-2">
                          <div className="min-w-0">
                            <p className="fl-muted text-xs">{group.subject}</p>
                            <h3 id={`formula-results-chapter-${groupIndex}`} className="text-base font-bold break-words">{group.chapter}</h3>
                          </div>
                          <span className="fl-muted shrink-0 text-xs">{group.total} match{group.total === 1 ? '' : 'es'}</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {group.records.map((record, index) => (
                            <React.Fragment key={record.id}>
                              <FormulaCardItem
                                record={record} recall={recall} onTag={searchTag} key={recall ? 'recall' : 'read'}
                                isSaved={bookmarkedIds.has(record.id)}
                                pendingSave={pendingSave}
                                onCopyLatex={handleCopyCardLatex}
                                onToggleSave={handleToggleSave}
                                onEnlarge={handleEnlargeCard}
                              />
                              {(group.start + index + 1) % formulaFeedEveryN === 0 && (
                                <AdSlot
                                  slotId="formula_feed"
                                  instanceKey={`formula-search-${group.start + index}`}
                                  wrapperClassName="md:col-span-2 my-1"
                                />
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {visibleFormulas.map((record, idx) => (
                    <React.Fragment key={record.id}>
                      <FormulaCardItem
                        record={record} recall={recall} onTag={searchTag} key={recall ? 'recall' : 'read'}
                        isSaved={bookmarkedIds.has(record.id)}
                        pendingSave={pendingSave}
                        onCopyLatex={handleCopyCardLatex}
                        onToggleSave={handleToggleSave}
                        onEnlarge={handleEnlargeCard}
                      />
                      {(idx + 1) % formulaFeedEveryN === 0 && (
                        <AdSlot
                          slotId="formula_feed"
                          instanceKey={`formula-${idx}`}
                          wrapperClassName="md:col-span-2 my-1"
                        />
                      )}
                    </React.Fragment>
                  ))}
                </div>}

                {visibleFormulas.length < formulaFeedEveryN && (
                  <AdSlot
                    slotId="formula_feed"
                    instanceKey="formula-end"
                    wrapperClassName="mt-3"
                  />
                )}

                {displayedFormulas.length > visibleCount && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      className="fl-chip" data-boardly-motion-choice
                      onClick={() => setVisibleCount((c) => c + VISIBLE_CHUNK_SIZE)}
                    >
                      Show more ({displayedFormulas.length - visibleCount} remaining)
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="fl-card text-center py-8 px-4">
                <div className="fl-muted text-[14px]">
                  {normalizedFormulas.length > 0
                    ? showSavedOnly
                      ? 'No saved formulas match this view.'
                      : 'No formulas match. Try another term or clear the search.'
                    : 'No formulas available yet.'}
                </div>
                {(searchQuery || showSavedOnly || selectedTopic) && (
                  <div className="flex items-center justify-center gap-2 mt-2">
                    {searchQuery && (
                      <button
                        type="button"
                        className="fl-pl"
                        onClick={() => setSearchQuery('')}
                      >
                        Clear search
                      </button>
                    )}
                    {showSavedOnly && (
                      <button
                        type="button"
                        className="fl-pl"
                        onClick={() => setShowSavedOnly(false)}
                      >
                        Show all
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Download Sheet Modal ("More download options") */}
      {sheetOpen &&
        createPortal(
          <div
            className="formula-sheet-overlay"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSheetOpen(false);
            }}
          >
            <div
              className="fl-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Download options"
            >
              <div className="fl-doto text-[26px]">Download sheet</div>
              <div className="fl-muted">Pick what goes into the PDF · {quotaText}</div>

              <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Download scope">
                {(
                  [
                    {
                      id: 'topic' as const,
                      label: `${selectedTopic || 'Pick a topic first'} only`,
                      meta: `${formulasInTopic.length} formulas, grouped by subtopic`,
                      disabled: !selectedTopic,
                    },
                    {
                      id: 'chapter' as const,
                      label: `Whole chapter${activeChapterName ? ` · ${activeChapterName}` : ''}`,
                      meta: activeChapterName
                        ? `${chapterFormulasForSheet.length} formulas`
                        : 'Pick a topic first',
                      disabled: !selectedTopic || !activeChapterName,
                    },
                    {
                      id: 'subject' as const,
                      label: `Whole subject · ${selectedSubject}`,
                      meta: `${formulasInSubject.length} formulas`,
                      disabled: formulasInSubject.length === 0,
                    },
                    {
                      id: 'all' as const,
                      label: 'Everything',
                      meta: `${formulaCards.length} formulas, all subjects`,
                      disabled: formulaCards.length === 0,
                    },
                  ]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="fl-opt"
                    role="radio"
                    aria-checked={sheetScope === opt.id}
                    disabled={opt.disabled}
                    onClick={() => setSheetScope(opt.id)}
                  >
                    <span className="flex-1 min-w-0">
                      <div className="text-[15px] font-bold leading-snug">{opt.label}</div>
                      <div className="fl-muted">{opt.meta}</div>
                    </span>
                    <span className="fl-rad" />
                  </button>
                ))}
              </div>

              {/* Multi-select Subtopics when Topic scope has 2+ subtopics */}
              {sheetScope === 'topic' && subtopicsInTopic.length >= 2 && (
                <div>
                  <div className="fl-muted font-bold tracking-[2px] uppercase mb-2">
                    SUBTOPICS
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {subtopicsInTopic.map((sub) => {
                      const active = sheetSubtopics.has(sub);
                      return (
                        <button
                          key={sub}
                          type="button"
                          className="fl-chip" data-boardly-motion-choice
                          aria-pressed={active}
                          onClick={() => {
                            setSheetSubtopics((prev) => {
                              const next = new Set(prev);
                              if (next.has(sub)) next.delete(sub);
                              else next.add(sub);
                              return next;
                            });
                          }}
                        >
                          {sub}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Include notes and tags toggle */}
              <button
                type="button"
                className="fl-opt"
                role="switch"
                aria-checked={sheetIncludeNotes}
                onClick={() => setSheetIncludeNotes((prev) => !prev)}
              >
                <span className="text-[15px] font-bold flex-1">Include notes and tags</span>
                <span className="fl-rad" />
              </button>

              <button
                type="button"
                className="fl-red"
                disabled={downloadingPdf || sheetSelection.list.length === 0}
                onClick={async () => {
                  const ok = await executePdfDownload(
                    sheetSelection.list,
                    sheetSelection.title,
                    sheetScope,
                    sheetIncludeNotes
                  );
                  if (ok) setSheetOpen(false);
                }}
              >
                {quotaStatus.limit <= 0 ? (
                  <Lock className="w-[17px] h-[17px] shrink-0" />
                ) : (
                  <Download className="w-[18px] h-[18px] shrink-0" />
                )}
                <span className="truncate">
                  {downloadingPdf
                    ? 'Preparing PDF…'
                    : quotaStatus.limit <= 0
                      ? 'Download PDF · Locked (Plus+)'
                      : `Download ${sheetSelection.title} PDF (${sheetSelection.list.length})`}
                </span>
              </button>

              <button
                type="button"
                className="fl-lnk mx-auto"
                onClick={() => setSheetOpen(false)}
              >
                Close
              </button>
            </div>
          </div>,
          document.body
        )}

      {pdfLimitDialog &&
        createPortal(
          <div
            className="fixed inset-0 z-[10070] flex items-end sm:items-center justify-center bg-[var(--overlay-scrim)] backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-label={pdfLimitDialog.headline}
            onClick={() => setPdfLimitDialog(null)}
          >
            <div
              className="boardly-motion-panel w-full max-w-[420px] rounded-2xl border border-[var(--border)] bg-[var(--card,var(--surface))] p-5 text-[var(--text)] shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <h3 className="text-[15px] font-bold">{pdfLimitDialog.headline}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPdfLimitDialog(null)}
                  aria-label="Close"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  <span className="boardly-close-word" aria-hidden="true">Close</span>
                </button>
              </div>
              <p className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                {pdfLimitDialog.message}
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPdfLimitDialog(null)}
                  className="min-h-[40px] rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const dest = pdfLimitDialog.targetHash;
                    setPdfLimitDialog(null);
                    setSheetOpen(false);
                    navigate(dest);
                  }}
                  className="min-h-[40px] rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-white cursor-pointer hover:opacity-95"
                >
                  {pdfLimitDialog.canUpgrade ? 'Upgrade' : 'View Plans'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Enlarged Formula Modal (KaTeX variant="enlarged" + Prev/Next + Copy + Save + Share + Report) */}
      {enlargedFormula &&
        createPortal(
          <div
            className="formula-enlarge-portal fixed inset-0 z-[10001] flex items-center justify-center p-3 sm:p-6 formula-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) handleCloseEnlarged();
            }}
          >
            {(() => {
              const { formula, chapterTitle, categoryName, topic, subtopic, pool } =
                enlargedFormula;
              const accent = getFormulaTopicAccent(topic);
              const gridTint = hexToRgba(accent, 0.13);
              const idx = pool.findIndex((f) => f.id === formula.id);
              const isSaved = bookmarkedIds.has(formula.id);
              const saveButton = formulaBookmarkButtonState(
                formula.id, formulaDisplayTitle(formula.title, chapterTitle, topic, subtopic, formula.formula_no),
                isSaved, pendingSave
              );
              const plainText = formula.plain_text || formula.formula_plain || formula.formula_latex;

              return (
                <div
                  ref={enlargedDialogRef}
                  role="dialog"
                  aria-modal="true"
                  tabIndex={-1}
                  aria-label={formulaDisplayTitle(formula.title, chapterTitle, topic, subtopic, formula.formula_no)}
                  className="fl-card boardly-motion-panel w-full max-w-[680px] max-h-[90vh] overflow-y-auto !p-5 sm:!p-6"
                  style={
                    {
                      '--ac': accent,
                      '--gr': gridTint,
                    } as React.CSSProperties
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="fl-muted">
                        {categoryName} · {chapterTitle} · {topic}
                        {subtopic && subtopic !== 'General' ? ` · ${subtopic}` : ''}
                      </div>
                      <h2 className="fl-doto text-[22px] sm:text-[26px] text-[var(--fl-ink)] m-0 mt-1 break-words">
                        {formulaDisplayTitle(formula.title, chapterTitle, topic, subtopic, formula.formula_no)}
                      </h2>
                    </div>
                    <button
                      ref={enlargedCloseRef}
                      type="button"
                      onClick={handleCloseEnlarged}
                      aria-label="Close formula view"
                      className="w-10 h-10 shrink-0 rounded-full bg-[var(--fl-bg)] flex items-center justify-center text-[var(--fl-ink)]"
                    >
                      <span className="boardly-close-word" aria-hidden="true">Close</span>
                    </button>
                  </div>

                  {/* Large KaTeX Graph Box */}
                  <div className="fl-fx !py-6 !px-4 !cursor-default">
                    <FitFormulaMath
                      latex={formula.formula_latex}
                      variant="enlarged"
                      className="text-[1.35rem] sm:text-[1.6rem]"
                    />
                  </div>

                  {formula.note && (
                    <p className="text-[14px] leading-relaxed text-[var(--fl-mut)] m-0">
                      {formula.note}
                    </p>
                  )}

                  {/* Actions row */}
                  <div className="fl-row">
                    <button
                      type="button"
                      className="fl-pl"
                      onClick={() =>
                        void copyToClipboard(formula.formula_latex, 'LaTeX copied', 'latex')
                      }
                    >
                      {copiedType === 'latex' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy LaTeX</span>
                    </button>

                    <button
                      type="button"
                      className="fl-pl"
                      onClick={() => void copyToClipboard(plainText, 'Plain text copied', 'plain')}
                    >
                      {copiedType === 'plain' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy Plain</span>
                    </button>

                    <button
                      type="button"
                      className="fl-pl"
                      onClick={() => {
                        const url = `${window.location.origin}/formulas/${encodeURIComponent(formula.id)}`;
                        void copyToClipboard(url, 'Formula link copied');
                      }}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>

                    <button
                      type="button"
                      className="fl-pl"
                      onClick={() => setReportModalOpen((prev) => !prev)}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Report</span>
                    </button>

                    <span className="flex-1" />

                    <button
                      type="button"
                      className="fl-sq"
                      aria-pressed={isSaved}
                      aria-label={saveButton.label}
                      aria-busy={saveButton.busy}
                      aria-disabled={saveButton.disabled}
                      onClick={() => {
                        const rec = normalizeFormulaRecord(formula, {
                          subjectName: categoryName,
                          chapterTitle,
                          chapterNo: enlargedFormula.chapterNo,
                        });
                        void handleToggleSave(rec, isSaved);
                      }}
                    >
                      <Bookmark className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} />
                      <span>{saveButton.text}</span>
                    </button>
                  </div>

                  {/* Prev / Next pager */}
                  {pool.length > 1 && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        className="fl-pl"
                        onClick={() => handlePrevNextFormula(-1)}
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>Previous</span>
                      </button>
                      <span className="fl-muted font-bold tabular-nums">
                        {idx >= 0 ? `${idx + 1} / ${pool.length}` : `${pool.length} formulas`}
                      </span>
                      <button
                        type="button"
                        className="fl-pl"
                        onClick={() => handlePrevNextFormula(1)}
                      >
                        <span>Next</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Inline Report Form */}
                  {reportModalOpen && (
                    <form
                      onSubmit={handleSubmitReport}
                      className="mt-2 p-3.5 rounded-2xl border border-[var(--fl-ln)] bg-[var(--fl-bg)] flex flex-col gap-2.5"
                    >
                      <div className="text-[13px] font-bold">Report a formula issue</div>
                      <select
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        className="min-h-[42px] px-3 rounded-xl border border-[var(--fl-ln)] bg-[var(--fl-cd)] text-[13.5px] text-[var(--fl-ink)]"
                      >
                        <option value="Wrong formula">Wrong formula</option>
                        <option value="Formatting / KaTeX issue">Formatting / KaTeX issue</option>
                        <option value="Wrong topic or chapter">Wrong topic or chapter</option>
                        <option value="Missing note or units">Missing note or units</option>
                      </select>
                      <textarea
                        rows={2}
                        value={reportDetails}
                        onChange={(e) => setReportDetails(e.target.value)}
                        placeholder="Optional details..."
                        className="p-2.5 rounded-xl border border-[var(--fl-ln)] bg-[var(--fl-cd)] text-[13.5px] text-[var(--fl-ink)] resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          className="fl-pl !min-h-[38px]"
                          onClick={() => setReportModalOpen(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={submittingReport}
                          className="fl-red !w-auto !min-h-[38px] !px-4 !text-[13.5px]"
                        >
                          {submittingReport ? 'Sending…' : 'Submit report'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })()}
          </div>,
          document.body
        )}

      <span role="status" aria-live="polite" className="sr-only">
        {pendingSave ? (pendingSave.wasSaved ? 'Removing formula from saved.' : 'Saving formula.') : ''}
      </span>
      {/* Floating Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 bottom-24 sm:bottom-8 -translate-x-1/2 z-[10002] bg-[var(--surface-raised)] border border-[var(--border-strong)] text-[var(--text)] px-4 py-2.5 rounded-full text-[13.5px] font-medium max-w-[90vw] text-center shadow-lg pointer-events-none"
        >
          {toast}
        </div>
      )}
    </div>
  );
};

export default FormulaVaultPage;
