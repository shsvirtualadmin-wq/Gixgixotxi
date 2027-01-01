import { combinedPracticeSubjects, planCombinedPractice, type PracticeSource } from '@/utils/combinedPractice';
import { SheetDismissGrip, dismissSlidingPanel } from '@/components/ui/SheetDismissGrip';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { accessiblePracticeCount } from '@/utils/linkedPracticeBanks';
import { AlertCircle } from 'lucide-react';
import type { D1UniversityRow } from '@/constants/d1Universities';
import { buildPaperDraws, nativeMixedPracticeCount, getUniversityPapers, resolveUniversityPaper, restrictPaperTopics } from '@/constants/universityTracks';
import { UniversityPaperPicker } from './UniversityPaperPicker';
import { findUniversityCriteria } from '@/constants/universityCriteria';
import { getUniversityTestSpec } from '@/services/universityMcqService';
import {
  UniversityLogoBox,
  getUniversityInitials,
  normalizeUniversityLogoUrl,
} from '@/components/ui/UniversityLogoBox';
import {
  MAX_CUSTOM_MINUTES,
  MIN_CUSTOM_MINUTES,
  buildMarkingDisplay,
  buildSectionsViewModel,
  buildTimePresets,
  computeLiveTestStats,
  formatCleanNumber,
  getSectionMarking,
  resolveUniversityFullName,
  validateCustomMinutes,
  type UniTopicTreeSubject,
} from './configureTestHelpers';

type TimeOptionKey = 'default' | 'pct75' | 'pct50' | 'custom';

export interface ConfigureTestSheetProps {
  university: D1UniversityRow;
  topicsTree: UniTopicTreeSubject[];
  practicePool?: PracticeSource[];
  loadingTopics: boolean;
  topicsError?: boolean;
  onRetryTopics?: () => void;
  selectedSubject: string;
  selectedTopic: string;
  onSelectSubject: (subject: string) => void;
  onSelectTopic: (topic: string) => void;
  initialPaperId?: string;
  onStartTest: (durationMinutes: number, paperId: string, booklet: string, expectedQuestions: number) => void;
  onClose: () => void;
  loadingMcqs: boolean;
  testError: string | null;
  t: (key: string, params?: Record<string, string | number>) => string;
  formatNumber: (n: number) => string;
}

export function ConfigureTestSheet({
  university,
  topicsTree: bankTopics,
  practicePool = [],
  loadingTopics,
  topicsError = false,
  onRetryTopics,
  selectedSubject,
  selectedTopic,
  onSelectSubject,
  onSelectTopic,
  initialPaperId = '',
  onStartTest,
  onClose,
  loadingMcqs,
  testError,
  t,
  formatNumber,
}: ConfigureTestSheetProps) {
  const spec = useMemo(() => getUniversityTestSpec(university), [university]);
  const criteria = useMemo(() => findUniversityCriteria(university), [university]);
  const [booklet, setBooklet] = useState('');
  const [paperId, setPaperId] = useState(initialPaperId);
  const papers = getUniversityPapers(university);
  const paper = resolveUniversityPaper(university, paperId);
  const combined = !papers.length && practicePool.length > 1 && practicePool[0].bank.id === university.id;
  const topicsTree = useMemo(() => paper ? restrictPaperTopics(paper, bankTopics) : papers.length ? [] : combined ? combinedPracticeSubjects(practicePool) : bankTopics,
    [paper, papers.length, bankTopics, combined, practicePool]);
  const defaultDuration = paper?.minutes ?? criteria?.durationMinutes ?? spec.durationMinutes;
  const timePresets = useMemo(() => buildTimePresets(defaultDuration), [defaultDuration]);
  const marking = useMemo(() => {
    if (!paper || !paper.sections.every(({ marks }) => marks !== undefined)) return buildMarkingDisplay(spec, criteria);
    const marks = new Set(paper.sections.map(({ marks, penalty }) => `+${marks} / ${penalty ? -penalty : 0}`));
    const pillText = marks.size === 1 ? [...marks][0] : 'By section';
    return { pillText, sentence: marks.size === 1 ? `${pillText} correct / wrong · Blank: 0` : 'Marking varies by subject. Blank: 0.' };
  }, [spec, criteria, paper]);
  const durationGroupName = useId();
  const sectionsModel = useMemo(() => {
    if (!paper || !paper.sections.some(({ count }) => count)) return buildSectionsViewModel(null);
    return buildSectionsViewModel(criteria ? {
      ...criteria, isVerified: false,
      sections: paper.sections.filter(({ count }) => count).map((section) => {
        const scoring = getSectionMarking(criteria, spec, section.label, paper);
        return { name: section.label, subject: section.label, count: section.count ?? 0,
          correctMarks: scoring.positive, negativePenalty: -scoring.penalty, hasPenalty: scoring.penalty > 0,
          badgeLabel: `+${scoring.positive} / ${scoring.penalty ? -scoring.penalty : 0}` };
      }),
    } : null);
  }, [paper, criteria, spec]);
  const fullName = useMemo(
    () => resolveUniversityFullName(university, criteria),
    [university, criteria]
  );

  const [timeOption, setTimeOption] = useState<TimeOptionKey>('default');
  const [customMinutesInput, setCustomMinutesInput] = useState<string>(
    String(timePresets.official)
  );

  // Reset time selection when university changes
  useEffect(() => {
    setTimeOption('default');
    setCustomMinutesInput(String(timePresets.official));
  }, [university.id, timePresets.official]);

  const customValidation = useMemo(
    () => validateCustomMinutes(customMinutesInput),
    [customMinutesInput]
  );

  const selectedMinutes = useMemo<number | null>(() => {
    if (timeOption === 'default') return timePresets.official;
    if (timeOption === 'pct75') return timePresets.preset75;
    if (timeOption === 'pct50') return timePresets.preset50;
    return customValidation.valid ? customValidation.minutes : null;
  }, [timeOption, timePresets, customValidation]);

  const isTimeValid = selectedMinutes !== null;

  const stats = useMemo(() => {
    const base = computeLiveTestStats({
      // Inventory determines the real session size but stays off the setup filters.
      uniMcqCount: 0,
      topicsTree,
      selectedSubject,
      selectedTopic,
      positiveMarks: selectedSubject === 'all'
        ? spec.positiveMarks
        : getSectionMarking(criteria, spec, selectedSubject).positive,
    });
    if (combined) {
      const draws=planCombinedPractice(practicePool,{subject:selectedSubject,topic:selectedTopic});
      return {...base,sessionQuestions:draws.reduce((n,d)=>n+d.limit,0),sessionMarks:draws.reduce((n,d)=>n+d.limit*(d.subject ? getSectionMarking(criteria,spec,d.subject).positive : spec.positiveMarks),0)};
    }
    if (!papers.length && selectedSubject === 'all' && selectedTopic === 'all') {
      const count = nativeMixedPracticeCount(topicsTree);
      return { ...base, sessionQuestions: count, sessionMarks: count * spec.positiveMarks };
    }
    const draws = papers.length && !paper ? [] : buildPaperDraws(paper, topicsTree, { subject: selectedSubject, topic: selectedTopic });
    return {
      ...base,
      sessionQuestions: draws.reduce((sum, draw) => sum + draw.limit, 0),
      sessionMarks: draws.reduce((sum, draw) => sum + draw.limit * getSectionMarking(criteria, spec, draw.subject, paper).positive, 0),
    };
  }, [topicsTree, selectedSubject, selectedTopic, spec, criteria, paper, papers.length, combined, practicePool]);

  const activeSubjectEntry = useMemo(
    () =>
      selectedSubject !== 'all'
        ? topicsTree.find((s) => s.subject === selectedSubject) || null
        : null,
    [selectedSubject, topicsTree]
  );

  const normalizedLogoUrl = useMemo(
    () => normalizeUniversityLogoUrl(university.logo_url),
    [university.logo_url]
  );
  const [logoImgLoaded, setLogoImgLoaded] = useState(false);
  const [logoImgFailed, setLogoImgFailed] = useState(false);

  useEffect(() => {
    setLogoImgLoaded(false);
    setLogoImgFailed(false);
  }, [normalizedLogoUrl]);

  const headerPillLabel =
    university.name.replace(/\s*\(.*?\)\s*/g, '').trim() || university.name;
  const initials = useMemo(() => getUniversityInitials(university.name), [university.name]);

  const canStart = !loadingTopics && !topicsError && !loadingMcqs && isTimeValid && stats.sessionQuestions > 0;
  const shouldRefreshCount = Boolean(testError && /^Loaded \d+ of \d+ distinct questions/.test(testError) && onRetryTopics);

  const handleStartClick = () => {
    if (!canStart || selectedMinutes === null) return;
    onStartTest(selectedMinutes, paper?.id ?? paperId, paper && selectedSubject === 'all' ? booklet : '', stats.sessionQuestions);
  };

  const formattedMarks = Number.isInteger(stats.sessionMarks)
    ? formatNumber(stats.sessionMarks)
    : formatCleanNumber(stats.sessionMarks);

  return (
    <div
      className="relative flex flex-col w-full h-full min-h-0 overflow-hidden bg-[rgba(17,17,20,0.45)] dark:bg-[rgba(0,0,0,0.62)]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      {/* Top floating university pill + X close button (stays visible above sheet) */}
      <header
        className="shrink-0 w-full px-4 sm:px-6 flex items-center justify-between gap-3 z-10 pointer-events-none"
        style={{
          paddingTop: 'max(14px, env(safe-area-inset-top, 14px))',
          paddingBottom: '12px',
        }}
      >
        <div
          className="pointer-events-auto nt-chip nt-chip--exam inline-flex items-center gap-2.5 !h-[44px] !min-h-[44px] !max-h-[44px] !pl-2 !pr-4 shadow-[0_2px_10px_rgba(0,0,0,0.08)]"
          title={university.name}
        >
          <UniversityLogoBox
            name={university.name}
            logoUrl={university.logo_url}
            size="xs"
            eager
            className="!w-[28px] !h-[28px] !rounded-[9px]"
          />
          <span className="font-extrabold text-[15px] tracking-tight truncate">
            {headerPillLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => dismissSlidingPanel(e.currentTarget.parentElement?.parentElement?.querySelector('[data-boardly-swipe-panel]') ?? null, onClose)}
          aria-label="Close configure test"
          className="hidden sm:inline-flex pointer-events-auto nt-chip nt-chip--icon !w-auto !px-3 !h-[44px] !min-w-[44px] !min-h-[44px] !max-h-[44px] shadow-[0_2px_10px_rgba(0,0,0,0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span className="text-xs font-semibold">Close</span>
        </button>
      </header>

      {/* Sheet (mobile bottom sheet) / Centered modal (desktop) */}
      <div
        className="flex-1 min-h-0 w-full flex items-end sm:items-center justify-center sm:px-6 sm:pb-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <section
          data-boardly-swipe-panel="enter"
          aria-label={t('dashboard.setupTest')}
          onClick={(e) => e.stopPropagation()}
          className="w-full min-w-0 sm:max-w-[520px] max-h-full sm:max-h-[min(85dvh,820px)] bg-[var(--surface)] rounded-t-[30px] sm:rounded-[28px] shadow-[var(--shadow-panel)] sm:border sm:border-[var(--border)] flex flex-col overflow-hidden boardly-motion-panel"
        >
          <SheetDismissGrip className="boardly-sheet-mobile-grip" label="Close configure test" onDismiss={onClose} />

          {/* Scrollable sheet body */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-5 sm:px-7 pt-4 sm:pt-6 pb-5 overscroll-contain">
            <div className="mb-4">
              {combined ? <p className="text-sm text-[var(--text-muted)]">Practice matching questions across this university and compatible linked banks. Each session draws up to 100. This is not an official mock paper.</p> : <UniversityPaperPicker bank={university} value={paperId} inventory={bankTopics} checking={loadingTopics}
                onChange={(id) => { setPaperId(id); onSelectSubject('all'); onSelectTopic('all'); }} />}
              {papers.length>0 && <p className="mt-2 text-sm text-[var(--text-muted)]">This mock uses the selected paper's subjects; linked practice is separate.</p>}
            </div>
            {paper && selectedSubject === 'all' && <label className="block mb-4 text-sm font-semibold">
              Mock paper
              <select className="mt-1 w-full min-h-11 rounded-xl bg-[var(--surface)] text-[var(--text)] px-3 border border-[var(--border)]" value={booklet} onChange={event => setBooklet(event.target.value)}>
                <option value="">Fresh questions</option>
                {['A','B','C'].map(slot => <option key={slot} value={slot}>Booklet {slot}</option>)}
              </select>
              {booklet && <span className="block mt-1 text-xs font-normal text-[var(--text-muted)]">Each booklet saves a random paper for this tab. Questions may overlap.</span>}
            </label>}
            {/* 2. Header row */}
            <div className="flex items-center gap-3.5">
              <div
                className="relative w-[62px] h-[62px] rounded-[18px] shrink-0 flex items-center justify-center overflow-hidden select-none"
                style={{
                  background: logoImgLoaded
                    ? 'var(--surface)'
                    : 'linear-gradient(145deg, var(--accent), var(--accent-hover))',
                  boxShadow: logoImgLoaded
                    ? 'var(--shadow-row)'
                    : 'var(--glass-glow)',
                  border: logoImgLoaded ? '1px solid var(--border)' : 'none',
                }}
              >
                {!logoImgLoaded && (
                  <span className="text-white font-extrabold text-[19px] tracking-tight leading-none px-1 truncate">
                    {initials}
                  </span>
                )}
                {normalizedLogoUrl && !logoImgFailed && (
                  <img
                    src={normalizedLogoUrl}
                    alt={`${university.name} logo`}
                    referrerPolicy="no-referrer"
                    loading="eager"
                    decoding="async"
                    onLoad={(e) => {
                      if (e.currentTarget.naturalWidth > 0) {
                        setLogoImgLoaded(true);
                      } else {
                        setLogoImgFailed(true);
                      }
                    }}
                    onError={() => {
                      setLogoImgFailed(true);
                      setLogoImgLoaded(false);
                    }}
                    className={
                      logoImgLoaded
                        ? 'w-full h-full object-contain p-2'
                        : 'absolute opacity-0 pointer-events-none w-0 h-0'
                    }
                  />
                )}
              </div>

              <div className="flex-1 min-w-0 text-start">
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--accent-text)]">
                  {t('dashboard.setupTest')}
                </div>
                <h2 className="text-[24px] sm:text-[26px] font-extrabold text-[var(--text-primary)] leading-[1.15] tracking-tight truncate mt-0.5">
                  {university.name}
                </h2>
                {fullName && (
                  <p className="text-[13px] text-[var(--text-muted)] leading-snug mt-0.5 line-clamp-2">
                    {fullName}
                  </p>
                )}
              </div>
            </div>

            {/* 3. Stats tiles (live Questions, Marks, Minutes) */}
            <div className="grid grid-cols-3 gap-2.5 mt-4">
              <div className="rounded-[18px] bg-[var(--surface-raised)] border border-[var(--border)] py-3 px-1.5 text-center">
                <div className="text-[26px] sm:text-[28px] font-bold text-[var(--text-primary)] leading-[1.1] tabular-nums ltr-nums">
                  {loadingTopics || topicsError ? '—' : formatNumber(stats.sessionQuestions)}
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mt-1">
                  Questions
                </div>
              </div>

              <div className="rounded-[18px] bg-[var(--surface-raised)] border border-[var(--border)] py-3 px-1.5 text-center">
                <div className="text-[26px] sm:text-[28px] font-bold text-[var(--text-primary)] leading-[1.1] tabular-nums ltr-nums">
                  {loadingTopics || topicsError ? '—' : formattedMarks}
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mt-1">
                  Marks
                </div>
              </div>

              <div className="rounded-[18px] bg-[var(--surface-raised)] border border-[var(--border)] py-3 px-1.5 text-center">
                <div className="text-[26px] sm:text-[28px] font-bold text-[var(--text-primary)] leading-[1.1] tabular-nums ltr-nums">
                  {selectedMinutes !== null ? formatNumber(selectedMinutes) : '—'}
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mt-1">
                  Minutes
                </div>
              </div>
            </div>

            {/* 4. Marking line */}
            <div className="flex items-center flex-wrap gap-2 mt-3 text-[13px] text-[var(--text-secondary)] text-start">
              <span className="inline-flex items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold px-2.5 py-1 text-[12.5px] leading-none tabular-nums ltr-nums shrink-0">
                {marking.pillText}
              </span>
              <span className="leading-snug">{marking.sentence}</span>
            </div>

            {/* 5. Sections block (rendered only when real university section config exists) */}
            {sectionsModel && (
              <div className="mt-[18px] text-start">
                <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-[var(--text-muted)] mb-2">
                  Pattern reference
                </h3>

                {sectionsModel.mcqRows.length > 0 && (
                  <div
                    className="flex gap-[3px] h-[8px] w-full"
                    role="img"
                    aria-label={`Section distribution across ${sectionsModel.mcqRows.length} MCQ sections`}
                  >
                    {sectionsModel.mcqRows.map((sec) => (
                      <span
                        key={sec.key}
                        className="rounded-[4px] h-full min-w-[4px]"
                        style={{
                          flexGrow: sec.count,
                          flexBasis: 0,
                          backgroundColor: sec.color,
                        }}
                      />
                    ))}
                  </div>
                )}

                <div className="mt-1.5">
                  {sectionsModel.rows.map((sec) => (
                    <div
                      key={sec.key}
                      className="flex items-center gap-2.5 py-[9px] border-b border-[var(--divider)] last:border-b-0"
                    >
                      <span
                        className="w-[10px] h-[10px] rounded-full shrink-0"
                        style={{ backgroundColor: sec.color }}
                        aria-hidden="true"
                      />
                      <span
                        className={`text-[14.5px] sm:text-[15px] font-semibold truncate ${
                          sec.isMcq
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {sec.name}
                      </span>
                      <span className="text-[12px] text-[var(--text-muted)] whitespace-nowrap shrink-0">
                        {sec.note}
                      </span>
                      <span className="flex-1 min-w-2" />
                      <span
                        className={`text-[15px] font-bold tabular-nums ltr-nums shrink-0 ${
                          sec.isMcq
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {sec.isMcq || sec.count > 0 ? formatNumber(sec.count) : '—'}
                      </span>
                    </div>
                  ))}
                </div>

                {sectionsModel.hasNonMcq && (
                  <p className="text-[12px] text-[var(--text-muted)] mt-2">
                    Practice covers the MCQ sections only.
                  </p>
                )}
              </div>
            )}

            {/* 6. Subjects (single horizontally scrollable row on mobile with right-edge bleed, wrapped on desktop) */}
            <div className="mt-[18px] text-start">
              <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-[var(--text-muted)] mb-2">
                {t('dashboard.subjects')}
              </h3>

              {topicsError ? (
                <div role="alert" className="text-sm text-[var(--text-muted)]">Question inventory could not be loaded. <button type="button" className="underline font-semibold text-[var(--accent-text)]" onClick={onRetryTopics}>Retry</button></div>
              ) : loadingTopics ? (
                <div
                  className="flex flex-nowrap sm:flex-wrap gap-2 overflow-hidden -mx-5 px-5 sm:mx-0 sm:px-0"
                  aria-hidden="true"
                >
                  <div className="h-[44px] w-36 rounded-full skeleton-shimmer shrink-0" />
                  <div className="h-[44px] w-40 rounded-full skeleton-shimmer shrink-0" />
                  <div className="h-[44px] w-28 rounded-full skeleton-shimmer shrink-0" />
                </div>
              ) : papers.length && !paper ? (
                <p className="text-sm text-[var(--text-muted)]">Choose a stream to see its subjects.</p>
              ) : (
                <div className="flex flex-nowrap sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible -mx-5 px-5 sm:mx-0 sm:px-0 pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                  <button
                    type="button"
                    data-boardly-motion-choice aria-pressed={selectedSubject === 'all'}
                    onClick={() => {
                      onSelectSubject('all');
                      onSelectTopic('all');
                    }}
                    className={`min-h-[44px] px-3.5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      selectedSubject === 'all'
                        ? 'bg-[var(--accent-soft)] border-[1.5px] border-[var(--accent)] text-[var(--accent-text)]'
                        : 'bg-[var(--surface-raised)] border-[1.5px] border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {paper ? 'All in this paper' : t('dashboard.allSubjects')}
                  </button>

                  {topicsTree.map((s) => {
                    const isSelected = selectedSubject === s.subject;
                    return (
                      <button
                        key={s.subject}
                        type="button"
                        data-boardly-motion-choice aria-pressed={isSelected}
                        onClick={() => {
                          onSelectSubject(s.subject);
                          onSelectTopic('all');
                        }}
                        className={`min-h-[44px] px-3.5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                          isSelected
                            ? 'bg-[var(--accent-soft)] border-[1.5px] border-[var(--accent)] text-[var(--accent-text)]'
                            : 'bg-[var(--surface-raised)] border-[1.5px] border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        {s.subject}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Topics row (shown when a single subject is selected) */}
            {selectedSubject !== 'all' && activeSubjectEntry && (
              <div className="mt-4 text-start">
                <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-[var(--text-muted)] mb-2">
                  {t('dashboard.topics')}
                </h3>

                <div className="flex flex-nowrap sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible -mx-5 px-5 sm:mx-0 sm:px-0 pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                  <button
                    type="button"
                    data-boardly-motion-choice aria-pressed={selectedTopic === 'all'}
                    onClick={() => onSelectTopic('all')}
                    className={`min-h-[44px] px-3.5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      selectedTopic === 'all'
                        ? 'bg-[var(--accent-soft)] border-[1.5px] border-[var(--accent)] text-[var(--accent-text)]'
                        : 'bg-[var(--surface-raised)] border-[1.5px] border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {t('dashboard.allTopics')}
                  </button>

                  {activeSubjectEntry.topics.map((topicItem) => {
                    const isSelected = selectedTopic === topicItem.topic;
                    return (
                      <button
                        key={topicItem.topic}
                        type="button"
                        data-boardly-motion-choice aria-pressed={isSelected}
                        onClick={() => onSelectTopic(topicItem.topic)}
                        className={`min-h-[44px] px-3.5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                          isSelected
                            ? 'bg-[var(--accent-soft)] border-[1.5px] border-[var(--accent)] text-[var(--accent-text)]'
                            : 'bg-[var(--surface-raised)] border-[1.5px] border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        {topicItem.topic}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 7. Time selector */}
            <div className="mt-[18px] text-start">
              <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-[var(--text-muted)] mb-2">
                Time
              </h3>

              <div
                role="radiogroup"
                aria-label="Test duration"
                className="grid grid-cols-4 gap-1 bg-[var(--surface-muted)] rounded-[15px] p-[5px]"
              >
                {(
                  [
                    { key: 'default' as const, label: 'Default' },
                    { key: 'pct75' as const, label: `${formatNumber(timePresets.preset75)} min` },
                    { key: 'pct50' as const, label: `${formatNumber(timePresets.preset50)} min` },
                    { key: 'custom' as const, label: 'Custom' },
                  ] as const
                ).map((opt) => {
                  const isActive = timeOption === opt.key;
                  return (
                    <label
                      key={opt.key}
                      className={`relative flex items-center justify-center min-h-[44px] min-w-0 break-words text-center px-1 rounded-[12px] text-xs sm:text-[14px] font-semibold transition-colors cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent)] ${
                        isActive
                          ? 'bg-[var(--accent)] text-white shadow-[var(--glass-glow)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <input
                        className="sr-only"
                        type="radio"
                        name={durationGroupName}
                        checked={isActive}
                        onChange={() => setTimeOption(opt.key)}
                        aria-label={opt.key === 'default' ? `Default, ${formatNumber(timePresets.official)} minutes` : undefined}
                      />
                      {opt.label}
                    </label>
                  );
                })}
              </div>

              {timeOption === 'custom' && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-center gap-2.5 rounded-[14px] bg-[var(--surface-raised)] border border-[var(--border)] px-3.5 py-1.5 focus-within:border-[var(--accent)] transition-colors">
                    <label
                      htmlFor="configure-test-custom-minutes"
                      className="text-[13px] font-medium text-[var(--text-secondary)] whitespace-nowrap"
                    >
                      Minutes
                    </label>
                    <input
                      id="configure-test-custom-minutes"
                      type="number"
                      inputMode="numeric"
                      min={MIN_CUSTOM_MINUTES}
                      max={MAX_CUSTOM_MINUTES}
                      step={1}
                      value={customMinutesInput}
                      onChange={(e) => setCustomMinutesInput(e.target.value)}
                      placeholder={String(timePresets.official)}
                      aria-invalid={!customValidation.valid}
                      aria-describedby={!customValidation.valid ? "configure-test-custom-error" : undefined}
                      className="flex-1 min-w-0 min-h-[38px] bg-transparent text-[15px] font-bold text-[var(--text-primary)] tabular-nums ltr-nums focus:outline-none"
                    />
                    <span className="text-[12px] text-[var(--text-muted)] whitespace-nowrap">
                      {MIN_CUSTOM_MINUTES}–{MAX_CUSTOM_MINUTES} min
                    </span>
                  </div>
                  {!customValidation.valid && customValidation.error && (
                    <p
                      role="alert"
                      id="configure-test-custom-error"
                      className="text-[12px] font-medium text-[var(--accent-text)] px-1"
                    >
                      {customValidation.error}
                    </p>
                  )}
                </div>
              )}
            </div>

            {accessiblePracticeCount(university) > university.mcq_count && (
              <Link to={`/dashboard/practice?practiceMode=quick&university=${encodeURIComponent(university.slug)}`}
                onClick={onClose}
                className="mt-4 flex min-h-11 items-center justify-center rounded-2xl border border-[var(--border)] text-sm font-semibold text-[var(--accent-text)]">
                Browse linked practice questions
              </Link>
            )}

            {/* Existing error notice (e.g., daily limit or fetch error) */}
            {testError && (
              <div
                role="alert"
                className="mt-4 rounded-[16px] bg-[var(--danger-bg)] border border-[var(--danger-border)] p-3.5 text-xs text-[var(--danger)] flex flex-wrap items-center justify-between gap-2 text-start"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle size={15} className="shrink-0" />
                  <span className="min-w-0 break-words">{testError}</span>
                </div>
                <button
                  type="button"
                  disabled={shouldRefreshCount ? loadingTopics : !canStart}
                  onClick={shouldRefreshCount ? onRetryTopics : handleStartClick}
                  className="inline-flex items-center justify-center min-h-[36px] px-3.5 rounded-full text-xs font-semibold bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer disabled:opacity-55 shrink-0"
                >
                  {shouldRefreshCount ? 'Refresh questions' : 'Retry'}
                </button>
              </div>
            )}
          </div>

          {/* 8. Fixed bottom Start area */}
          <div
            className="shrink-0 px-5 sm:px-7 pt-3 bg-[var(--surface)] border-t border-[var(--border)]"
            style={{
              paddingBottom: 'max(16px, env(safe-area-inset-bottom, 16px))',
            }}
          >
            <button
              type="button"
              disabled={!canStart}
              onClick={handleStartClick}
              className="w-full min-h-[54px] px-5 py-3.5 rounded-full text-white font-bold text-[16px] sm:text-[17px] flex items-center justify-center gap-1.5 transition-all active:scale-[0.99] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent)]"
              style={{
                background: 'var(--accent)',
                boxShadow: canStart ? 'var(--glass-glow)' : 'none',
              }}
            >
              <span>{papers.length ? t('dashboard.startTest') : 'Start practice'}</span>
              {selectedMinutes !== null ? (
                <span className="font-medium opacity-90 tabular-nums ltr-nums">
                  · {formatNumber(selectedMinutes)} min →
                </span>
              ) : (
                <span className="font-medium opacity-90">→</span>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] mt-1 rounded-full text-[14px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {t('common.cancel')}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
