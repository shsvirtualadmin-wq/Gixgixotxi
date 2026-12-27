import { routes } from '@/utils/routes';
import { computeGrandLineTestStatus, formatPktDateTime, getServerNowMs } from '@/utils/grandLineSchedule';
import { getAllPublicGrandLineTests, type AmbassadorTestDoc } from '@/services/ambassadorTestService';
import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Trophy } from 'lucide-react';
import { getGlobalGrandLineTopScorers } from '@/services/ambassadorTestService';
import { LineLoader } from '@/components/ui/LineLoader';

interface TopScorer {
  name: string;
  score: number;
}

export const ArenaStrip = React.memo(function ArenaStrip() {
  const [events,setEvents]=useState<AmbassadorTestDoc[]>([]);
  const [clock,setClock]=useState(getServerNowMs);
  const [topScorers, setTopScorers] = useState<TopScorer[]>([]);
  const [loading, setLoading] = useState(true);
  const [isVisible, setIsVisible] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isInView) return;
    let disposed=false;
    getAllPublicGrandLineTests().then(rows=>{
      if (!disposed) { setEvents(rows); setClock(getServerNowMs()); }
    }).catch(()=>{ /* General Arena link remains available */ });
    const timer=window.setInterval(()=>setClock(getServerNowMs()),30000);
    return ()=>{ disposed=true; window.clearInterval(timer); };
  },[isInView]);
  const next=events.find(t=>computeGrandLineTestStatus(t,clock)==='live') ??
    events.filter(t=>computeGrandLineTestStatus(t,clock)==='scheduled')
      .sort((a,b)=>Number(a.startAt)-Number(b.startAt))[0];

  useEffect(() => {
    async function load() {
      try {
        const list = await getGlobalGrandLineTopScorers(4);
        setTopScorers(list);
      } catch {
        setTopScorers([]);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  useEffect(() => {
    if (!sectionRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsInView(entry.isIntersecting);
        if (entry.isIntersecting) {
          setIsVisible(true);
        }
      },
      { threshold: 0.01, rootMargin: '120px 0px' }
    );
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id="grand-line"
      ref={sectionRef}
      className={`relative overflow-hidden isolate py-14 sm:py-20 lg:py-28 cv-auto-section ${
        !isInView ? 'pause-animations-offscreen' : ''
      }`}
      style={{ scrollMarginTop: 'calc(var(--nav-h) + 24px)' }}
    >
      <div className="boardly-container">
        <div className="relative">
          {/* Outer Floating Glass Panel with red accent border and neutral layered shadow */}
          <div
            className={`glass-card-highlight relative overflow-hidden isolate rounded-[26px] sm:rounded-[36px] lg:rounded-[40px] p-7 sm:p-10 lg:p-14 transition-all duration-500 ease-out ${
              isVisible ? 'opacity-100 translate-y-0' : 'opacity-90 translate-y-2'
            }`}
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center relative z-10">
              {/* Left Column: Event info */}
              <div className="flex flex-col items-start text-left gap-4">
                {/* Grand Line chip */}
                <span className="section-chip !border-[var(--accent-red-border)] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold font-heading tracking-wide">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
                    aria-hidden="true"
                  />
                  Boardly Arena
                </span>

                {/* Pixel heading */}
                <h2
                  className="font-heading font-extrabold text-[var(--text)] tracking-tight leading-tight"
                  style={{
                    fontFamily: 'var(--font-heading)',
                    letterSpacing: '0.01em',
                    fontWeight: 800,
                    fontSize: 'clamp(24px, 3.4vw, 34px)',
                  }}
                >
                  {next?.title || 'Compete in Boardly Arena'}
                </h2>

                {/* Paragraph */}
                <p className="text-sm sm:text-[15px] text-[var(--muted)] leading-relaxed max-w-xl">
                  {next ? (computeGrandLineTestStatus(next,clock)==='live' ? 'Live now' : 'Starts '+formatPktDateTime(next.startAt))+' · '+next.questionCount+' questions' : 'Take a timed test with students across Pakistan and see your rank.'}
                </p>

                {/* Browse Grand Line Button */}
                <div className="pt-2 w-full sm:w-auto">
                  <Link
                    to={next ? routes.grandLineTest(next.id,next.title) : '/grand-line'}
                    className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--text-on-accent)] font-semibold text-sm tracking-wide font-heading shadow-[var(--bodi-shadow)] hover:shadow-[var(--bodi-shadow)] hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-200 group w-full sm:w-auto"
                  >
                    <span>{next ? 'View test and registration' : 'Browse Boardly Arena'}</span>
                    <ArrowRight size={16} className="transition-transform group-hover:translate-x-1.5" />
                  </Link>
                  <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold underline">
                    {next && <Link to="/grand-line">All tests</Link>}
                    <Link to="/examiners">Host a class mock</Link>
                    <Link to="/rewards">Invite Wingmates</Link>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Leaderboard Preview */}
              <div className="w-full">
                {/* Inner floating glass panel with very slow subtle idle float */}
                <div className="glass-card animate-float-2 p-5 sm:p-6 rounded-[28px] sm:rounded-[32px] flex flex-col gap-3.5">
                  <div className="flex items-center justify-between text-xs pb-3 border-b border-[var(--border)]">
                    <span
                      className="font-semibold text-[var(--text)] flex items-center gap-2 font-heading tracking-tight"
                      style={{ fontFamily: 'var(--font-heading)' }}
                    >
                      <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
                      Boardly Arena Top Scorers
                    </span>
                    <span
                      className="text-[var(--muted)] text-xs font-heading"
                      style={{ fontFamily: 'var(--font-heading)' }}
                    >
                      Live standings
                    </span>
                  </div>

                  {loading ? (
                    <div className="py-6">
                      <LineLoader variant="section" context="generic" />
                    </div>
                  ) : topScorers.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {topScorers.map((student, idx) => (
                        <div
                          key={idx + student.name}
                          className="glass-row px-3.5 py-3 rounded-[14px] transition-colors flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-3">
                            <span className="font-heading font-bold text-sm text-[var(--text)] w-6 text-left shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div
                              className="font-semibold text-[var(--text)] truncate max-w-[140px] sm:max-w-[180px]"
                              style={{ fontFamily: 'var(--font-heading)' }}
                            >
                              {student.name}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-heading font-bold text-sm text-[var(--text)]">
                              {student.score} pts
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="glass-row py-6 px-4 rounded-[20px] sm:rounded-[24px] text-center space-y-2.5">
                      <div className="icon-tile w-11 h-11 rounded-[16px] mx-auto flex items-center justify-center text-[var(--accent-text)] animate-float-1">
                        <Trophy size={19} />
                      </div>
                      <div className="text-xs font-semibold text-[var(--text)] font-heading">
                        No attempts yet. Be the first.
                      </div>
                      <p className="text-[11px] text-[var(--muted)] max-w-xs mx-auto leading-relaxed">
                        Examiners publish tests on Boardly Arena anytime.
                      </p>
                    </div>
                  )}

                  <div className="pt-1 text-center">
                    <span className="text-[11px] text-[var(--muted)]">
                      Real-time rankings from public Boardly Arena test attempts.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
