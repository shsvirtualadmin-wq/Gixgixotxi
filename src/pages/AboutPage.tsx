import React from 'react';
import { Link } from 'react-router-dom';
import { Shield, Sparkles, BookOpen, Users, Award, ArrowRight } from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';

export const AboutPage: React.FC = () => {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    name: 'Boardly',
    url: 'https://boardly.cfd',
    logo: 'https://boardly.cfd/bodi-512.png',
    founder: {
      '@type': 'Person',
      name: 'Muhammad Hashir',
      jobTitle: 'Founder',
    },
    parentOrganization: {
      '@type': 'EducationalOrganization',
      name: 'SHS Virtual Academy',
    },
    description:
      'Boardly is an adaptive entrance exam and board test preparation platform built for Class 11, Class 12, MDCAT, ECAT, NUST NET, FAST, and GIKI aspirants across Pakistan.',
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title="About Boardly — Mission, Muhammad Hashir & SHS Virtual Academy"
        description="Learn why Boardly was built by Founder Muhammad Hashir and SHS Virtual Academy to make high-rigor board and university entrance exam preparation accessible to every student in Pakistan."
        canonicalPath="/about"
        jsonLd={jsonLd}
      />

      <div className="max-w-5xl mx-auto">
        <Breadcrumbs items={[{ label: 'About Boardly' }]} />

        {/* Hero Panel */}
        <section className="glass-panel p-8 sm:p-12 mb-10 relative overflow-hidden">
          <div className="section-chip-red mb-4">
            <Sparkles size={13} />
            <span>Our Mission & Story</span>
          </div>

          <h1 className="font-heading text-3xl sm:text-5xl font-bold tracking-tight text-[var(--text)] mb-4">
            Built for Student Excellence Across Pakistan.
          </h1>

          <p className="text-base sm:text-lg text-[var(--text-secondary)] max-w-3xl leading-relaxed mb-8">
            Boardly was founded with a single conviction: high-rigor preparation for Class 11 &amp; 12 board exams (FBISE, Punjab, Sindh, KPK, Balochistan) and competitive university entrance tests (MDCAT, ECAT, NUST NET, FAST, GIKI) should never depend on expensive coaching academies.
          </p>

          <div className="flex flex-wrap gap-3">
            <Link to="/mcqs" className="btn-primary px-6 py-3 text-sm font-semibold inline-flex items-center gap-2">
              <span>Explore Subject MCQs</span>
              <ArrowRight size={16} />
            </Link>
            <Link to="/commons" className="btn-secondary px-6 py-3 text-sm font-semibold">
              Browse Boardly Commons
            </Link>
          </div>
        </section>

        {/* Founder & Organization Grid */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
          <div className="glass-card p-7">
            <div className="section-chip mb-3">Founder</div>
            <h2 className="font-heading text-2xl font-bold text-[var(--text)] mb-2">Muhammad Hashir</h2>
            <p className="text-xs text-[var(--accent-text)] font-semibold uppercase tracking-wider mb-4">
              Founder &amp; Lead Architect, Boardly
            </p>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Muhammad Hashir designed Boardly to replace scattered WhatsApp PDFs and outdated keybooks with a precision study cockpit featuring step-by-step KaTeX derivations, authentic negative-marking test simulations, and peer-driven learning in Boardly Commons.
            </p>
          </div>

          <div className="glass-card p-7">
            <div className="section-chip mb-3">Academic Institution</div>
            <h2 className="font-heading text-2xl font-bold text-[var(--text)] mb-2">SHS Virtual Academy</h2>
            <p className="text-xs text-[var(--accent-text)] font-semibold uppercase tracking-wider mb-4">
              Curriculum &amp; Quality Stewardship
            </p>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Backed by SHS Virtual Academy, Boardly’s syllabus taxonomy, chapter weightages, and community moderation standards ensure every question, formula sheet, and public Boardly Arena test aligns with official Pakistani board and university standards.
            </p>
          </div>
        </section>

        {/* Core Pillars */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-10">
          <div className="glass-card p-6">
            <BookOpen size={20} className="text-[var(--accent-text)] mb-3" />
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-2">Authentic Exam Patterns</h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Timed practice sessions with university-accurate marking schemes, chapter-by-chapter syllabus tracking, and clear mathematical derivations rendered cleanly across mobile and desktop screens.
            </p>
          </div>

          <div className="glass-card p-6">
            <Users size={20} className="text-[var(--accent-text)] mb-3" />
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-2">Open Student Commons</h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Open peer sharing of handwritten notes, solved past papers, formula sheets, and academic doubt resolution—freely readable by every student without paywalls or login walls for browsing.
            </p>
          </div>

          <div className="glass-card p-6">
            <Award size={20} className="text-[var(--accent-text)] mb-3" />
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-2">Boardly Examiners &amp; Boardly Arena</h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Verified student educators and subject specialists publish public mock exams on Boardly Arena with live standings to keep peers sharp, disciplined, and accountable before test day.
            </p>
          </div>
        </section>

        {/* How Boardly Works & Academic Standards */}
        <section className="glass-panel p-7 sm:p-9 mb-10 space-y-5">
          <h2 className="font-heading text-2xl font-bold text-[var(--text)]">
            How Boardly Supports Pakistani Exam Candidates
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Preparing for HSSC Part I and Part II board examinations across FBISE, Punjab (BISE Lahore, Rawalpindi, Multan, Faisalabad, Gujranwala), Sindh, KPK, and Balochistan boards—while simultaneously targeting PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, and GIKI—often forces students to juggle fragmented PDFs, unverified answer keys, and rigid coaching schedules. Boardly brings syllabus-aligned chapter banks, formula vaults, study notes, and peer Q&amp;A into one distraction-free study workspace built specifically for Pakistan’s academic calendar and PKT (Asia/Karachi) midnight study resets.
          </p>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Every public subject directory and chapter index is organized directly around official Class 11 and Class 12 curricula in Physics, Chemistry, Biology, Mathematics, Computer Science, and English. Community contributions in Boardly Commons and the Study Material Library are moderated against our Community Guidelines so students can verify definitions, download concise revision sheets, and report errors directly to our review desk.
          </p>
          <div className="pt-3 border-t border-[var(--border)]">
            <h3 className="font-heading text-lg font-bold text-[var(--text)] mb-2">
              Editorial Independence &amp; Transparency
            </h3>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
              Boardly Technologies operates as an independent educational technology platform under SHS Virtual Academy. We are not officially affiliated with, endorsed by, or operated by PMDC, NUMS, NUST, UET, FAST-NUCES, GIKI, FBISE, or any provincial Board of Intermediate and Secondary Education. All exam names and syllabus references are used strictly to help students identify relevant study topics. For academic corrections, copyright notices, or institutional inquiries, contact our team at{' '}
              <a
                href="mailto:support@boardly.cfd"
                className="text-[var(--accent-text)] font-semibold hover:underline"
              >
                support@boardly.cfd
              </a>
              .
            </p>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="glass-panel p-8 text-center">
          <Shield size={24} className="text-[var(--accent-text)] mx-auto mb-3" />
          <h2 className="font-heading text-2xl font-bold text-[var(--text)] mb-2">
            Have Questions or Want to Partner with Us?
          </h2>
          <p className="text-sm text-[var(--muted)] max-w-xl mx-auto mb-6">
            Reach out directly at{' '}
            <a href="mailto:support@boardly.cfd" className="text-[var(--accent-text)] font-semibold hover:underline">
              support@boardly.cfd
            </a>
            , explore our frequently asked questions, or review our community standards and transparent local pricing.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/contact" className="btn-primary px-5 py-2.5 text-xs font-semibold">
              Contact Boardly
            </Link>
            <Link to="/faq" className="btn-secondary px-5 py-2.5 text-xs font-semibold">
              Read FAQ
            </Link>
            <Link to="/pricing" className="btn-secondary px-5 py-2.5 text-xs font-semibold">
              View Pricing
            </Link>
            <Link to="/guidelines" className="btn-secondary px-5 py-2.5 text-xs font-semibold">
              Community Guidelines
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
};

export default AboutPage;
