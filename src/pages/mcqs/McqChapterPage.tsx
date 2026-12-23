import React, { useState, useEffect } from 'react';
import { useParams, Link, Navigate, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  XCircle,
  Sparkles,
  ArrowRight,
  Lock,
  FolderOpen,
  Share2,
  Check,
} from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { MathText } from '@/components/ui/MathText';
import { SYLLABUS_MAP } from '@/constants/syllabusMap';
import { formatSubjectName } from '@/constants/taxonomy';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { UNIVERSITY_META } from '@/utils/routeSeoMeta';
import { McqSubjectPage } from './McqSubjectPage';
import { publicChapterPosition, publicChapterSlug } from './publicChapters';
import { getPublicMcqPreview } from './publicMcqPreviews';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { AdSlot } from '@/components/AdSlot';
import { AD_SLOTS } from '@/config/ads';
import { useAdsConfig } from '@/services/adsConfigService';

const VALID_SUBJECT_KEYS = new Set([
  'physics',
  'phy',
  'chemistry',
  'chem',
  'biology',
  'bio',
  'mathematics',
  'math',
  'maths',
  'computer-science',
  'computer',
  'cs',
  'ics',
  'english',
  'eng',
]);

export const McqChapterPage: React.FC = () => {
  const params = useParams<{
    university?: string;
    subject?: string;
    subjectId?: string;
    chapter?: string;
  }>();
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();
  const member = !!user && !user.isAnonymous && !isGuest;
  const { requireAuth } = useAuthGate();
  const { config: adsConfig } = useAdsConfig();
  const mcqFeedEveryN = Math.max(2, adsConfig.slots.mcq_chapter_feed?.everyN || 6);

  const rawUniParam = (params.university || '').toLowerCase().trim();
  const rawSubjParam = (params.subject || params.subjectId || 'physics').toLowerCase().trim();
  const rawChapParam = (params.chapter || 'vectors-and-equilibrium').toLowerCase().trim();

  // If 2-segment URL /mcqs/:subject/:chapter has a university in the first segment (e.g., /mcqs/mdcat/biology),
  // delegate to McqSubjectPage for that University + Subject combination.
  const isTwoSegmentUniSubject =
    !rawUniParam && Boolean(UNIVERSITY_META[rawSubjParam]);

  const universityKey = isTwoSegmentUniSubject ? rawSubjParam : rawUniParam;
  const uniMeta = universityKey ? UNIVERSITY_META[universityKey] : undefined;
  const subject = isTwoSegmentUniSubject ? rawChapParam : rawSubjParam;
  const chapter = rawChapParam;

  const subjectName = formatSubjectName(subject);

  // Resolve exact human chapter title from SYLLABUS_MAP if available
  const syllabusKey =
    subject.toLowerCase() === 'computer' ||
    subject.toLowerCase() === 'cs' ||
    subject.toLowerCase() === 'ics'
      ? 'computer-science'
      : subject.toLowerCase() === 'math' || subject.toLowerCase() === 'maths'
      ? 'mathematics'
      : subject.toLowerCase() === 'phy'
      ? 'physics'
      : subject.toLowerCase() === 'chem'
      ? 'chemistry'
      : subject.toLowerCase() === 'bio'
      ? 'biology'
      : subject.toLowerCase() === 'eng'
      ? 'english'
      : subject.toLowerCase();
  const syllabusEntry = SYLLABUS_MAP[syllabusKey];
  const syllabusChapters = syllabusEntry
    ? [...syllabusEntry.chaptersClass11, ...syllabusEntry.chaptersClass12]
    : [];
  const allSyllabusChapters = syllabusChapters.map((c) => c.name);
  const position = publicChapterPosition(allSyllabusChapters, chapter);
  const matchedChapterTitle = allSyllabusChapters[position];
  const chapterId = syllabusChapters[position]?.id || '';
  const chapterSlug = matchedChapterTitle ? publicChapterSlug(matchedChapterTitle) : '';
  const subjectPath = uniMeta
    ? `/mcqs/${universityKey}/${syllabusKey}`
    : `/mcqs/${syllabusKey}`;
  const relatedChapters = allSyllabusChapters.filter((_, idx) => idx !== position).slice(0, 6);
  const nextChapterName = position >= 0 ? allSyllabusChapters[position + 1] : undefined;

  const { chapterQuestions, sampleQuestions } = getPublicMcqPreview(syllabusKey, chapterId);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [generalVisible, setGeneralVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showAllAnswers, setShowAllAnswers] = useState(false);

  useEffect(() => {
    setSelectedAnswers({});
    setGeneralVisible(false);
    setCopied(false);
    setShowAllAnswers(false);
  }, [subjectPath, chapterSlug]);

  if (isTwoSegmentUniSubject) {
    return (
      <McqSubjectPage
        universityOverride={rawSubjParam}
        subjectOverride={rawChapParam}
      />
    );
  }

  if (
    subject === 'general' ||
    subject === 'all' ||
    chapter === 'general' ||
    chapter === 'all'
  ) {
    return (
      <McqSubjectPage
        universityOverride={universityKey || undefined}
        subjectOverride={subject === 'general' || subject === 'all' ? 'general' : syllabusKey}
      />
    );
  }

  if (!VALID_SUBJECT_KEYS.has(subject) || (universityKey && !uniMeta) || !matchedChapterTitle) {
    return <NotFoundPage />;
  }

  if (universityKey === 'nust' && !['mathematics', 'physics', 'english'].includes(syllabusKey)) {
    return <Navigate replace to={`/mcqs/${syllabusKey}/${chapterSlug}`} />;
  }

  const canonicalPath = `${subjectPath}/${chapterSlug}`;
  const chapterIntroParagraph = `Practice ${matchedChapterTitle} in ${subjectName}. Answer questions and review worked explanations without signing in. These are Boardly practice questions, not official past-paper reproductions.`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Quiz',
    name: `${matchedChapterTitle} — ${uniMeta ? `${uniMeta.name} ` : ''}${subjectName} MCQs`,
    about: {
      '@type': 'Thing',
      name: `${subjectName}: ${matchedChapterTitle}`,
    },
    educationalAlignment: {
      '@type': 'AlignmentObject',
      alignmentType: 'educationalSubject',
      targetName: subjectName,
    },
    hasPart: sampleQuestions
      .filter((q) => q.correctIndex >= 0 && Boolean(q.options[q.correctIndex]))
      .map((q) => ({
        '@type': 'Question',
        eduQuestionType: 'Multiple choice',
        text: q.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: q.options[q.correctIndex],
        },
      })),
  };

  const handlePracticeAndSave = () => {
    const targetCockpit = `/practice?subject=${encodeURIComponent(syllabusKey)}&chapter=${encodeURIComponent(
      matchedChapterTitle
    )}${uniMeta ? `&university=${universityKey.toUpperCase()}` : ''}`;
    requireAuth(
      `start a full ${matchedChapterTitle} practice session and save your progress`,
      () => {
        navigate(targetCockpit);
      },
      targetCockpit
    );
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title={`${matchedChapterTitle} MCQs — ${
          uniMeta ? `${uniMeta.name} ` : ''
        }${subjectName} Class 11 & 12 / Entrance Prep`}
        description={`Practice ${matchedChapterTitle} MCQs in ${subjectName} for ${
          uniMeta ? uniMeta.fullName : 'FBISE, Punjab Board, MDCAT, NUST NET, and ECAT'
        } on Boardly.`}
        canonicalPath={canonicalPath}
        noindex={Boolean(universityKey) || (chapterQuestions?.length ?? 0) < 3}
        jsonLd={chapterQuestions ? jsonLd : undefined}
      />

      <div className="max-w-4xl mx-auto">
        <Breadcrumbs
          items={
            uniMeta
              ? [
                  { label: 'Subject MCQs', href: '/mcqs' },
                  { label: uniMeta.name, href: `/mcqs/${universityKey}` },
                  {
                    label: subjectName,
                    href: `/mcqs/${universityKey}/${syllabusKey}`,
                  },
                  { label: matchedChapterTitle },
                ]
              : [
                  { label: 'Subject MCQs', href: '/mcqs' },
                  { label: subjectName, href: `/mcqs/${syllabusKey}` },
                  { label: matchedChapterTitle },
                ]
          }
        />

        {/* Chapter Overview Header */}
        <section className="glass-panel p-8 sm:p-10 mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="section-chip-red">
              <Sparkles size={13} />
              <span>
                {uniMeta ? `${uniMeta.name} · ` : ''}
                {subjectName} · Chapter Practice
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const link = `${window.location.origin}${canonicalPath}`;
                  try { await navigator.clipboard.writeText(link); }
                  catch { setCopied(false); window.prompt('Copy this link manually', link); return; }
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="glass-pill px-3 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check size={13} className="text-[var(--success)]" /> : <Share2 size={13} />}
                <span>{copied ? 'Link Copied' : 'Share'}</span>
              </button>
              <span className="glass-pill px-3 py-1 text-xs text-[var(--muted)]">
                {sampleQuestions.length} free {chapterQuestions ? 'chapter' : 'subject'} questions
              </span>
            </div>
          </div>

          <h1 className="font-heading text-3xl sm:text-4xl font-bold text-[var(--text)] mb-3">
            {matchedChapterTitle} — {uniMeta ? `${uniMeta.name} ` : ''}
            {subjectName} MCQs
          </h1>

          <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed mb-6">
            {chapterIntroParagraph}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {!member && sampleQuestions.length > 0 && (
              <button type="button" className="btn-primary min-h-11 px-5 py-3 text-sm font-semibold"
                onClick={() => {
                  setGeneralVisible(true);
                  const section = document.getElementById('sample-practice');
                  section?.focus({ preventScroll: true });
                  section?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
                }}>
                {chapterQuestions ? 'Try free chapter questions' : 'Try free subject questions'}
              </button>
            )}
            <button
              type="button"
              onClick={handlePracticeAndSave}
              className={`${member || !sampleQuestions.length ? 'btn-primary' : 'btn-secondary'} px-6 py-3 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer`}
            >
              {member ? <BookOpen size={16} /> : <Lock size={15} />}
              <span>
                {member
                  ? `Open Full ${matchedChapterTitle} Cockpit`
                  : 'Sign in to Practice & Save Progress'}
              </span>
              <ArrowRight size={15} />
            </button>

            <Link
              to={`/material/subject/${syllabusKey}`}
              className="btn-secondary px-5 py-3 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
            >
              <FolderOpen size={15} />
              <span>{subjectName} Notes &amp; PDFs</span>
            </Link>
          </div>
        </section>

        {/* Interactive Guest Sample MCQs */}
        <section id="sample-practice" tabIndex={-1} className="scroll-mt-32 space-y-6 mb-10">
          {sampleQuestions.length > 0 && (chapterQuestions || generalVisible) && (
            <div className="rounded-2xl border border-[var(--border)] p-4">
              <p role="status" className="flex justify-between gap-2 text-sm font-semibold">
                <span>{Object.keys(selectedAnswers).length} of {sampleQuestions.length} answered</span>
                <span>{sampleQuestions.filter(q => q.correctIndex >= 0 && selectedAnswers[q.id] === q.correctIndex).length} correct</span>
              </p>
              <progress aria-label="Sample practice progress" max={sampleQuestions.length}
                value={Object.keys(selectedAnswers).length} className="mt-2 w-full accent-[var(--accent)]" />
            </div>
          )}
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-[var(--text)]">
              {chapterQuestions ? 'Chapter practice' : `General ${subjectName} Sample Questions`}
            </h2>
            <div className="flex items-center gap-3 flex-wrap">
              {sampleQuestions.length > 0 && (chapterQuestions || generalVisible) && (
                <button type="button" aria-pressed={showAllAnswers}
                  className="text-xs font-semibold underline min-h-11"
                  onClick={() => setShowAllAnswers(v => !v)}>
                  {showAllAnswers ? 'Hide all answers' : 'Show all answers'}
                </button>
              )}
              {Object.keys(selectedAnswers).length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAnswers({})}
                  className="text-xs text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Reset Sample Answers</span>
                </button>
              )}
              {nextChapterName && (
                <Link
                  to={`${subjectPath}/${publicChapterSlug(nextChapterName)}`}
                  className="text-xs text-[var(--accent-text)] hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <span>Next Test: {nextChapterName}</span>
                  <ArrowRight size={12} />
                </Link>
              )}
            </div>
          </div>

          {!chapterQuestions && (
            <p className="text-sm text-[var(--text-secondary)]">
              No public sample questions are available for this chapter yet. <Link className="underline" to={subjectPath}>Choose another chapter</Link> or open the optional subject review below.
            </p>
          )}

          {!chapterQuestions && <button type="button" className="btn-secondary px-4 py-3" onClick={() => setGeneralVisible(v => !v)}>{generalVisible ? 'Hide' : 'Show'} general {subjectName} practice</button>}
          {(chapterQuestions || generalVisible) && sampleQuestions.map((mcq, qIdx) => {
            const chosenIdx = selectedAnswers[mcq.id];
            const hasAnswered = chosenIdx !== undefined;
            const isCorrect = chosenIdx === mcq.correctIndex;

            return (
              <React.Fragment key={mcq.id}>
                <div className="glass-card p-6 sm:p-7">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="font-heading text-sm font-bold text-[var(--accent-text)]">
                    Question {String(qIdx + 1).padStart(2, '0')}
                  </span>
                  <span className="glass-pill px-2.5 py-0.5 text-[11px] text-[var(--muted)]">
                    {mcq.difficulty}
                  </span>
                </div>

                <div className="text-sm sm:text-base font-medium text-[var(--text)] leading-relaxed mb-5">
                  <MathText text={mcq.question} block />
                </div>

                {/* Options */}
                <div className="space-y-2.5">
                  {mcq.options.map((opt, optIdx) => {
                    const isThisChosen = chosenIdx === optIdx;
                    const isThisCorrect = mcq.correctIndex === optIdx;

                    let optionStyle =
                      'bg-[var(--surface-raised)] border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]';
                    if (hasAnswered || showAllAnswers) {
                      if (isThisCorrect) {
                        optionStyle =
                          'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--text)] font-semibold';
                      } else if (isThisChosen && !isThisCorrect) {
                        optionStyle =
                          'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--text)]';
                      } else {
                        optionStyle = 'bg-[var(--surface-raised)] border-[var(--border)] text-[var(--muted)]';
                      }
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        aria-pressed={isThisChosen}
                        onClick={() => {
                          setSelectedAnswers((prev) => ({ ...prev, [mcq.id]: optIdx }));
                        }}
                        className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border text-left text-xs sm:text-sm boardly-motion-control cursor-pointer ${optionStyle}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center font-sans text-xs shrink-0">
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <div className="min-w-0">
                            <MathText text={opt} />
                          </div>
                        </div>

                        {(hasAnswered || showAllAnswers) && isThisCorrect && (
                          <CheckCircle2 size={17} aria-hidden="true" className="motion-answer-mark text-[var(--success)] shrink-0" />
                        )}
                        {hasAnswered && isThisChosen && !isThisCorrect && (
                          <XCircle size={17} aria-hidden="true" className="motion-answer-mark text-[var(--danger)] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Step-by-step Explanation (only shown if explanation exists in stored data) */}
                {(hasAnswered || showAllAnswers) && (
                  <div role="status" className="mt-5 pt-4 border-t border-[var(--border)] boardly-motion-panel">
                    <div className="flex items-center gap-2 mb-2">
                      {isCorrect || !hasAnswered ? (
                        <span className="text-xs font-bold text-[var(--success)] uppercase tracking-wider">
                          Correct Answer
                        </span>
                      ) : mcq.correctIndex >= 0 && mcq.correctIndex < mcq.options.length ? (
                        <span className="text-xs font-bold text-[var(--danger)] uppercase tracking-wider">
                            Correct option: {String.fromCharCode(65 + mcq.correctIndex)} · <MathText text={mcq.options[mcq.correctIndex]} />
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider">
                          Answer recorded
                        </span>
                      )}
                    </div>
                    {mcq.explanation.trim().length > 0 && (
                      <div className="p-4 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                        <span className="text-[11px] font-sans uppercase tracking-wider text-[var(--accent-text)] block mb-1.5">
                          Explanation
                        </span>
                        <MathText text={mcq.explanation} block />
                      </div>
                    )}
                  </div>
                )}

                {/* Visible Answer & Stored Explanation Drawer for verified questions */}
                {!hasAnswered && !showAllAnswers &&
                  mcq.correctIndex >= 0 &&
                  mcq.correctIndex < mcq.options.length &&
                  mcq.explanation.trim().length > 0 && (
                    <details className="mt-4 pt-3 border-t border-[var(--border)] text-xs sm:text-sm text-[var(--text-secondary)]">
                      <summary className="cursor-pointer font-semibold text-[var(--accent-text)] select-none">
                        View Verified Answer &amp; Explanation
                      </summary>
                      <div className="mt-2.5 p-3.5 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] space-y-1.5 leading-relaxed">
                        <p className="font-semibold text-[var(--text)]">
                          Correct Answer: {String.fromCharCode(65 + mcq.correctIndex)} —{' '}
                          <MathText text={mcq.options[mcq.correctIndex]} />
                        </p>
                        <MathText text={mcq.explanation} block />
                      </div>
                    </details>
                  )}
              </div>
              {(qIdx + 1) % mcqFeedEveryN === 0 && qIdx < sampleQuestions.length - 1 && (
                <AdSlot
                  slotId={AD_SLOTS.mcq_chapter_feed}
                  instanceKey={`mcq-${qIdx}`}
                  wrapperClassName="my-6 sm:my-8"
                />
              )}
              </React.Fragment>
            );
          })}
        </section>

        {/* Ad Slot at end of MCQ chapter */}


        {/* Sign in to Practice & Save Progress Banner */}
        <section className="glass-panel p-8 text-center mb-8">
          <h2 className="font-heading text-2xl font-bold text-[var(--text)] mb-2">
            Ready to Master All {matchedChapterTitle} Questions?
          </h2>
          <p className="text-xs sm:text-sm text-[var(--muted)] max-w-xl mx-auto mb-6">
            {member ? "Continue with" : "Sign in to unlock"} full-length timed practice sessions, penalty marking simulations, weak-topic analytics, and saved attempt history for {subjectName}.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={handlePracticeAndSave}
              className="btn-primary px-6 py-3 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>{member ? 'Open full practice' : 'Sign in to Practice & Save Progress'}</span>
              <ArrowRight size={14} />
            </button>
            <Link
              to={uniMeta ? `/mcqs/${universityKey}/${syllabusKey}` : `/mcqs/${syllabusKey}`}
              className="btn-secondary px-5 py-3 text-xs font-semibold"
            >
              More {uniMeta ? `${uniMeta.name} ` : ''}
              {subjectName} Chapters
            </Link>
          </div>
        </section>
        <AdSlot slotId={AD_SLOTS.mcq_chapter_end} wrapperClassName="my-6 sm:my-8 mb-10" />

        {/* Related Chapters in Subject */}
        {relatedChapters.length > 0 && (
          <section className="glass-panel p-6 sm:p-8">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-heading text-xl font-bold text-[var(--text)]">
                More Chapters in {uniMeta ? `${uniMeta.name} ` : ''}
                {subjectName}
              </h2>
              <Link
                to={uniMeta ? `/mcqs/${universityKey}/${syllabusKey}` : `/mcqs/${syllabusKey}`}
                className="text-xs text-[var(--accent-text)] hover:underline font-semibold"
              >
                View All Chapters →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {relatedChapters.map((relCh) => (
                <Link
                  key={relCh}
                  to={
                    uniMeta
                      ? `/mcqs/${universityKey}/${syllabusKey}/${publicChapterSlug(relCh)}`
                      : `/mcqs/${syllabusKey}/${publicChapterSlug(relCh)}`
                  }
                  className="glass-card-interactive p-4 flex items-center justify-between gap-2"
                >
                  <span className="text-xs sm:text-sm font-medium text-[var(--text)] truncate">
                    {relCh}
                  </span>
                  <ArrowRight size={14} className="text-[var(--accent-text)] shrink-0" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

export default McqChapterPage;
