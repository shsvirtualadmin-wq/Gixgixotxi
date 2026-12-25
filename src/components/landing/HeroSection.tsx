import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { PublicMcqBankCount } from '@/components/ui/PublicMcqBankCount';
const warmup = [
  { topic: 'Physics', prompt: 'A car doubles its speed. Its mass stays the same. What happens to its kinetic energy?',
    options: ['It doubles', 'It quadruples', 'It stays the same'], answer: 1,
    why: 'Kinetic energy is ½mv². Replacing v with 2v multiplies the energy by 2², or 4.' },
  { topic: 'Chemistry', prompt: 'How many molecules are in 0.5 mol of water?',
    options: ['3.01 × 10²³', '6.02 × 10²³', '1.20 × 10²⁴'], answer: 0,
    why: 'One mole contains about 6.02 × 10²³ molecules. Half a mole contains half that number.' },
  { topic: 'English', prompt: 'Which verb completes the sentence? “Each of the students ___ a calculator.”',
    options: ['have', 'are carrying', 'has'], answer: 2,
    why: 'The subject is “each”, which is singular. The plural noun “students” belongs to the phrase “of the students”.' },
];

function Warmup() {
  React.useEffect(() => {
    if (window.location.hash === '#warmup') {
      const frame = requestAnimationFrame(() => document.getElementById('warmup')?.scrollIntoView());
      return () => cancelAnimationFrame(frame);
    }
  }, []);
  const [answers, setAnswers] = React.useState<number[]>([]);
  const [step, setStep] = React.useState(0);
  const title = React.useRef<HTMLHeadingElement>(null);
  const q = warmup[step];
  const chosen = answers[step];
  const score = answers.filter((v, i) => v === warmup[i].answer).length;
  function advance() {
    if (q) setStep(step + 1);
    else { setStep(0); setAnswers([]); }
    requestAnimationFrame(() => title.current?.focus());
  }
  return (
    <section id="warmup" aria-labelledby="warmup-title" className="w-full max-w-md scroll-mt-28 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-7 text-start text-[var(--text)]">
      <div className="flex items-center justify-between text-sm font-semibold">
        <span>Free warm-up</span><span>{q ? q.topic : 'Results'}</span>
      </div>
      <div className="flex gap-2 my-4" aria-hidden="true">
        {warmup.map((item, i) => <span key={item.topic} className={'h-1 flex-1 rounded-full motion-safe:transition-colors ' + (i <= step ? 'bg-[#6C4DFF]' : 'bg-[var(--border)]')} />)}
      </div>
      <h2 id="warmup-title" ref={title} tabIndex={-1} className="text-xl font-bold leading-snug mb-4 scroll-mt-28">
        {q ? <><span className="sr-only">Question {step + 1} of 3. </span>{q.prompt}</> : 'You scored ' + score + ' out of 3'}
      </h2>
      {q ? <div key={step} className="bl-options grid gap-2">
        {q.options.map((option, i) => (
          <button type="button" key={option} disabled={chosen !== undefined}
            onClick={() => setAnswers([...answers, i])}
            className={'min-h-12 rounded-xl border px-3 sm:px-4 py-3 text-start [overflow-wrap:anywhere] motion-safe:transition-colors ' +
              (chosen === undefined ? 'border-[var(--border)] hover:border-accent' :
                i === q.answer ? 'border-emerald-500 bg-emerald-500/10' : i === chosen ? 'border-red-500 bg-red-500/10' : 'border-[var(--border)]')}>
            {String.fromCharCode(65 + i)}. {option}
          </button>
        ))}
        <div role="status" className="text-sm leading-relaxed">
          {chosen !== undefined && <p className="mt-2"><strong>{chosen === q.answer ? 'Correct!' : 'Answer: ' + q.options[q.answer] + '.'}</strong> {q.why}</p>}
        </div>
        {chosen !== undefined && <button type="button" className="min-h-12 rounded-xl bg-[#6C4DFF] text-white py-3 font-semibold" onClick={advance}>{step === 2 ? 'See my score' : 'Next question'} →</button>}
      </div> : <div className="grid gap-4">
        <p>{score === 3 ? 'All three correct. Ready for a full chapter?' : 'Review ' + warmup.filter((item,i) => answers[i] !== item.answer).map(item => item.topic).join(' and ') + ' next.'}</p>
        <Link to="/mcqs" className="min-h-12 rounded-xl bg-[#6C4DFF] text-white text-center py-3 font-semibold">Choose a practice topic →</Link>
        <a target="_blank" rel="noopener noreferrer" className="text-center underline" href={'https://wa.me/?text=' + encodeURIComponent('I scored ' + score + '/3 on Boardly. Try the same three questions! https://boardly.cfd/?utm_source=whatsapp&utm_medium=share&utm_campaign=warmup#warmup')}>Challenge a friend on WhatsApp</a>
        <button type="button" onClick={advance}>Try again</button>
      </div>}
    </section>
  );
}

export const HeroSection = React.memo(function HeroSection() {
  return (
    <section data-motion-hero
      className="relative overflow-hidden isolate"
      style={{
        paddingTop: 'calc(88px + env(safe-area-inset-top, 0px) + var(--boardly-top-strip-h, 0px))',
        paddingBottom: '64px',
      }}
    >
      <style>{`
        @keyframes boardlyLift { from { opacity:.35; translate:0 12px } to { opacity:1; translate:0 0 } }
        @keyframes boardlyLine { 0%,38% { transform:translateY(0) } 50%,100% { transform:translateY(-50%) } }
        .bl-goal { display:block; font-size:min(.88em,6.6vw); height:1.24em; overflow:hidden; line-height:1.24; margin-top:.14em }
        .bl-goal-track { display:block; transform:translateY(-50%) }
        .bl-goal-track > span { display:block; white-space:nowrap; height:1.24em; line-height:1.24em }
        @media (prefers-reduced-motion:no-preference) {
          .bl-intro > h1,.bl-intro > [data-boardly-motion-lead],.bl-intro > [data-actions],.bl-sample {
            animation:boardlyLift 420ms cubic-bezier(.2,.8,.2,1) backwards
          }
          .bl-intro > [data-boardly-motion-lead] { animation-delay:65ms }
          .bl-intro > [data-actions] { animation-delay:120ms }
          .bl-sample { animation-delay:175ms }
          .bl-options { animation:boardlyLift 220ms ease-out }
          .bl-goal-track { animation:boardlyLine 3.8s cubic-bezier(.22,1,.36,1) both }
          .bl-intro [data-actions] a { transition-duration:150ms }
          .bl-intro [data-actions] a:active { scale:.98 }
        }
      `}</style>
      <div className="boardly-container relative z-10">
        {/* 2-column hero grid (1.12fr .88fr, gap 48px, align-items: center), 1 column on mobile */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-6 sm:gap-10 lg:gap-14 items-center">
          {/* Left Column: Hero Content */}
          <div className="bl-intro min-w-0 flex flex-col items-center lg:items-start text-center lg:text-left">
            {/* Top chips: small, refined glass pills */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 mb-5">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-heading font-medium section-chip">
                <Sparkles size={13} className="text-accent-text" />
                Board exams
              </span>
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-heading font-medium section-chip">
                Entry tests
              </span>
            </div>

            <p className="mb-3 text-sm sm:text-base font-semibold tracking-tight text-[var(--accent)]">The Heart of Student Life</p>
            <h1
              className="font-heading font-extrabold tracking-tight text-[var(--text)] mb-4 max-w-[620px]"
              style={{
                fontFamily: 'var(--font-heading)',
                letterSpacing: '0.01em',
                fontWeight: 800,
                lineHeight: 1.16,
                fontSize: 'clamp(28px, 4vw, 46px)',
              }}
            >
              Practice MCQs for
              <span className="sr-only"> board and entry tests</span>
              <span aria-hidden="true" className="bl-goal">
                <span className="bl-goal-track">
                  <span>each chapter</span>
                  <span>board &amp; entry tests</span>
                </span>
              </span>
            </h1>

            {/* Subtext with clean even spacing */}
            <p data-boardly-motion-lead className="text-[15px] sm:text-base text-[var(--muted)] max-w-xl mb-4 leading-relaxed">
              Try three questions without signing in. Get an explanation after each answer, then choose your exam.
            </p>

            <div className="mb-5 w-full max-w-[440px]"><PublicMcqBankCount prominent /></div>

            {/* Hero CTAs: Direct 1-click access to Subject MCQs & Study Material (no login wall) */}
            <div data-actions className="flex flex-wrap items-center justify-center lg:justify-start gap-3.5 w-full sm:w-auto">
              <a href="#warmup"
                className="h-12 px-6 rounded-full inline-flex items-center justify-center gap-2 text-sm font-heading font-bold bodi-action shadow-none w-full sm:w-auto group cursor-pointer"
              >
                <span>Try 3 free MCQs</span>
                <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
              </a>

              <Link
                to="/mcqs"
                className="h-12 px-6 rounded-full inline-flex items-center justify-center text-sm font-heading font-semibold btn-secondary transition-all duration-200 hover:-translate-y-1 active:scale-[0.98] w-full sm:w-auto cursor-pointer"
              >
                Browse all MCQs
              </Link>
            </div>

            <nav aria-label="Practice by exam" className="mt-6 w-full max-w-[560px]">
              <p className="mb-3 text-start font-heading text-sm font-bold tracking-tight text-[var(--muted)]">Choose your exam</p>
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                {[
                  { name: 'MDCAT', slug: 'mdcat', logo: 'mdcat', desc: 'Medical' },
                  { name: 'NUST NET', slug: 'nust', logo: 'nust-net', desc: 'Admission test' },
                  { name: 'FAST-NUCES', slug: 'fast', logo: 'fast-nuces', desc: 'Admission test' },
                  { name: 'UET ECAT', slug: 'ecat', logo: 'uet-ecat', desc: 'Engineering' },
                ].map(({name, slug, logo, desc}) => (
                  <Link key={name} to={'/mcqs/' + slug}
                    className="group flex min-h-[84px] min-w-0 items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2.5 sm:p-3 text-start motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                    <span className="grid h-10 w-10 sm:h-12 sm:w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-1.5">
                      <img src={'/pdf-bank-logos/' + logo + '-list.webp'} alt="" width="48" height="48" className="h-full w-full object-contain" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-heading text-[15px] sm:text-lg font-extrabold leading-tight text-accent-text [overflow-wrap:anywhere]">{name}</span>
                      <span className="mt-1 block text-[11px] sm:text-xs leading-snug text-[var(--muted)]">{desc}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </nav>
            {/* Direct public resource links (reachable in 1 click on mobile & desktop) */}
            <div className="mt-3 flex flex-wrap justify-center lg:justify-start gap-x-4 text-sm [&>a]:inline-flex [&>a]:items-center [&>a]:min-h-11 [&>a]:underline-offset-4">
              <Link to="/material" className="underline">Study materials</Link>
              <a href="https://chat.whatsapp.com/L3EYfjDXFNOGTzZjAjRuvg" target="_blank" rel="noopener noreferrer" className="underline">Join our WhatsApp community</a>
            </div>
            <div className="mt-2">
            {/* Short About line */}
            <p className="text-xs sm:text-sm text-[var(--text)] font-medium lg:mb-6">
              Boardly is built and run by{' '}
              <a
                href="https://shsvirtualacademy.pro"
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-text font-semibold hover:underline"
              >
                SHS Virtual Academy
              </a>
              .
            </p>
            </div>
          </div>

          {/* Right Column: Interactive practice */}
          <div data-preview className="bl-sample flex justify-center items-center w-full">
            <Warmup />
          </div>
        </div>
      </div>
    </section>
  );
});

export default HeroSection;
