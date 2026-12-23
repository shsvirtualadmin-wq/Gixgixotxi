import React, { useState } from 'react';
import { useParams, Link, Navigate, useLocation } from 'react-router-dom';
import { BookOpen, ArrowRight, FolderOpen, MessageSquare, GraduationCap, Share2, Check } from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { SYLLABUS_MAP, TOPIC_LISTS } from '@/constants/syllabusMap';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { UNIVERSITY_META } from '@/utils/routeSeoMeta';
import { McqsHubPage } from './McqsHubPage';
import { AdSlot } from '@/components/AdSlot';
import publicPracticeCounts from './publicPracticeCounts.json';
const counts: Record<string, number> = publicPracticeCounts;
import officialExamGuidance from './officialExamGuidance.json';
import { publicChapterSlug as slugify } from './publicChapters';

const SUBJECT_META: Record<
  string,
  {
    name: string;
    syllabusKey: string;
    topicKey: string;
    canonicalSlug: string;
  }
> = {
  physics: {
    name: 'Physics',
    syllabusKey: 'physics',
    topicKey: 'physics',
    canonicalSlug: 'physics',
  },
  phy: {
    name: 'Physics',
    syllabusKey: 'physics',
    topicKey: 'physics',
    canonicalSlug: 'physics',
  },
  chemistry: {
    name: 'Chemistry',
    syllabusKey: 'chemistry',
    topicKey: 'chemistry',
    canonicalSlug: 'chemistry',
  },
  chem: {
    name: 'Chemistry',
    syllabusKey: 'chemistry',
    topicKey: 'chemistry',
    canonicalSlug: 'chemistry',
  },
  biology: {
    name: 'Biology',
    syllabusKey: 'biology',
    topicKey: 'biology',
    canonicalSlug: 'biology',
  },
  bio: {
    name: 'Biology',
    syllabusKey: 'biology',
    topicKey: 'biology',
    canonicalSlug: 'biology',
  },
  mathematics: {
    name: 'Mathematics',
    syllabusKey: 'mathematics',
    topicKey: 'mathematics',
    canonicalSlug: 'mathematics',
  },
  math: {
    name: 'Mathematics',
    syllabusKey: 'mathematics',
    topicKey: 'mathematics',
    canonicalSlug: 'mathematics',
  },
  maths: {
    name: 'Mathematics',
    syllabusKey: 'mathematics',
    topicKey: 'mathematics',
    canonicalSlug: 'mathematics',
  },
  'computer-science': {
    name: 'Computer Science',
    syllabusKey: 'computer-science',
    topicKey: 'computer',
    canonicalSlug: 'computer-science',
  },
  computer: {
    name: 'Computer Science',
    syllabusKey: 'computer-science',
    topicKey: 'computer',
    canonicalSlug: 'computer-science',
  },
  cs: {
    name: 'Computer Science',
    syllabusKey: 'computer-science',
    topicKey: 'computer',
    canonicalSlug: 'computer-science',
  },
  ics: {
    name: 'Computer Science',
    syllabusKey: 'computer-science',
    topicKey: 'computer',
    canonicalSlug: 'computer-science',
  },
  english: {
    name: 'English',
    syllabusKey: 'english',
    topicKey: 'english',
    canonicalSlug: 'english',
  },
  eng: {
    name: 'English',
    syllabusKey: 'english',
    topicKey: 'english',
    canonicalSlug: 'english',
  },
};

const UNIVERSITY_SUBJECTS: Record<string, string[]> = {
  mdcat: ['biology', 'chemistry', 'physics', 'english'],
  nums: ['biology', 'chemistry', 'physics', 'english'],
  aku: ['biology', 'chemistry', 'physics', 'mathematics'],
  nust: ['mathematics', 'physics', 'english'],
  ecat: ['mathematics', 'physics', 'chemistry', 'computer-science', 'english'],
  fast: ['mathematics', 'physics', 'computer-science', 'english'],
  giki: ['mathematics', 'physics', 'english'],
  pieas: ['mathematics', 'physics', 'chemistry', 'english'],
};

const SUBJECT_OVERVIEW_COPY: Record<string, string> = {
  physics:
    'Physics across Class 11 (HSSC-I) and Class 12 (HSSC-II) forms a decisive portion of FBISE, Punjab, Sindh, and KPK board exams as well as PMDC MDCAT, NUST NET, UET ECAT, FAST-NUCES, and GIKI admission tests. Strong performance depends on mastering unit conversions, vector resolution, kinematics graphs, energy conservation, simple harmonic motion, thermodynamics, electrostatics, DC/AC circuits, electromagnetic induction, and modern nuclear physics. Use the chapter index below to focus your preparation on one syllabus unit at a time, review key formulas, and build speed under realistic exam timing.',
  chemistry:
    'Chemistry in FSc Pre-Medical and Pre-Engineering bridges quantitative physical principles, periodic trends in inorganic elements, and reaction mechanisms across organic families. Students preparing for FBISE, provincial BISE boards, PMDC MDCAT, NUMS, and UET ECAT are regularly tested on stoichiometry, atomic orbitals, chemical bonding, equilibrium constants, electrochemistry, s/p/d-block properties, hydrocarbons, carbonyl compounds, and macromolecules. Navigating chapter by chapter helps you connect textbook definitions directly to numerical calculations and multi-step synthesis problems.',
  biology:
    'Biology carries the highest single-subject weightage in PMDC MDCAT, NUMS, and Aga Khan University (AKU) medical entrance exams, alongside Class 11 and Class 12 Pre-Medical board examinations across Pakistan. High-scoring preparation requires precise recall of cell organelles, enzyme kinetics, bioenergetics, kingdom diversity, human organ systems, homeostasis, neural and hormonal coordination, Mendelian and molecular genetics, evolution, and biotechnology. Use the structured HSSC-I and HSSC-II chapter roadmap below to target high-yield textbook lines and diagram-based concepts systematically.',
  mathematics:
    'Mathematics is the core pillar of FSc Pre-Engineering, ICS, and Pakistan’s top engineering and computing admission tests including NUST NET, UET ECAT, FAST-NUCES, GIKI, and PIEAS. Exam papers emphasize rapid algebraic manipulation, trigonometric identities, matrices and determinants, sequences and series, analytical geometry, conic sections, limits, differentiation, integration, and vector calculus. Practicing by chapter allows you to isolate weak theorem areas, rehearse algebraic shortcuts, and gain confidence solving time-pressured multiple-choice derivations.',
  'computer-science':
    'Computer Science for ICS Part I and Part II prepares students for board examinations as well as foundational computing study. Key syllabus domains cover number systems, Boolean algebra, digital logic gates, computer architecture, operating systems, computer networks and OSI layers, relational database design and SQL normalization, structured C/C++ programming, arrays, pointers, functions, and file handling. Work through each chapter module below to reinforce both conceptual theory and code-tracing accuracy.',
  english:
    'English proficiency is tested across almost every Pakistani board exam and university admission test, including PMDC MDCAT, NUST NET, FAST-NUCES, GIKI, UET ECAT, and NTS NAT. High-yield questions focus on contextual vocabulary, synonyms and antonyms, subject-verb agreement, tense consistency, prepositions, sentence correction, active and passive voice, direct and indirect narration, and reading comprehension. Systematic topic-wise drills help eliminate common grammar traps and raise overall aggregate scores quickly.',
};

const UNIVERSITY_OVERVIEW_COPY: Record<string, string> = {
  mdcat: officialExamGuidance.mdcat.overview,
  nust: officialExamGuidance.nust.overview,
  ecat:
    'The UET ECAT (Combined Engineering Entrance Test) is the gateway exam for public engineering universities across Punjab, featuring negative marking that rewards precision over guesswork. Candidates are assessed on FSc Mathematics, Physics, English, and either Chemistry or Computer Science depending on their HSSC stream. Explore the chapter breakdown below to focus on calculation-heavy topics and build accuracy before sitting full-length timed drills.',
  fast:
    'The FAST-NUCES Undergraduate Admission Test emphasizes Advanced Mathematics, Basic Quantitative Reasoning, Physics or Computer Science, and English for BS Computer Science, AI, Cyber Security, Data Science, and Engineering degrees across Islamabad, Lahore, Karachi, Peshawar, and Chiniot-Faisalabad campuses. Negative marking makes conceptual mastery in calculus, algebra, and logical problem-solving critical. Browse the subject tracks below to plan structured chapter revision.',
  giki:
    'The GIKI Undergraduate Admission Test selects applicants for Engineering and Computing degrees at Ghulam Ishaq Khan Institute with a concentrated 80-MCQ paper focused heavily on Mathematics, Physics, and English. Questions frequently blend multiple HSSC concepts into analytical problems that test deep understanding rather than rote memorization. Use the subject directories below to target high-weightage mechanics, electromagnetism, calculus, and analytical geometry chapters.',
  nums:
    'The NUMS Entry Test is required for admission to Army Medical College (AMC) and NUMS-affiliated medical and dental colleges across Pakistan. Covering Biology, Chemistry, Physics, and English alongside psychological assessment, NUMS closely follows Federal and provincial HSSC textbooks with particular focus on conceptual clarity and textbook accuracy. Select any subject card below to jump directly into chapter-wise syllabus review.',
};

export interface McqSubjectPageProps {
  universityOverride?: string;
  subjectOverride?: string;
}

export const McqSubjectPage: React.FC<McqSubjectPageProps> = ({
  universityOverride,
  subjectOverride,
}) => {
  const params = useParams<{
    subject?: string;
    subjectId?: string;
    university?: string;
  }>();
  const location = useLocation();
  const { requireAuth } = useAuthGate();
  const [copied, setCopied] = useState(false);

  const rawUniversity = (universityOverride || params.university || '').toLowerCase().trim();
  const rawSubject = (
    subjectOverride ||
    params.subject ||
    params.subjectId ||
    ''
  )
    .toLowerCase()
    .trim();

  // Case 1: /mcqs/:university (where rawSubject is a university slug like 'mdcat', 'nust', 'ecat', 'fast', 'giki', 'pieas', 'nums', 'aku' and no separate subjectOverride is set)
  if (!rawUniversity && UNIVERSITY_META[rawSubject]) {
    const uniKey = rawSubject;
    const uni = UNIVERSITY_META[uniKey];
    const officialGuidance = uniKey === 'mdcat' || uniKey === 'nust'
      ? officialExamGuidance[uniKey]
      : undefined;
    const uniSubjectKeys = UNIVERSITY_SUBJECTS[uniKey] || [
      'physics',
      'chemistry',
      'mathematics',
      'biology',
      'english',
    ];

    return (
      <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
        <PageMeta
          title={`${uni.name} MCQs & Chapter-Wise Practice Bank — ${uni.fullName} | Boardly`}
          description={officialGuidance ? officialGuidance.overview.split('. ')[0] + '.' : uni.description}
          canonicalPath={`/mcqs/${uniKey}`}
        />

        <div className="max-w-5xl mx-auto">
          <Breadcrumbs
            items={[
              { label: 'Subject MCQs', href: '/mcqs' },
              { label: `${uni.name} Track` },
            ]}
          />

          <section className="glass-panel p-8 sm:p-10 mb-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="section-chip-red mb-3">
                <GraduationCap size={13} />
                <span>{uni.fullName}</span>
              </div>
              <h1 className="font-heading text-3xl sm:text-5xl font-bold text-[var(--text)] mb-3">
                {uni.name} MCQs &amp; Subject Bank
              </h1>
            <details className="mt-2">
              <summary className="cursor-pointer py-2 text-sm font-semibold">Syllabus overview</summary>
              <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
                {UNIVERSITY_OVERVIEW_COPY[uniKey] || `${uni.description} Select any subject or chapter below to open its dedicated ${uni.name} practice page.`}
              </p>
            </details>
              {officialGuidance && (
                <a className="mt-2 inline-block text-sm text-[var(--accent-text)] underline" href={officialGuidance.source}>
                  Official {uni.name} test format
                </a>
              )}
            </div>

            <div className="flex flex-wrap gap-3 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const link = `${window.location.origin}/mcqs/${uniKey}`;
                  try { await navigator.clipboard.writeText(link); }
                  catch { setCopied(false); window.prompt('Copy this link manually', link); return; }
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="btn-secondary px-4 py-3 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {copied ? <Check size={14} className="text-[var(--success)]" /> : <Share2 size={14} />}
                <span>{copied ? 'Link Copied' : 'Share'}</span>
              </button>
              <Link
                to={`/practice?university=${uniKey.toUpperCase()}`}
                className="btn-primary px-5 py-3 text-xs font-semibold inline-flex items-center gap-2"
              >
                <span>Start Timed {uni.name} Drill</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {uniSubjectKeys.map((sKey) => {
              const sMeta = SUBJECT_META[sKey];
              if (!sMeta) return null;
              const syl = SYLLABUS_MAP[sMeta.syllabusKey];
              const chapters = [
                ...(syl?.chaptersClass11 || []).map((c) => c.name),
                ...(syl?.chaptersClass12 || []).map((c) => c.name),
                ...(sMeta.topicKey === 'english' ? TOPIC_LISTS.english || [] : []),
              ];

              return (
                <article
                  key={sKey}
                  className="glass-panel p-6 sm:p-8 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h2 className="font-heading text-2xl font-bold text-[var(--text)]">
                        <Link
                          to={`/mcqs/${uniKey}/${sMeta.canonicalSlug}`}
                          className="hover:text-[var(--accent-text)] transition-colors"
                        >
                          {uni.name} {sMeta.name}
                        </Link>
                      </h2>
                      <span className="glass-pill px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                        {chapters.length} Chapters
                      </span>
                    </div>
                    <p className="text-xs text-[var(--muted)] mb-4">
                      High-yield {sMeta.name} chapters and past paper topics tested in {uni.name}.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {chapters.slice(0, 6).map((ch) => {
                        const chSlug = slugify(ch);
                        return (
                          <Link
                            key={chSlug}
                            to={`/mcqs/${uniKey}/${sMeta.canonicalSlug}/${chSlug}`}
                            className="px-3 py-1.5 rounded-lg bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs text-[var(--text-secondary)] hover:text-[var(--text)] transition-colors"
                          >
                            {ch}
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between">
                    <Link
                      to={`/material/subject/${sMeta.canonicalSlug}`}
                      className="text-xs text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                    >
                      {sMeta.name} Notes &amp; PDFs →
                    </Link>
                    <Link
                      to={`/mcqs/${uniKey}/${sMeta.canonicalSlug}`}
                      className="btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <span>All {sMeta.name} Chapters</span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
          <AdSlot slotId="mcq_hub" instanceKey="mcq-university" wrapperClassName="mt-6 sm:mt-8" />
        </div>
      </div>
    );
  }

  // Case 2: General / All Subjects fallback (/mcqs/general, /mcqs/all, /subjects/general)
  if (!rawUniversity && (rawSubject === 'general' || rawSubject === 'all' || !rawSubject)) {
    return <McqsHubPage />;
  }

  // Case 3: Standard Subject Page (/mcqs/:subject, /subjects/:subjectId, or /mcqs/:university/:subject)
  const meta = SUBJECT_META[rawSubject];
  const uniMeta = rawUniversity ? UNIVERSITY_META[rawUniversity] : undefined;

  if (!meta || (rawUniversity && !uniMeta)) {
    return <NotFoundPage />;
  }

  const { name: subjectName, syllabusKey, topicKey, canonicalSlug } = meta;
  if (rawUniversity === 'nust' && !UNIVERSITY_SUBJECTS.nust.includes(canonicalSlug)) {
    return <Navigate replace to={`/mcqs/${canonicalSlug}`} />;
  }
  const syllabus = SYLLABUS_MAP[syllabusKey];
  const class11Chapters = syllabus?.chaptersClass11.map((c) => c.name) || [];
  const class12Chapters = syllabus?.chaptersClass12.map((c) => c.name) || [];
  const generalTopics = (TOPIC_LISTS[topicKey] || []).map((t) => ({
    name: t,
    slug: slugify(t),
  }));

  const isSubjectsRoute = location.pathname.startsWith('/subjects');
  const chapterLinkPrefix = uniMeta
    ? `/mcqs/${rawUniversity}/${canonicalSlug}`
    : `/mcqs/${canonicalSlug}`;

  const canonicalPath = uniMeta
    ? `/mcqs/${rawUniversity}/${canonicalSlug}`
    : `/mcqs/${canonicalSlug}`;

  const pageTitle = uniMeta
    ? `${uniMeta.name} ${subjectName} MCQs — Chapter-Wise Practice & Solutions`
    : `${subjectName} MCQs — Class 11, Class 12 & Entrance Test Chapters`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: pageTitle,
    description: `Practice chapter-wise ${
      uniMeta ? `${uniMeta.name} ` : ''
    }${subjectName} MCQs with step-by-step explanations on Boardly.`,
    url: `https://boardly.cfd${canonicalPath}`,
  };

  const subjectOverviewParagraph =
    SUBJECT_OVERVIEW_COPY[canonicalSlug] ||
    `Explore Class 11 (HSSC-I) and Class 12 (HSSC-II) ${subjectName} syllabus chapters tailored for Pakistani board exams (FBISE, Punjab, Sindh, KPK) and university entrance tests.`;

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title={pageTitle}
        description={`Browse all ${
          uniMeta ? `${uniMeta.name} ` : 'Class 11 and Class 12 '
        }${subjectName} chapters on Boardly. Practice topic-wise MCQs for FBISE, Punjab Board, MDCAT, NUST NET, and ECAT with instant explanations.`}
        canonicalPath={canonicalPath}
        noindex={isSubjectsRoute || Boolean(uniMeta && !UNIVERSITY_SUBJECTS[rawUniversity as keyof typeof UNIVERSITY_SUBJECTS]?.some(subject => subject === canonicalSlug))}
        jsonLd={jsonLd}
      />

      <div className="max-w-5xl mx-auto">
        <Breadcrumbs
          items={
            uniMeta
              ? [
                  { label: 'Subject MCQs', href: '/mcqs' },
                  { label: uniMeta.name, href: `/mcqs/${rawUniversity}` },
                  { label: subjectName },
                ]
              : [
                  {
                    label: 'Subject MCQs',
                    href: '/mcqs',
                  },
                  { label: subjectName },
                ]
          }
        />

        {/* Subject Hero */}
        <section className="glass-panel p-8 sm:p-10 mb-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="section-chip-red mb-3">
              <BookOpen size={13} />
              <span>
                {uniMeta
                  ? `${uniMeta.fullName} · ${subjectName}`
                  : 'Class 11 & 12 Syllabus + Entrance Prep'}
              </span>
            </div>
            <h1 className="font-heading text-3xl sm:text-5xl font-bold text-[var(--text)] mb-3">
              {uniMeta ? `${uniMeta.name} ${subjectName}` : subjectName} Chapters &amp; MCQs
            </h1>
            <p className="text-sm font-semibold">{[...(syllabus?.chaptersClass11 ?? []), ...(syllabus?.chaptersClass12 ?? [])].reduce((sum, ch) => sum + (counts[ch.id] ?? 0), 0)} free questions · No sign-in required</p>
            <details className="mt-2">
              <summary className="cursor-pointer py-2 text-sm font-semibold">Syllabus overview</summary>
            <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {subjectOverviewParagraph}
            </p>
            </details>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={async () => {
                  const link = `${window.location.origin}${canonicalPath}`;
                  try { await navigator.clipboard.writeText(link); }
                  catch { setCopied(false); window.prompt('Copy this link manually', link); return; }
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="btn-secondary px-4 py-3 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {copied ? <Check size={14} className="text-[var(--success)]" /> : <Share2 size={14} />}
              <span>{copied ? 'Link Copied' : 'Share'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                requireAuth(
                  `start a full timed ${subjectName} test and save your progress`,
                  undefined,
                  `/practice?subject=${encodeURIComponent(canonicalSlug)}${
                    uniMeta ? `&university=${rawUniversity.toUpperCase()}` : ''
                  }`
                )
              }
              className="btn-primary px-5 py-3 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>
                Full Timed {uniMeta ? `${uniMeta.name} ` : ''}
                {subjectName} Test
              </span>
              <ArrowRight size={14} />
            </button>
          </div>
        </section>

        {/* Class 11 & Class 12 Chapter Columns */}
        {class11Chapters.length > 0 || class12Chapters.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
            {/* Class 11 */}
            <section className="glass-panel p-6 sm:p-8">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                    Part I · HSSC-I
                  </span>
                  <h2 className="font-heading text-2xl font-bold text-[var(--text)]">
                    Class 11 {subjectName}
                  </h2>
                </div>
                <span className="glass-pill px-3 py-1 text-xs text-[var(--muted)]">
                  {class11Chapters.length} Chapters
                </span>
              </div>

              <div className="space-y-2.5">
                {class11Chapters.map((ch, idx) => {
                  const chSlug = slugify(ch);
                  return (
                    <Link
                      key={chSlug}
                      to={`${chapterLinkPrefix}/${chSlug}`}
                      className="glass-row flex items-center justify-between gap-3 p-3.5 rounded-xl group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-heading text-xs font-bold text-[var(--accent-text)] w-6 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-xs sm:text-sm font-medium text-[var(--text)] group-hover:text-[var(--accent-text)] transition-colors break-words">
                          {ch}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--muted)] group-hover:text-[var(--text)] inline-flex items-center gap-1 shrink-0">
                        <span>{counts[syllabus?.chaptersClass11[idx]?.id ?? ""] ?? 0} MCQs</span>
                        <ArrowRight size={12} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* Class 12 */}
            <section className="glass-panel p-6 sm:p-8">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                    Part II · HSSC-II
                  </span>
                  <h2 className="font-heading text-2xl font-bold text-[var(--text)]">
                    Class 12 {subjectName}
                  </h2>
                </div>
                <span className="glass-pill px-3 py-1 text-xs text-[var(--muted)]">
                  {class12Chapters.length} Chapters
                </span>
              </div>

              <div className="space-y-2.5">
                {class12Chapters.map((ch, idx) => {
                  const chSlug = slugify(ch);
                  return (
                    <Link
                      key={chSlug}
                      to={`${chapterLinkPrefix}/${chSlug}`}
                      className="glass-row flex items-center justify-between gap-3 p-3.5 rounded-xl group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-heading text-xs font-bold text-[var(--accent-text)] w-6 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-xs sm:text-sm font-medium text-[var(--text)] group-hover:text-[var(--accent-text)] transition-colors break-words">
                          {ch}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--muted)] group-hover:text-[var(--text)] inline-flex items-center gap-1 shrink-0">
                        <span>{counts[syllabus?.chaptersClass12[idx]?.id ?? ""] ?? 0} MCQs</span>
                        <ArrowRight size={12} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}

        {/* Core Entrance Test Topic Clusters */}
        {generalTopics.length > 0 && (
          <section className="glass-panel p-6 sm:p-8 mb-10">
            <h2 className="font-heading text-xl font-bold text-[var(--text)] mb-4">
              Core Entrance Exam Topic Clusters ({subjectName})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {generalTopics.map((topic) => (
                <Link
                  key={topic.slug}
                  to={`${chapterLinkPrefix}/${topic.slug}`}
                  className="glass-card-interactive p-4 flex items-center justify-between gap-2"
                >
                  <span className="text-xs sm:text-sm font-semibold text-[var(--text)] truncate">
                    {topic.name}
                  </span>
                  <ArrowRight size={14} className="text-[var(--accent-text)] shrink-0" />
                </Link>
              ))}
            </div>
          </section>
        )}

        <AdSlot slotId="mcq_hub" instanceKey="mcq-subject" wrapperClassName="my-6 sm:my-8" />

        {/* Cross-links to Commons & Material */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Link
            to={`/material/subject/${canonicalSlug}`}
            className="glass-card-interactive p-6 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <FolderOpen size={20} className="text-[var(--accent-text)] shrink-0" />
              <div>
                <h3 className="font-heading text-base font-bold text-[var(--text)]">
                  {subjectName} Notes &amp; Past Papers
                </h3>
                <p className="text-xs text-[var(--muted)]">
                  Browse student-shared PDFs and formula sheets
                </p>
              </div>
            </div>
            <ArrowRight size={16} className="text-[var(--muted)]" />
          </Link>

          <Link
            to={`/commons/subject/${canonicalSlug}`}
            className="glass-card-interactive p-6 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <MessageSquare size={20} className="text-[var(--accent-text)] shrink-0" />
              <div>
                <h3 className="font-heading text-base font-bold text-[var(--text)]">
                  {subjectName} Community Discussions
                </h3>
                <p className="text-xs text-[var(--muted)]">
                  Ask doubts and view solved problems in Commons
                </p>
              </div>
            </div>
            <ArrowRight size={16} className="text-[var(--muted)]" />
          </Link>
        </div>
      </div>
    </div>
  );
};

export default McqSubjectPage;
