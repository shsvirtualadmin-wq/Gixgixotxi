import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, CheckCircle2, ArrowRight, BookOpen, Users, Trophy } from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';

const STEPS = [
  {
    num: '01',
    title: 'Select Your Board, Class & Target Exam',
    desc: 'Choose Class 11 (HSSC-I), Class 12 (HSSC-II), or your target university entrance exam (MDCAT, ECAT, NUST NET, FAST, GIKI). Boardly tailors your syllabus chapters and marking rules automatically.',
    link: '/mcqs',
    linkLabel: 'Browse Subject Chapters →',
  },
  {
    num: '02',
    title: 'Practice Topic MCQs with Step-by-Step KaTeX Derivations',
    desc: 'Try sample questions right away or sign in to unlock full timed mock sessions. Every question includes clear mathematical and conceptual explanations rendered with precision KaTeX.',
    link: '/mcqs/physics',
    linkLabel: 'Try Sample Physics MCQs →',
  },
  {
    num: '03',
    title: 'Learn Together in Boardly Commons',
    desc: 'Read peer-shared notes, solved past papers, and formula sheets in Boardly Commons, keep your PKT midnight streak alive, and compete on Boardly Arena public tests.',
    link: '/commons',
    linkLabel: 'Explore Boardly Commons →',
  },
];

export const HowItWorksPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title="How Boardly Works — Adaptive MCQ Practice, Commons & Boardly Arena"
        description="See how Boardly helps Pakistani FSc, ICS, MDCAT, and ECAT students master every chapter through interactive MCQs, KaTeX derivations, Boardly Commons notes, and Boardly Arena mock exams."
        canonicalPath="/how-it-works"
      />

      <div className="max-w-5xl mx-auto">
        <Breadcrumbs items={[{ label: 'How Boardly Works' }]} />

        <section className="glass-panel p-8 sm:p-12 mb-10">
          <div className="section-chip-red mb-4">
            <Compass size={13} />
            <span>Step-by-Step Workflow</span>
          </div>
          <h1 className="font-heading text-3xl sm:text-5xl font-bold text-[var(--text)] mb-4">
            How Boardly Works
          </h1>
          <p className="text-base sm:text-lg text-[var(--text-secondary)] max-w-3xl leading-relaxed">
            From topic-wise Class 11 &amp; 12 board mastery to full-length university entrance exam simulations, Boardly connects practice, community notes, and live competition in one place.
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          {STEPS.map((step, i) => (
            <div key={step.num} className="glass-card p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span className="font-heading text-3xl font-bold text-[var(--accent-text)]">{step.num}</span>
                  <span className="glass-pill px-3 py-1 text-[11px] text-[var(--muted)]">
                    Step {i + 1} of 3
                  </span>
                </div>
                <h2 className="font-heading text-xl font-bold text-[var(--text)] mb-3">{step.title}</h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-6">{step.desc}</p>
              </div>
              <Link
                to={step.link}
                className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
              >
                <span>{step.linkLabel}</span>
              </Link>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-12">
          <Link to="/material" className="glass-card-interactive p-6 block">
            <BookOpen size={20} className="text-[var(--accent-text)] mb-3" />
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-1.5">Study Material Library</h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Browse PDFs, formula sheets, and solved past papers organized by subject and class.
            </p>
          </Link>

          <Link to="/formulas" className="glass-card-interactive p-6 block">
            <Users size={20} className="text-[var(--accent-text)] mb-3" />
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-1.5">Formula Vault</h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Browse chapter-wise Physics, Chemistry, and Maths formulas rendered cleanly in KaTeX.
            </p>
          </Link>

          <Link to="/grand-line" className="glass-card-interactive p-6 block">
            <Trophy size={20} className="text-[var(--accent-text)] mb-3" />
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-1.5">Boardly Arena Public Tests</h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Compete in public mock exams created by Nakama Captains and view real-time standings.
            </p>
          </Link>
        </section>

        <section className="glass-panel p-8 text-center">
          <CheckCircle2 size={24} className="text-[var(--accent-text)] mx-auto mb-3" />
          <h2 className="font-heading text-2xl font-bold text-[var(--text)] mb-2">
            Ready to Start Practicing?
          </h2>
          <p className="text-sm text-[var(--muted)] max-w-xl mx-auto mb-6">
            Explore public chapters and sample MCQs without signing in, or create a free account to save your progress and analytics.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/mcqs" className="btn-primary px-6 py-2.5 text-xs font-semibold inline-flex items-center gap-2">
              <span>Explore All Subjects</span>
              <ArrowRight size={14} />
            </Link>
            <Link to="/signup" className="btn-secondary px-6 py-2.5 text-xs font-semibold">
              Create Free Account
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
};

export default HowItWorksPage;
