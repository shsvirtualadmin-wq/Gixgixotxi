import { Link } from 'react-router-dom';
import { Trophy, Shield, Clock } from 'lucide-react';
import { ArenaStrip } from '../components/landing/ArenaStrip';
import { PageMeta } from '@/components/ui/PageMeta';

export function ArenaPage() {
  return (
    <div data-student-page="arena" className="pt-6 sm:pt-10 pb-20 boardly-container page-enter space-y-12 sm:space-y-16">
      <PageMeta
        title="Boardly Live Arena — Timed National Entrance Test League"
        description="Join synchronized Pakistani entrance exam mock competitions and track your live percentile rank on Boardly Live Arena."
        canonicalPath="/arena"
        noindex={true}
      />
      <div className="section-header">
        <div className="section-chip section-chip-red">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--red)] animate-pulse" />
          <span>National Competitive League</span>
        </div>
        <h1
          className="font-dot text-2xl sm:text-4xl font-extrabold text-[var(--text)] tracking-tight"
          style={{ fontFamily: 'var(--font-heading)', letterSpacing: '0.01em' }}
        >
          Boardly Arena: Mock Exams &amp; Live Battles
        </h1>
        <p>
          Real-time entrance exam simulations and public Boardly Arena test papers created by Boardly Examiners. Experience true test pressure, clock discipline, and national rankings before the real day.
        </p>
      </div>

      <ArenaStrip />

      {/* Rules & Mechanics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-5">
        <div className="p-4 sm:p-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] min-w-0 [overflow-wrap:anywhere] space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center">
            <Clock size={22} />
          </div>
          <h3
            className="text-lg font-bold text-[var(--text)] font-heading"
            style={{ letterSpacing: '-0.02em' }}
          >
            Synchronized Start
          </h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            All candidates across Pakistan start precisely at 8:00 PM PKT. The server locks when the countdown ends.
          </p>
        </div>

        <div className="p-4 sm:p-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] min-w-0 [overflow-wrap:anywhere] space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center">
            <Shield size={22} />
          </div>
          <h3
            className="text-lg font-bold text-[var(--text)] font-heading"
            style={{ letterSpacing: '-0.02em' }}
          >
            Anti-Cheat Enforcement
          </h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Window defocus monitoring, strict answer locking, and randomized question order keep the leaderboard honest.
          </p>
        </div>

        <div className="p-4 sm:p-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] min-w-0 [overflow-wrap:anywhere] space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center">
            <Trophy size={22} />
          </div>
          <h3
            className="text-lg font-bold text-[var(--text)] font-heading"
            style={{ letterSpacing: '-0.02em' }}
          >
            Instant Percentile
          </h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Get an instant percentile rank showing where you stand among peers preparing for entrance exams.
          </p>
        </div>
      </div>

      <div className="text-center pt-8">
        <Link to="/signup" className="btn-primary" style={{ height: '52px' }}>
          Join the Next Live Arena
        </Link>
      </div>
    </div>
  );
}

export default ArenaPage;
