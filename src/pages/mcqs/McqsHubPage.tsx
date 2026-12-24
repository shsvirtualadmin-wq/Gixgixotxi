import publicPracticeCounts from './publicPracticeCounts.json';
import { PublicMcqBankCount } from '@/components/ui/PublicMcqBankCount';
import { publicChapterSlug as slugify } from './publicChapters';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Atom,
  FlaskConical,
  Dna,
  Calculator,
  Cpu,
  Languages,
  ArrowRight,
  GraduationCap,
} from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { SYLLABUS_MAP, TOPIC_LISTS } from '@/constants/syllabusMap';
import { AdSlot } from '@/components/AdSlot';

interface SubjectCardDef {
  slug: string;
  name: string;
  icon: React.ReactNode;
  description: string;
  boards: string;
  chapterCount: number;
  sampleChapters: { title: string; slug: string }[];
}

interface UniversityTrackDef {
  slug: string;
  name: string;
  fullName: string;
  subjects: { name: string; slug: string }[];
  badge: string;
}

const UNIVERSITY_TRACKS: UniversityTrackDef[] = [
  {
    slug: 'mdcat',
    name: 'PMDC MDCAT',
    fullName: 'National Medical & Dental College Admission Test',
    badge: '180 MCQs · Medical (2026)',
    subjects: [
      { name: 'Biology', slug: 'biology' },
      { name: 'Chemistry', slug: 'chemistry' },
      { name: 'Physics', slug: 'physics' },
      { name: 'English', slug: 'english' },
    ],
  },
  {
    slug: 'nust',
    name: 'NUST NET',
    fullName: 'NUST Entrance Test (Engineering & Computing)',
    badge: '200 MCQs · Engineering/CS',
    subjects: [
      { name: 'Mathematics', slug: 'mathematics' },
      { name: 'Physics', slug: 'physics' },
      { name: 'English', slug: 'english' },
    ],
  },
  {
    slug: 'ecat',
    name: 'UET ECAT',
    fullName: 'Combined Engineering Entrance Test',
    badge: '100 MCQs · Engineering',
    subjects: [
      { name: 'Mathematics', slug: 'mathematics' },
      { name: 'Physics', slug: 'physics' },
      { name: 'Chemistry', slug: 'chemistry' },
      { name: 'Computer Science', slug: 'computer-science' },
      { name: 'English', slug: 'english' },
    ],
  },
  {
    slug: 'fast',
    name: 'FAST-NUCES',
    fullName: 'FAST National University CS & Engineering Test',
    badge: '120 MCQs · CS & AI',
    subjects: [
      { name: 'Mathematics', slug: 'mathematics' },
      { name: 'Physics', slug: 'physics' },
      { name: 'Computer Science', slug: 'computer-science' },
      { name: 'English', slug: 'english' },
    ],
  },
  {
    slug: 'giki',
    name: 'GIKI',
    fullName: 'GIKI Undergraduate Admission Test',
    badge: '80 MCQs · Engineering',
    subjects: [
      { name: 'Mathematics', slug: 'mathematics' },
      { name: 'Physics', slug: 'physics' },
      { name: 'English', slug: 'english' },
    ],
  },
  {
    slug: 'nums',
    name: 'NUMS MDCAT',
    fullName: 'National University of Medical Sciences Test',
    badge: '150 MCQs · Medical',
    subjects: [
      { name: 'Biology', slug: 'biology' },
      { name: 'Chemistry', slug: 'chemistry' },
      { name: 'Physics', slug: 'physics' },
      { name: 'English', slug: 'english' },
    ],
  },
];

const SUBJECT_DEFS: SubjectCardDef[] = [
  {
    slug: 'physics',
    name: 'Physics',
    icon: <Atom size={20} className="text-[var(--accent-text)]" />,
    description:
      'Mechanics, Waves, Thermodynamics, Electromagnetism, Modern Physics & Nuclear Physics for Class 11–12, ECAT, NET & MDCAT.',
    boards: 'FBISE · Punjab · Sindh · KPK · MDCAT · NET · ECAT',
    chapterCount:
      (SYLLABUS_MAP.physics?.chaptersClass11.length || 0) +
      (SYLLABUS_MAP.physics?.chaptersClass12.length || 0),
    sampleChapters: (SYLLABUS_MAP.physics?.chaptersClass11 || [])
      .slice(0, 4)
      .map((c) => ({ title: c.name, slug: slugify(c.name) })),
  },
  {
    slug: 'chemistry',
    name: 'Chemistry',
    icon: <FlaskConical size={20} className="text-[var(--accent-text)]" />,
    description:
      'Stoichiometry, Atomic Structure, Chemical Bonding, Thermochemistry, Electrochemistry, Organic & Inorganic Chemistry MCQs.',
    boards: 'FBISE · Punjab · Sindh · KPK · MDCAT · ECAT',
    chapterCount:
      (SYLLABUS_MAP.chemistry?.chaptersClass11.length || 0) +
      (SYLLABUS_MAP.chemistry?.chaptersClass12.length || 0),
    sampleChapters: (SYLLABUS_MAP.chemistry?.chaptersClass11 || [])
      .slice(0, 4)
      .map((c) => ({ title: c.name, slug: slugify(c.name) })),
  },
  {
    slug: 'biology',
    name: 'Biology',
    icon: <Dna size={20} className="text-[var(--accent-text)]" />,
    description:
      'Cell Biology, Biological Molecules, Enzymes, Bioenergetics, Human Physiology, Genetics, Evolution & Biotechnology for PMDC MDCAT.',
    boards: 'PMDC MDCAT · NUMS · AKU · FBISE · Punjab · Sindh · KPK',
    chapterCount:
      (SYLLABUS_MAP.biology?.chaptersClass11.length || 0) +
      (SYLLABUS_MAP.biology?.chaptersClass12.length || 0),
    sampleChapters: (SYLLABUS_MAP.biology?.chaptersClass11 || [])
      .slice(0, 4)
      .map((c) => ({ title: c.name, slug: slugify(c.name) })),
  },
  {
    slug: 'mathematics',
    name: 'Mathematics',
    icon: <Calculator size={20} className="text-[var(--accent-text)]" />,
    description:
      'Algebra, Trigonometry, Vectors, Matrices, Conic Sections, Differential & Integral Calculus for NUST NET, FAST, GIKI & ECAT.',
    boards: 'NUST NET · FAST · GIKI · UET ECAT · FBISE · Punjab',
    chapterCount:
      (SYLLABUS_MAP.mathematics?.chaptersClass11.length || 0) +
      (SYLLABUS_MAP.mathematics?.chaptersClass12.length || 0),
    sampleChapters: (SYLLABUS_MAP.mathematics?.chaptersClass11 || [])
      .slice(0, 4)
      .map((c) => ({ title: c.name, slug: slugify(c.name) })),
  },
  {
    slug: 'computer-science',
    name: 'Computer Science',
    icon: <Cpu size={20} className="text-[var(--accent-text)]" />,
    description:
      'Programming Fundamentals, C/C++, Data Structures, Databases, Operating Systems & Computer Networks for ICS and Computing Entry Tests.',
    boards: 'ICS Part I & II · NUST NET CS · FAST · ITU',
    chapterCount:
      (SYLLABUS_MAP['computer-science']?.chaptersClass11.length || 0) +
      (SYLLABUS_MAP['computer-science']?.chaptersClass12.length || 0),
    sampleChapters: (SYLLABUS_MAP['computer-science']?.chaptersClass11 || [])
      .slice(0, 4)
      .map((c) => ({ title: c.name, slug: slugify(c.name) })),
  },
  {
    slug: 'english',
    name: 'English',
    icon: <Languages size={20} className="text-[var(--accent-text)]" />,
    description:
      'Vocabulary, Synonyms & Antonyms, Sentence Completion, Error Spotting, Grammar Rules & Reading Comprehension for all admission tests.',
    boards: 'MDCAT · NUST NET · FAST · GIKI · NTS NAT · HSSC',
    chapterCount: TOPIC_LISTS.english?.length || 5,
    sampleChapters: (TOPIC_LISTS.english || []).map((t) => ({
      title: t,
      slug: slugify(t),
    })),
  },
];

export const McqsHubPage: React.FC = () => {
  const location = useLocation();
  const normalizedPathname = location.pathname.replace(/\/+$/, '') || '/';
  const isSubjectsRoute = normalizedPathname.startsWith('/subjects');
  const isAliasRoute = normalizedPathname !== '/mcqs';
  const baseSubjectPrefix = '/mcqs';
  const [query, setQuery] = React.useState('');
  const [category, setCategory] = React.useState('All');
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = (value: string) => terms.every(term => value.toLowerCase().includes(term));
  const tracks = category === 'Subjects' ? [] : UNIVERSITY_TRACKS.filter(u =>
    matches([u.name, u.fullName, ...u.subjects.map(s => s.name)].join(' ')));
  const subjects = category === 'Entrance exams' ? [] : SUBJECT_DEFS.filter(s =>
    matches([s.name, ...s.sampleChapters.map(c => c.title)].join(' ')));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Class 11, Class 12 & University Entrance Exam MCQs by Subject — Boardly',
    description:
      'Free topic-wise and chapter-wise MCQs with step-by-step explanations for Physics, Chemistry, Biology, Mathematics, Computer Science, and English in Pakistan.',
    url: 'https://boardly.cfd/mcqs',
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title="Subject-Wise MCQs — Physics, Chemistry, Biology, Math & English"
        description="Practice chapter-wise Class 11 & 12 board exam and MDCAT, NUST NET, UET ECAT, FAST & GIKI entrance test MCQs with instant step-by-step explanations."
        canonicalPath="/mcqs"
        noindex={isAliasRoute}
        jsonLd={jsonLd}
      />

      <div className="max-w-5xl mx-auto">
        <Breadcrumbs items={[{ label: isSubjectsRoute ? 'Subjects' : 'Subject MCQs' }]} />

        {/* Header */}
        <section className="glass-panel p-4 sm:p-7 mb-6">
          <div className="section-chip-red mb-4">
            <BookOpen size={13} />
              <span>Free chapter practice</span>
          </div>
          <h1 className="font-heading text-3xl sm:text-5xl font-bold tracking-tight text-[var(--text)] mb-4">
            {isSubjectsRoute
              ? 'Explore All Subjects & Chapters'
                : 'Practice MCQs'}
          </h1>
          <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-3xl leading-relaxed">
            Choose a subject or entrance exam and solve free interactive MCQs with instant answers and explanations. No account required.
          </p>
          <Link to="/mcqs/additional-banks" className="mt-3 inline-block text-sm font-semibold underline">Browse additional university MCQ banks</Link>
          <div className="mt-4 flex flex-wrap gap-3">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <strong className="text-lg font-bold tabular-nums">{Object.values(publicPracticeCounts).reduce((sum, count) => sum + count, 0).toLocaleString('en-US')}</strong>
              <span className="text-sm font-semibold"> free practice MCQs</span>
              <p className="text-xs text-[var(--muted)]">{Object.keys(publicPracticeCounts).length} chapters · No sign-in required</p>
            </div>
            <PublicMcqBankCount />
          </div>
          <input type="search" aria-label="Search subjects and exams" placeholder="Search Physics, NET, MDCAT…"
            value={query} onChange={event => setQuery(event.target.value)}
            className="mt-4 w-full min-h-12 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-base" />
          <div className="mt-3 flex flex-wrap gap-2">
            {['All', 'Subjects', 'Entrance exams'].map(label => (
              <button key={label} type="button" aria-pressed={category === label}
                onClick={() => setCategory(label)}
                className="min-h-11 rounded-full border border-[var(--border)] px-3 text-sm font-semibold aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--text-on-accent)]">
                {label}
              </button>
            ))}
          </div>
          <div role="status" className="mt-3 text-sm">
            {tracks.length + subjects.length === 0 ? (
              <button type="button" className="underline min-h-11" onClick={() => { setQuery(''); setCategory('All'); }}>
                No matches. Show all subjects and exams
              </button>
            ) : `${subjects.length} subjects · ${tracks.length} exams`}
          </div>
        </section>

        {/* University Entrance Exam Tracks */}
        {tracks.length > 0 && (<section className="mb-10">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <GraduationCap size={20} className="text-[var(--accent-text)]" />
              <h2 className="font-heading text-xl sm:text-2xl font-bold text-[var(--text)]">
                University Entrance Test Tracks
              </h2>
            </div>
            <span className="text-xs text-[var(--muted)]">Direct university syllabus links</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {tracks.map((uni) => (
              <div
                key={uni.slug}
                className="glass-panel p-5 flex flex-col justify-between gap-4 border border-[var(--border)] hover:border-[var(--border-strong)] transition-all"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <Link
                      to={`/mcqs/${uni.slug}`}
                      className="font-heading text-lg font-bold text-[var(--text)] hover:text-[var(--accent-text)] transition-colors"
                    >
                      {uni.name}
                    </Link>
                    <span className="glass-pill px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                      {uni.badge}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--muted)] mb-3">{uni.fullName}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {uni.subjects.map((s) => (
                      <Link
                        key={s.slug}
                        to={`/mcqs/${uni.slug}/${s.slug}`}
                        className="px-2.5 py-1 rounded-lg bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text)] transition-colors"
                      >
                        {s.name}
                      </Link>
                    ))}
                  </div>
                </div>
                <Link
                  to={`/mcqs/${uni.slug}`}
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                >
                  <span>Open {uni.name} Question Bank</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            ))}
          </div>
        </section>)}

        {/* Subject Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {subjects.map((subj, idx) => (
            <React.Fragment key={subj.slug}>
              <article
                className="glass-panel p-6 sm:p-8 flex flex-col justify-between gap-6 transition-all hover:border-[var(--border-strong)]"
              >
              <div>
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] flex items-center justify-center">
                      {subj.icon}
                    </div>
                    <div>
                      <h2 className="font-heading text-2xl font-bold text-[var(--text)]">
                        <Link
                          to={`${baseSubjectPrefix}/${subj.slug}`}
                          className="hover:text-[var(--accent-text)] transition-colors"
                        >
                          {subj.name} MCQs
                        </Link>
                      </h2>
                      <p className="text-[11px] font-sans text-[var(--muted)]">{subj.boards}</p>
                    </div>
                  </div>
                  <span className="glass-pill px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                    {subj.chapterCount} Chapters
                  </span>
                </div>

                <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed mb-5">
                  {subj.description}
                </p>

                {/* Sample Chapter Quick Links */}
              {subj.sampleChapters.length > 0 && (<div className="space-y-2 mb-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Popular Chapters
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {subj.sampleChapters.map((ch) => (
                      <Link
                        key={ch.slug}
                        to={`/mcqs/${subj.slug}/${ch.slug}`}
                        className="px-3 py-1.5 rounded-lg bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-xs text-[var(--text-secondary)] hover:text-[var(--text)] transition-colors"
                      >
                        {ch.title}
                      </Link>
                    ))}
                  </div>
                </div>)}
              </div>

              <div className="pt-4 border-t border-[var(--border)] flex flex-wrap gap-3 items-center justify-between">
                <Link
                  to={`/material/subject/${subj.slug}`}
                  className="text-xs text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                >
                  View {subj.name} Notes &amp; PDFs →
                </Link>
                <Link
                  to={`${baseSubjectPrefix}/${subj.slug}`}
                  className="btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Browse All Chapters</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
              </article>
              {idx === 1 && (
                <AdSlot slotId="mcq_hub" wrapperClassName="md:col-span-2 my-6 sm:my-8" />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};

export default McqsHubPage;
