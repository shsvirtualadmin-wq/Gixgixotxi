import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  Clock,
  FileText,
  MessageSquare,
  Sparkles,
  Timer,
  TrendingDown,
  Upload,
  Users,
} from 'lucide-react';
import { Logo } from '@/components/ui/Logo';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { ensureKatexLoaded } from '@/components/ui/MathText';

export type IntroAspect = '16:9' | '9:16';

export interface IntroSceneSpec {
  id: string;
  title: string;
  startMs: number;
  durationMs: number;
}

export const INTRO_SCENES: IntroSceneSpec[] = [
  { id: 'logo', title: 'Logo reveal', startMs: 0, durationMs: 4000 },
  { id: 'problem', title: 'Problem & unified workspace', startMs: 4000, durationMs: 4200 },
  { id: 'mcqs', title: 'Subject MCQs', startMs: 8200, durationMs: 4200 },
  { id: 'cockpit', title: 'Test Cockpit', startMs: 12400, durationMs: 4500 },
  { id: 'sprint', title: '10-minute timed sprint', startMs: 16900, durationMs: 4000 },
  { id: 'vault', title: 'Formula Vault', startMs: 20900, durationMs: 4200 },
  { id: 'mentor', title: 'AI Mentor', startMs: 25100, durationMs: 4300 },
  { id: 'weak', title: 'Find your weak chapters', startMs: 29400, durationMs: 4200 },
  { id: 'crew', title: 'Live Leaderboards', startMs: 33600, durationMs: 4300 },
  { id: 'commons', title: 'Commons and Study Material', startMs: 37900, durationMs: 4000 },
  { id: 'grandline', title: 'Boardly Arena and Nakama Captain', startMs: 41900, durationMs: 4200 },
  { id: 'kobans', title: 'Kobans', startMs: 46100, durationMs: 4000 },
  { id: 'pricing', title: 'Pricing teaser', startMs: 50100, durationMs: 4000 },
  { id: 'end', title: 'End card', startMs: 54100, durationMs: 3900 },
];

export const INTRO_TOTAL_MS = INTRO_SCENES.reduce((acc, s) => acc + s.durationMs, 0); // 58,000 ms

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

export function progressWindow(localMs: number, startMs: number, durMs: number): number {
  return easeOutCubic((localMs - startMs) / Math.max(1, durMs));
}

// Pre-rendered KaTeX cache so scenes 4, 6, and 7 never pop or wait for IntersectionObserver
const preRenderedKatex = new Map<string, string>();
let katexPreloadStarted = false;

const INTRO_FORMULAS: Array<{ tex: string; display: boolean }> = [
  { tex: 'E = \\frac{1}{4\\pi\\varepsilon_0}\\frac{q}{r^2}', display: true },
  { tex: 'v^2 = u^2 + 2as', display: false },
  { tex: 'F = G\\frac{m_1 m_2}{r^2}', display: false },
  { tex: 'T = 2\\pi\\sqrt{\\frac{l}{g}}', display: false },
  { tex: 'K = \\frac{1}{2}mv^2 \\Rightarrow K\' = 4K', display: false },
];

export function preloadIntroAssets(): Promise<void> {
  if (katexPreloadStarted && preRenderedKatex.size === INTRO_FORMULAS.length) {
    return Promise.resolve();
  }
  katexPreloadStarted = true;

  const fontsReady =
    typeof document !== 'undefined' && document.fonts?.ready
      ? document.fonts.ready.then(() => undefined).catch(() => undefined)
      : Promise.resolve();

  const katexReady = ensureKatexLoaded()
    .then((katex) => {
      if (!katex) return;
      for (const item of INTRO_FORMULAS) {
        const key = `${item.display ? 'D' : 'I'}:${item.tex}`;
        if (!preRenderedKatex.has(key)) {
          try {
            const html = katex.renderToString(item.tex, {
              displayMode: item.display,
              throwOnError: false,
              strict: false,
              trust: false,
              output: 'htmlAndMathml',
            });
            preRenderedKatex.set(key, html);
          } catch {
            // keep fallback text
          }
        }
      }
    })
    .catch(() => undefined);

  return Promise.all([fontsReady, katexReady]).then(() => undefined);
}

const IntroMath: React.FC<{
  tex: string;
  fallback: string;
  display?: boolean;
  className?: string;
}> = React.memo(({ tex, fallback, display = false, className = '' }) => {
  const key = `${display ? 'D' : 'I'}:${tex}`;
  const [html, setHtml] = useState<string>(() => preRenderedKatex.get(key) || '');

  useEffect(() => {
    if (html) return;
    let mounted = true;
    void preloadIntroAssets().then(() => {
      if (mounted) {
        const rendered = preRenderedKatex.get(key);
        if (rendered) setHtml(rendered);
      }
    });
    return () => {
      mounted = false;
    };
  }, [html, key]);

  if (!html) {
    return (
      <span dir="ltr" className={`font-mono ${className}`}>
        {fallback}
      </span>
    );
  }

  return (
    <span
      dir="ltr"
      className={`inline-block max-w-full ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});

interface SceneRenderProps {
  localMs: number;
  aspect: IntroAspect;
}

const DOT_FONT: React.CSSProperties = { fontFamily: 'var(--font-dot)' };
const MONO_FONT: React.CSSProperties = { fontFamily: 'var(--font-mono)' };

/**
 * Shared dark redesign stage container with strict safe-area padding for both 16:9 and 9:16.
 */
function StageSplit({
  aspect,
  left,
  right,
}: {
  aspect: IntroAspect;
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  if (aspect === '9:16') {
    return (
      <div className="w-full h-full flex flex-col justify-center gap-5 px-[7.5%] pt-[12%] pb-[14%] box-border">
        <div className="w-full shrink-0">{left}</div>
        <div className="w-full min-h-0 flex items-center justify-center">{right}</div>
      </div>
    );
  }

  return (
    <div className="w-full h-full grid grid-cols-12 items-center gap-6 px-[6.5%] py-[7%] box-border">
      <div className="col-span-5 min-w-0">{left}</div>
      <div className="col-span-7 min-w-0 flex items-center justify-center">{right}</div>
    </div>
  );
}

/**
 * Scene 1 (0.0s – 4.0s): Logo reveal
 * Also reused directly as the static dark poster frame before playback starts.
 */
export const SceneLogoReveal: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const logoP = progressWindow(localMs, 120, 820);
  const lineP = progressWindow(localMs, 520, 720);
  const subP = progressWindow(localMs, 780, 760);
  const isVertical = aspect === '9:16';

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center text-center box-border ${
        isVertical ? 'px-[9%] pt-[12%] pb-[14%]' : 'px-[8%] py-[8%]'
      }`}
    >
      <div
        style={{
          opacity: logoP,
          transform: `translate3d(0, ${(1 - logoP) * 18}px, 0) scale(${0.92 + logoP * 0.08})`,
        }}
        className="flex flex-col items-center"
      >
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute -inset-6 rounded-full blur-3xl pointer-events-none"
            style={{
              background: 'radial-gradient(circle, color-mix(in_srgb,var(--bodi-accent)_28%,transparent) 0%, color-mix(in_srgb,var(--bodi-accent)_0%,transparent) 70%)',
              opacity: 0.55 + logoP * 0.45,
            }}
          />
          <Logo
            height={isVertical ? 54 : 68}
            className="relative text-white"
            aria-label="Boardly"
          />
        </div>
      </div>

      <div
        aria-hidden="true"
        className="mt-4 h-[2px] w-14 rounded-full bg-accent"
        style={{
          opacity: lineP,
          transform: `scaleX(${lineP})`,
        }}
      />

      <p
        className={`mt-4 font-medium text-white/80 text-balance max-w-[34ch] leading-snug ${
          isVertical ? 'text-[17px]' : 'text-[18px] sm:text-[21px]'
        }`}
        style={{
          opacity: subP,
          transform: `translate3d(0, ${(1 - subP) * 14}px, 0)`,
        }}
      >
        MCQ practice and learning for every student.
      </p>
    </div>
  );
};

/**
 * Scene 2 (4.0s – 8.2s): Problem -> Unified Workspace
 */
const SceneProblem: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 100, 650);
  const converge = easeInOutCubic((localMs - 1050) / 1400);
  const unifiedP = progressWindow(localMs, 2150, 700);
  const isVertical = aspect === '9:16';

  const fragments = [
    { label: 'Loose PDFs', x: -108, y: -46, rot: -6 },
    { label: 'Random links', x: 108, y: -42, rot: 5 },
    { label: 'Paper timers', x: -102, y: 48, rot: 4 },
    { label: 'Scattered notes', x: 104, y: 46, rot: -5 },
  ];

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center text-center box-border ${
        isVertical ? 'px-[8%] pt-[12%] pb-[14%] gap-7' : 'px-[8%] py-[7%] gap-6'
      }`}
    >
      <div
        style={{
          opacity: headP,
          transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
        }}
        className="space-y-1.5"
      >
        <p className="text-[12px] font-medium text-white/55 tracking-wide">
          Prep is scattered.
        </p>
        <h2
          style={DOT_FONT}
          className={`font-bold text-white tracking-tight leading-[1.12] text-balance ${
            isVertical ? 'text-[26px]' : 'text-[28px] sm:text-[34px]'
          }`}
        >
          Boardly puts it in <span className="text-accent-text">one place.</span>
        </h2>
      </div>

      <div
        className={`relative flex items-center justify-center w-full ${
          isVertical ? 'h-[210px] max-w-[300px]' : 'h-[175px] max-w-[460px]'
        }`}
      >
        {fragments.map((item, idx) => {
          const appear = progressWindow(localMs, 220 + idx * 120, 480);
          const scaleX = isVertical ? 0.65 : 1;
          const x = item.x * scaleX * (1 - converge);
          const y = item.y * (1 - converge);
          const rot = item.rot * (1 - converge);
          const opacity = appear * (1 - clamp01((converge - 0.62) / 0.38));

          return (
            <div
              key={item.label}
              className="absolute rounded-2xl border border-white/12 bg-[#141418] px-3.5 py-2 text-[12px] font-medium text-white/75 whitespace-nowrap"
              style={{
                opacity,
                transform: `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg) scale(${
                  1 - converge * 0.25
                })`,
              }}
            >
              {item.label}
            </div>
          );
        })}

        <div
          className="relative w-full max-w-[320px] rounded-[22px] border border-accent/50 bg-[#121216] p-4 sm:p-5 text-left"
          style={{
            opacity: unifiedP,
            transform: `scale(${0.86 + unifiedP * 0.14})`,
          }}
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
            <Logo height={20} className="text-white" />
            <span className="text-[11px] font-mono text-accent-text">Unified Cockpit</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11.5px] text-white/80">
            <div className="rounded-xl bg-white/[0.04] border border-white/8 px-2.5 py-2">
              MCQs &amp; Sprints
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/8 px-2.5 py-2">
              Formula Vault
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/8 px-2.5 py-2">
              AI Mentor
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/8 px-2.5 py-2">
              Live Leaderboards
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Scene 3 (8.2s – 12.4s): Subject MCQs — FBISE, MDCAT, TCAT/UET Taxila
 */
const SceneSubjectMcqs: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 600);
  const activeTrackIdx = localMs < 1500 ? 0 : localMs < 2850 ? 1 : 2;
  const tracks = ['FBISE', 'MDCAT', 'TCAT / UET Taxila'];
  const chapters = [
    { subject: 'Physics', title: 'Electrostatics & Gauss Law', count: 45, tag: 'HSSC-II' },
    { subject: 'Chemistry', title: 'Chemical Equilibrium', count: 38, tag: 'MDCAT' },
    { subject: 'Mathematics', title: 'Vectors & Matrices', count: 42, tag: 'TCAT' },
  ];

  const isVertical = aspect === '9:16';

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Subject MCQs
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Built for real exam patterns
          </h2>
          <p className="text-[13px] text-white/65 leading-relaxed">
            FBISE, MDCAT, and TCAT / UET Taxila chapter banks ready to drill.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] rounded-[22px] border border-white/10 bg-[#121216] p-4 space-y-3">
          <div className="flex items-center gap-1.5 bg-white/[0.04] p-1 rounded-xl">
            {tracks.map((label, idx) => (
              <div
                key={label}
                className={`flex-1 text-center py-1.5 px-2 rounded-lg text-[10.5px] sm:text-[11px] font-semibold whitespace-nowrap truncate transition-colors duration-300 ${
                  activeTrackIdx === idx
                    ? 'bg-accent text-white'
                    : 'text-white/55'
                }`}
              >
                {label}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {chapters.map((ch, idx) => {
              const p = progressWindow(localMs, 380 + idx * 320, 620);
              return (
                <div
                  key={ch.title}
                  className="rounded-2xl border border-white/8 bg-[#18181E] px-3.5 py-2.5 flex items-center justify-between gap-3"
                  style={{
                    opacity: p,
                    transform: `translate3d(${(1 - p) * 26}px, 0, 0)`,
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-white/50">
                      {ch.subject} · {ch.tag}
                    </div>
                    <div className="text-[13px] font-semibold text-white truncate">
                      {ch.title}
                    </div>
                  </div>
                  <div
                    style={MONO_FONT}
                    className="text-[11.5px] font-semibold text-accent-text tabular-nums shrink-0"
                  >
                    {ch.count} MCQs
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 4 (12.4s – 16.9s): Test Cockpit — live countdown, palette, KaTeX feedback
 */
const SceneTestCockpit: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const cardP = progressWindow(localMs, 240, 620);
  const answered = localMs >= 1650;
  const feedbackP = progressWindow(localMs, 1800, 650);
  const elapsedSec = Math.floor(localMs / 1000);
  const secLeft = Math.max(50, 59 - elapsedSec);
  const isVertical = aspect === '9:16';

  const options = [
    { key: 'A', label: 'Decreases by half' },
    { key: 'B', label: 'Decreases to one-fourth', correct: true },
    { key: 'C', label: 'Remains unchanged' },
  ];

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Test Cockpit
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Timed exam runner with math feedback
          </h2>
          <p className="text-[13px] text-white/65 leading-relaxed">
            Live countdown, question palette, and instant KaTeX derivations.
          </p>
        </div>
      }
      right={
        <div
          className="w-full max-w-[420px] rounded-[22px] border border-white/10 bg-[#121216] p-4 space-y-3"
          style={{
            opacity: cardP,
            transform: `translate3d(0, ${(1 - cardP) * 16}px, 0)`,
          }}
        >
          {/* Header: Timer + Palette */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((n) => {
                const isDone = n < 4 || (n === 4 && answered);
                const isCurr = n === 4 && !answered;
                return (
                  <span
                    key={n}
                    style={MONO_FONT}
                    className={`w-6 h-6 rounded-lg text-[10.5px] font-bold flex items-center justify-center tabular-nums transition-colors duration-300 ${
                      isCurr
                        ? 'bg-accent text-white'
                        : isDone
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                        : 'bg-white/[0.05] text-white/45'
                    }`}
                  >
                    {n}
                  </span>
                );
              })}
            </div>
            <div
              style={MONO_FONT}
              className="inline-flex items-center gap-1.5 text-[12px] font-bold text-accent-text tabular-nums"
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>29:{String(secLeft).padStart(2, '0')}</span>
            </div>
          </div>

          <p className="text-[12.5px] font-medium text-white/90 leading-snug">
            If distance from a point charge doubles, how does electric field intensity change?
          </p>

          <div className="space-y-1.5">
            {options.map((opt) => {
              const highlight = answered && opt.correct;
              return (
                <div
                  key={opt.key}
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between text-[12px] transition-colors duration-300 ${
                    highlight
                      ? 'border-emerald-500/50 bg-emerald-500/12 text-white'
                      : 'border-white/8 bg-[#18181E] text-white/75'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      style={MONO_FONT}
                      className={`text-[11px] font-bold ${
                        highlight ? 'text-emerald-300' : 'text-white/45'
                      }`}
                    >
                      {opt.key}.
                    </span>
                    <span>{opt.label}</span>
                  </span>
                  {highlight && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                </div>
              );
            })}
          </div>

          {/* Instant KaTeX formula explanation */}
          <div
            className="rounded-xl border border-white/10 bg-[#0D0D11] px-3 py-2 flex items-center justify-between gap-2"
            style={{
              opacity: feedbackP,
              transform: `translate3d(0, ${(1 - feedbackP) * 8}px, 0)`,
            }}
          >
            <span className="text-[10.5px] font-medium text-emerald-400 shrink-0">
              Correct
            </span>
            <div className="text-[12px] text-white/90 overflow-hidden">
              <IntroMath
                tex="E = \frac{1}{4\pi\varepsilon_0}\frac{q}{r^2}"
                fallback="E = (1 / 4πε₀) · (q / r²)"
                display={false}
              />
            </div>
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 5 (16.9s – 20.9s): 10-minute timed sprint — "Free every day."
 */
const SceneTimedSprint: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const ringP = easeOutCubic(clamp01((localMs - 220) / 3100));
  const solvedCount = Math.min(15, Math.max(1, Math.round(1 + ringP * 11)));
  const secVal = Math.max(54, 59 - Math.floor(localMs / 800));
  const circumference = 2 * Math.PI * 52;
  const dashOffset = circumference * (1 - (0.18 + ringP * 0.62));
  const isVertical = aspect === '9:16';

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Daily Drill
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[25px]' : 'text-[28px] sm:text-[32px]'
            }`}
          >
            10-minute timed sprint
          </h2>
          <p className="text-[15px] font-semibold text-white/85">Free every day.</p>
        </div>
      }
      right={
        <div className="w-full max-w-[360px] rounded-[24px] border border-white/10 bg-[#121216] p-5 flex items-center justify-between gap-4">
          <div className="relative w-[124px] h-[124px] shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="rgba(255,255,255,0.09)"
                strokeWidth="7"
              />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="var(--bodi-accent)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <Timer className="w-4 h-4 text-accent-text mb-1" aria-hidden="true" />
              <span
                style={MONO_FONT}
                className="text-[20px] font-bold text-white tabular-nums leading-none"
              >
                09:{String(secVal).padStart(2, '0')}
              </span>
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-2.5">
            <div className="rounded-xl bg-[#18181E] border border-white/8 px-3 py-2">
              <div className="text-[10.5px] text-white/50">Questions solved</div>
              <div
                style={MONO_FONT}
                className="text-[18px] font-bold text-white tabular-nums mt-0.5"
              >
                {String(solvedCount).padStart(2, '0')} / 15
              </div>
            </div>
            <div className="rounded-xl bg-[#18181E] border border-white/8 px-3 py-2">
              <div className="text-[10.5px] text-white/50">Mode</div>
              <div className="text-[12.5px] font-semibold text-emerald-400 mt-0.5">
                Free every day
              </div>
            </div>
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 6 (20.9s – 25.1s): Formula Vault — step-by-step derivations, free to read
 */
const SceneFormulaVault: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const isVertical = aspect === '9:16';

  const cards = [
    {
      topic: 'Kinematics · Step 1',
      tex: 'v^2 = u^2 + 2as',
      fallback: 'v² = u² + 2as',
      note: 'Eliminate time from equations of motion',
    },
    {
      topic: 'Gravitation · Step 2',
      tex: 'F = G\\frac{m_1 m_2}{r^2}',
      fallback: 'F = G(m₁m₂ / r²)',
      note: 'Inverse-square universal attraction',
    },
    {
      topic: 'Oscillations · Step 3',
      tex: 'T = 2\\pi\\sqrt{\\frac{l}{g}}',
      fallback: 'T = 2π√(l / g)',
      note: 'Period of a simple pendulum',
    },
  ];

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Formula Vault
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Step-by-step derivations
          </h2>
          <p className="text-[13.5px] text-white/70 leading-relaxed">
            Every core formula organized by chapter. Free to read.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] space-y-2.5">
          {cards.map((c, idx) => {
            const p = progressWindow(localMs, 260 + idx * 420, 640);
            return (
              <div
                key={c.topic}
                className="rounded-[20px] border border-white/10 bg-[#121216] px-4 py-3 flex items-center justify-between gap-3"
                style={{
                  opacity: p,
                  transform: `translate3d(0, ${(1 - p) * 16}px, 0)`,
                }}
              >
                <div className="min-w-0">
                  <div className="text-[10.5px] text-accent-text font-medium">{c.topic}</div>
                  <div className="text-[11.5px] text-white/55 truncate mt-0.5">{c.note}</div>
                </div>
                <div className="text-[14px] text-white shrink-0">
                  <IntroMath tex={c.tex} fallback={c.fallback} />
                </div>
              </div>
            );
          })}
        </div>
      }
    />
  );
};

/**
 * Scene 7 (25.1s – 29.4s): AI Mentor — "Stuck on a step?" + Pro gets 50 credits a day
 */
const SceneAiMentor: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const qP = progressWindow(localMs, 350, 550);
  const aP = progressWindow(localMs, 1250, 680);
  const eqP = progressWindow(localMs, 2050, 620);
  const isVertical = aspect === '9:16';

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            AI Mentor
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[25px]' : 'text-[28px] sm:text-[32px]'
            }`}
          >
            Stuck on a step?
          </h2>
          <p className="text-[13.5px] text-white/70 leading-relaxed">
            Walk through tricky derivations in seconds. Plus includes 300 credits a month.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] rounded-[22px] border border-white/10 bg-[#121216] p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] text-white/55 pb-2 border-b border-white/10">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Sparkles className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              AI Mentor
            </span>
            <span style={MONO_FONT} className="text-accent-text tabular-nums">
              300 credits / month on Plus
            </span>
          </div>

          <div
            className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 text-[12px] text-white leading-snug"
            style={{
              opacity: qP,
              transform: `translate3d(0, ${(1 - qP) * 12}px, 0)`,
            }}
          >
            Why does kinetic energy quadruple when speed doubles?
          </div>

          <div
            className="mr-auto max-w-[92%] rounded-2xl rounded-bl-md border border-white/10 bg-[#18181E] px-3.5 py-2.5 space-y-2"
            style={{
              opacity: aP,
              transform: `translate3d(0, ${(1 - aP) * 12}px, 0)`,
            }}
          >
            <p className="text-[12px] text-white/85 leading-snug">
              Because velocity is squared. Replacing v with 2v multiplies the energy by 2² = 4:
            </p>
            <div
              className="rounded-xl bg-[#0D0D11] border border-white/8 px-3 py-1.5 text-[12.5px] text-white"
              style={{ opacity: eqP }}
            >
              <IntroMath
                tex="K = \frac{1}{2}mv^2 \Rightarrow K' = 4K"
                fallback="K = ½mv² ⇒ K' = 4K"
              />
            </div>
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 8 (29.4s – 33.6s): Find your weak chapters — chart of chapters costing marks
 */
const SceneWeakChapters: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const isVertical = aspect === '9:16';

  const bars = [
    { name: 'Thermodynamics', lost: 14, pct: 86 },
    { name: 'Organic Reactions', lost: 9, pct: 62 },
    { name: 'Definite Integrals', lost: 6, pct: 44 },
    { name: 'Wave Optics', lost: 3, pct: 24 },
  ];

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Diagnostics
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Find your weak chapters
          </h2>
          <p className="text-[13px] text-white/65 leading-relaxed">
            See exactly which chapters cost you the most marks and drill them first.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] rounded-[22px] border border-white/10 bg-[#121216] p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] text-white/55 pb-2 border-b border-white/10">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <TrendingDown className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              Marks lost by chapter
            </span>
            <span style={MONO_FONT} className="text-white/45">
              Sample report
            </span>
          </div>

          <div className="space-y-2.5">
            {bars.map((b, idx) => {
              const p = progressWindow(localMs, 320 + idx * 240, 820);
              const lostShown = Math.round(b.lost * p);
              return (
                <div key={b.name} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-white/85 font-medium truncate">{b.name}</span>
                    <span
                      style={MONO_FONT}
                      className="text-accent-text font-semibold tabular-nums shrink-0"
                    >
                      -{lostShown} marks
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent origin-left"
                      style={{
                        transform: `scaleX(${(b.pct / 100) * p})`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 9 (33.6s – 37.9s): Study Crew — up to 30 classmates, live leaderboard re-ordering
 */
const SceneStudyCrew: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const swapP = easeInOutCubic((localMs - 1450) / 1150);
  const isVertical = aspect === '9:16';

  const rowHeight = 46;
  const rows = [
    {
      id: 'you',
      label: 'You · Squad #04',
      code: 'YO',
      score: Math.round(410 + swapP * 55),
      yOffset: (1 - swapP) * rowHeight, // smoothly climbs from slot 1 -> slot 0
      highlight: true,
      rank: swapP > 0.5 ? 1 : 2,
    },
    {
      id: 'm1',
      label: 'Classmate 01',
      code: 'C1',
      score: 438,
      yOffset: swapP * rowHeight, // smoothly moves from slot 0 -> slot 1
      highlight: false,
      rank: swapP > 0.5 ? 2 : 1,
    },
    {
      id: 'm2',
      label: 'Classmate 02',
      code: 'C2',
      score: 382,
      yOffset: 2 * rowHeight,
      highlight: false,
      rank: 3,
    },
  ];

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Live Leaderboards
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Climb the weekly study ranks
          </h2>
          <p className="text-[13px] text-white/65 leading-relaxed">
            Stay consistent every day with real-time national and board rankings.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] rounded-[22px] border border-white/10 bg-[#121216] p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] text-white/55 pb-2 border-b border-white/10">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Users className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              Class 12 Pre-Eng Board Ranks
            </span>
            <span style={MONO_FONT} className="tabular-nums text-white/55">
              Weekly Sprint
            </span>
          </div>

          <div className="relative" style={{ height: `${rows.length * rowHeight - 4}px` }}>
            {rows.map((r) => (
              <div
                key={r.id}
                className={`absolute inset-x-0 top-0 h-[40px] rounded-xl border px-3 flex items-center justify-between gap-2 ${
                  r.highlight
                    ? 'border-accent/55 bg-accent/14 text-white z-10'
                    : 'border-white/8 bg-[#18181E] text-white/80'
                }`}
                style={{
                  transform: `translate3d(0, ${r.yOffset}px, 0)`,
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    style={MONO_FONT}
                    className={`w-5 text-[11px] font-bold tabular-nums ${
                      r.rank === 1 ? 'text-accent-text' : 'text-white/45'
                    }`}
                  >
                    #{r.rank}
                  </span>
                  <span className="w-6 h-6 rounded-full bg-white/10 text-[10px] font-bold flex items-center justify-center shrink-0">
                    {r.code}
                  </span>
                  <span className="text-[12.5px] font-semibold truncate">{r.label}</span>
                </div>
                <span style={MONO_FONT} className="text-[12px] font-bold tabular-nums shrink-0">
                  {r.score} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 10 (37.9s – 41.9s): Commons & Study Material
 */
const SceneCommons: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const isVertical = aspect === '9:16';

  const items = [
    {
      kind: 'Notes · PDF',
      title: 'Electrochemistry Handwritten Summary',
      meta: 'Chemistry · Class 12',
      saves: Math.round(14 + progressWindow(localMs, 450, 1800) * 18),
    },
    {
      kind: 'Solved Paper · PDF',
      title: 'Matrices & Determinants Key Sheet',
      meta: 'Mathematics · FBISE',
      saves: Math.round(9 + progressWindow(localMs, 750, 1800) * 14),
    },
  ];

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Commons &amp; Material
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Share your notes, help a classmate.
          </h2>
          <p className="text-[13px] text-white/65 leading-relaxed">
            Upload notes, solved papers, and doubts in one student feed.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] space-y-2.5">
          {items.map((item, idx) => {
            const p = progressWindow(localMs, 300 + idx * 380, 620);
            return (
              <div
                key={item.title}
                className="rounded-[20px] border border-white/10 bg-[#121216] p-4 space-y-2"
                style={{
                  opacity: p,
                  transform: `translate3d(${(1 - p) * 24}px, 0, 0)`,
                }}
              >
                <div className="flex items-center justify-between text-[10.5px] text-white/50">
                  <span className="text-accent-text font-medium">{item.kind}</span>
                  <span>{item.meta}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-accent/14 border border-accent/30 flex items-center justify-center text-accent-text shrink-0">
                    {idx === 0 ? (
                      <FileText className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <BookOpen className="w-4 h-4" aria-hidden="true" />
                    )}
                  </div>
                  <div className="text-[13px] font-semibold text-white leading-snug">
                    {item.title}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-white/8 text-[11px] text-white/55">
                  <span className="inline-flex items-center gap-1">
                    <Upload className="w-3 h-3" aria-hidden="true" /> Shared in Commons
                  </span>
                  <span style={MONO_FONT} className="tabular-nums text-white/75">
                    {item.saves} saves
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      }
    />
  );
};

/**
 * Scene 11 (41.9s – 46.1s): Grand Line & Nakama Captain
 */
const SceneGrandLine: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const leftCardP = progressWindow(localMs, 300, 620);
  const certP = progressWindow(localMs, 950, 680);
  const isVertical = aspect === '9:16';

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Boardly Arena &amp; Nakama Captain
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Publish tests, top the leaderboard.
          </h2>
          <p className="text-[13px] text-white/65 leading-relaxed">
            Compete in Boardly Arena mocks or lead your campus as a Nakama Captain.
          </p>
        </div>
      }
      right={
        <div className="w-full max-w-[400px] space-y-2.5">
          <div
            className="rounded-[20px] border border-white/10 bg-[#121216] p-3.5 flex items-center justify-between gap-3"
            style={{
              opacity: leftCardP,
              transform: `translate3d(0, ${(1 - leftCardP) * 14}px, 0)`,
            }}
          >
            <div className="min-w-0">
              <div className="text-[10.5px] text-accent-text font-medium">Boardly Arena Mock</div>
              <div className="text-[13px] font-semibold text-white truncate">
                Full-Length Physics &amp; Math Challenge
              </div>
              <div className="text-[11px] text-white/50 mt-0.5">
                60 MCQs · Ranked leaderboard
              </div>
            </div>
            <MessageSquare className="w-4 h-4 text-white/35 shrink-0" aria-hidden="true" />
          </div>

          <div
            className="rounded-[22px] border border-accent/45 bg-gradient-to-br from-[#161215] to-[#111116] p-4 space-y-2.5"
            style={{
              opacity: certP,
              transform: `translate3d(0, ${(1 - certP) * 16}px, 0) scale(${0.95 + certP * 0.05})`,
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-mono uppercase tracking-wider text-white/55">
                Boardly Arena National Rank
              </span>
              <span className="w-7 h-7 rounded-full bg-accent/20 border border-accent/50 flex items-center justify-center text-accent-text">
                <Award className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div style={DOT_FONT} className="text-[16px] font-bold text-white">
              1st Position · Boardly Arena
            </div>
            <div className="text-[11.5px] text-white/60">
              Live national leaderboard · Ranked by accuracy &amp; speed
            </div>
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 12 (46.1s – 50.1s): Kobans — pay for Pro with Kobans, no card needed
 */
const SceneKobans: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 580);
  const countP = easeOutCubic(clamp01((localMs - 300) / 1700));
  const unlockedP = progressWindow(localMs, 1950, 620);
  const kobans = Math.round(920 + countP * 580);
  const isVertical = aspect === '9:16';

  return (
    <StageSplit
      aspect={aspect}
      left={
        <div
          style={{
            opacity: headP,
            transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
          }}
          className="space-y-3"
        >
          <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
            Kobans
          </div>
          <h2
            style={DOT_FONT}
            className={`font-bold text-white leading-[1.12] tracking-tight text-balance ${
              isVertical ? 'text-[24px]' : 'text-[26px] sm:text-[30px]'
            }`}
          >
            Pay for Plus with Kobans
          </h2>
          <p className="text-[14px] font-medium text-white/75">No card needed.</p>
        </div>
      }
      right={
        <div className="w-full max-w-[380px] rounded-[24px] border border-white/10 bg-[#121216] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#E8A317]/12 border border-[#E8A317]/30 flex items-center justify-center">
                <KobanIcon size={34} animated={false} decorative />
              </div>
              <div>
                <div className="text-[11px] text-white/50">Earned balance</div>
                <div
                  style={MONO_FONT}
                  className="text-[22px] font-bold text-white tabular-nums leading-tight"
                >
                  {kobans.toLocaleString()} Kobans
                </div>
              </div>
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#E8A317] origin-left"
              style={{ transform: `scaleX(${0.55 + countP * 0.45})` }}
            />
          </div>

          <div
            className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 flex items-center justify-between"
            style={{
              opacity: unlockedP,
              transform: `translate3d(0, ${(1 - unlockedP) * 10}px, 0)`,
            }}
          >
            <span className="text-[12.5px] font-semibold text-white">
              Boardly Plus unlocked
            </span>
            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-300">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              No card needed
            </span>
          </div>
        </div>
      }
    />
  );
};

/**
 * Scene 13 (50.1s – 54.1s): Pricing teaser — Pro and Plus plans
 */
const ScenePricing: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const headP = progressWindow(localMs, 80, 560);
  const proP = progressWindow(localMs, 280, 600);
  const plusP = progressWindow(localMs, 560, 600);
  const codeP = progressWindow(localMs, 1100, 640);
  const isVertical = aspect === '9:16';

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center box-border ${
        isVertical ? 'px-[7.5%] pt-[12%] pb-[14%] gap-4' : 'px-[7%] py-[6.5%] gap-5'
      }`}
    >
      <div
        className="text-center space-y-1.5"
        style={{
          opacity: headP,
          transform: `translate3d(0, ${(1 - headP) * 14}px, 0)`,
        }}
      >
        <div className="text-[11.5px] font-medium text-accent-text tracking-wide">
          Simple Plans
        </div>
        <h2
          style={DOT_FONT}
          className={`font-bold text-white leading-[1.12] tracking-tight ${
            isVertical ? 'text-[24px]' : 'text-[28px] sm:text-[32px]'
          }`}
        >
          Boardly Plus &amp; Pro
        </h2>
      </div>

      <div
        className={`w-full max-w-[640px] grid gap-3 ${
          isVertical ? 'grid-cols-1' : 'grid-cols-2'
        }`}
      >
        <div
          className="rounded-[22px] border border-white/12 bg-[#121216] p-4 space-y-2"
          style={{
            opacity: proP,
            transform: `translate3d(0, ${(1 - proP) * 16}px, 0)`,
          }}
        >
          <div className="flex items-center justify-between">
            <span style={DOT_FONT} className="text-[17px] font-bold text-white">
              Plus
            </span>
            <span className="text-[11px] text-white/55">Ad-free</span>
          </div>
          <p className="text-[12px] text-white/70 leading-relaxed">
            30 tests/day, 300 AI Mentor credits/month, and 2 PDF downloads/hour.
          </p>
        </div>

        <div
          className="rounded-[22px] border border-accent/45 bg-[#161215] p-4 space-y-2"
          style={{
            opacity: plusP,
            transform: `translate3d(0, ${(1 - plusP) * 16}px, 0)`,
          }}
        >
          <div className="flex items-center justify-between">
            <span style={DOT_FONT} className="text-[17px] font-bold text-white">
              Pro
            </span>
            <span className="text-[11px] text-accent-text font-medium">Everything in Plus</span>
          </div>
          <p className="text-[12px] text-white/70 leading-relaxed">
            Expanded AI Mentor limits, formula PDF exports, and full ad-free access.
          </p>
        </div>
      </div>

      <div
        className="rounded-full border border-accent/45 bg-accent/14 px-5 py-2 text-[13px] font-semibold text-white text-center"
        style={{
          opacity: codeP,
          transform: `translate3d(0, ${(1 - codeP) * 10}px, 0)`,
        }}
      >
        Start free — upgrade anytime with JazzCash, Opay, or Kobans
      </div>
    </div>
  );
};

/**
 * Scene 14 (54.1s – 58.0s): End card — "Start Practicing Free", Boardly logo, "A project of SHS Virtual Academy."
 */
const SceneEndCard: React.FC<SceneRenderProps> = ({ localMs, aspect }) => {
  const logoP = progressWindow(localMs, 120, 680);
  const ctaP = progressWindow(localMs, 480, 660);
  const creditP = progressWindow(localMs, 900, 680);
  const isVertical = aspect === '9:16';

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center text-center box-border ${
        isVertical ? 'px-[9%] pt-[12%] pb-[14%] gap-5' : 'px-[8%] py-[8%] gap-5'
      }`}
    >
      <div
        style={{
          opacity: logoP,
          transform: `translate3d(0, ${(1 - logoP) * 14}px, 0)`,
        }}
      >
        <Logo height={isVertical ? 48 : 58} className="text-white" />
      </div>

      <div
        style={{
          opacity: ctaP,
          transform: `translate3d(0, ${(1 - ctaP) * 14}px, 0) scale(${0.95 + ctaP * 0.05})`,
        }}
        className="rounded-full bg-accent px-7 py-3 shadow-[0_12px_32px_-8px_color-mix(in_srgb,var(--bodi-accent)_65%,transparent)]"
      >
        <span
          style={DOT_FONT}
          className={`font-bold text-white tracking-tight ${
            isVertical ? 'text-[17px]' : 'text-[19px] sm:text-[21px]'
          }`}
        >
          Start Practicing Free
        </span>
      </div>

      <p
        className="text-[12.5px] sm:text-[13.5px] text-white/60 font-medium"
        style={{
          opacity: creditP,
          transform: `translate3d(0, ${(1 - creditP) * 10}px, 0)`,
        }}
      >
        A project of SHS Virtual Academy.
      </p>
    </div>
  );
};

export function renderIntroScene(
  sceneId: string,
  localMs: number,
  aspect: IntroAspect
): React.ReactNode {
  switch (sceneId) {
    case 'logo':
      return <SceneLogoReveal localMs={localMs} aspect={aspect} />;
    case 'problem':
      return <SceneProblem localMs={localMs} aspect={aspect} />;
    case 'mcqs':
      return <SceneSubjectMcqs localMs={localMs} aspect={aspect} />;
    case 'cockpit':
      return <SceneTestCockpit localMs={localMs} aspect={aspect} />;
    case 'sprint':
      return <SceneTimedSprint localMs={localMs} aspect={aspect} />;
    case 'vault':
      return <SceneFormulaVault localMs={localMs} aspect={aspect} />;
    case 'mentor':
      return <SceneAiMentor localMs={localMs} aspect={aspect} />;
    case 'weak':
      return <SceneWeakChapters localMs={localMs} aspect={aspect} />;
    case 'crew':
      return <SceneStudyCrew localMs={localMs} aspect={aspect} />;
    case 'commons':
      return <SceneCommons localMs={localMs} aspect={aspect} />;
    case 'grandline':
      return <SceneGrandLine localMs={localMs} aspect={aspect} />;
    case 'kobans':
      return <SceneKobans localMs={localMs} aspect={aspect} />;
    case 'pricing':
      return <ScenePricing localMs={localMs} aspect={aspect} />;
    case 'end':
      return <SceneEndCard localMs={localMs} aspect={aspect} />;
    default:
      return <SceneLogoReveal localMs={localMs} aspect={aspect} />;
  }
}
