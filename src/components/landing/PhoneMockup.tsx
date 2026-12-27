import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BatteryFull,
  Bell,
  Calculator,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  GraduationCap,
  Landmark,
  Layers,
  LayoutGrid,
  Menu,
  MessageCircle,
  Moon,
  Pause,
  Play,
  Signal,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { Logo } from '../ui/Logo';
import './heroPhone.css';

const views = [
  { name: 'Commons', icon: Layers, to: '/commons' },
  { name: 'Dashboard', icon: LayoutGrid, to: '/dashboard' },
  { name: 'Practice', icon: GraduationCap, to: '/dashboard/practice' },
  { name: 'Streak', icon: Flame, to: '/dashboard/streak' },
  { name: 'Calculator', icon: Calculator, to: '/aggregate-calculator' },
];

function Preview({ index }: { index: number }) {
  switch (index) {
    case 0:
      return (
        <>
          <b>Boardly Commons</b>
          <small>Ask questions. Share what you know.</small>
          <article>
            <em>
              <MessageCircle /> Math · Calculus
            </em>
            <strong>How do I integrate x cos x?</strong>
            <small>2 replies</small>
          </article>
          <article>
            <em>
              <Check /> A helpful reply
            </em>
            <strong>Try integration by parts.</strong>
            <p>Take u = x and dv = cos x dx.</p>
            <p>That gives x sin x + cos x + C.</p>
          </article>
        </>
      );
    case 2:
      return (
        <>
          <b>Practice</b>
          <small>Mathematics · Question 3 of 10</small>
          <article>
            <em>Trigonometry</em>
            <strong>What is sin(30°)?</strong>
            {['0', '½', '1', '√3 / 2'].map((v, i) => (
              <div className="hp-option" key={v}>
                {'ABCD'[i]}{'\u3000'}{v}
                {i === 1 && <Check />}
              </div>
            ))}
          </article>
          <p>Correct! In a 30°–60°–90° triangle, the side opposite 30° is half the hypotenuse.</p>
        </>
      );
    case 3:
      return (
        <>
          <b>Study streak</b>
          <small>A little practice every day.</small>
          <article className="hp-fire">
            <Flame />
            <strong>7 days</strong>
            <p>One full week of practice</p>
          </article>
          <article>
            <em>This week</em>
            <div className="hp-days">
              {[...'MTWTFSS'].map((d, i) => (
                <span key={i}>
                  {d}
                  <Check />
                </span>
              ))}
            </div>
          </article>
        </>
      );
    case 4:
      return (
        <>
          <b>Merit Calculator</b>
          <small>Estimate your admission aggregate.</small>
          <article>
            <em>
              <Landmark /> NUST · Example marks
            </em>
            {['SSC|950 / 1100', 'HSSC|990 / 1100', 'NET|160 / 200'].map((row) => (
              <div className="hp-option" key={row}>
                {row.split('|')[0]}
                <span>{row.split('|')[1]}</span>
              </div>
            ))}
          </article>
          <article className="hp-result">
            <small>Estimated aggregate</small>
            <strong>82.14%</strong>
            <p>Based on sample scores</p>
          </article>
        </>
      );
    default:
      return (
        <>
          <b>Hi, Ayesha!</b>
          <small>Ready to practice today?</small>
          <article>
            <em>
              <Sparkles /> Next practice
            </em>
            <strong>Integration by Parts</strong>
            <Link to="/dashboard/practice" className="hp-cta">
              Start practice <ArrowRight />
            </Link>
          </article>
          <h3>University test banks</h3>
          <div className="hp-bank">
            <div>
              <strong>NUST</strong>
              <small>NET · Engineering</small>
            </div>
            <Landmark />
          </div>
          <div className="hp-pair">
            <article>
              <small>Questions solved</small>
              <strong>1,248</strong>
            </article>
            <article>
              <small>
                <Flame /> Study streak
              </small>
              <strong>7 days</strong>
              <div className="hp-bars">
                {Array.from({ length: 7 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
            </article>
          </div>
        </>
      );
  }
}

export function PhoneMockup() {
  const [index, setIndex] = useState(1);
  const [automatic, setAutomatic] = useState(true);
  const [visible, setVisible] = useState(false);
  const [motion, setMotion] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  function go(next: number) {
    setAutomatic(false);
    setIndex((next + views.length) % views.length);
  }
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setMotion(root.hasAttribute('data-bm-enabled') && !document.hidden);
    const pref = new MutationObserver(sync);
    pref.observe(root, { attributes: true, attributeFilter: ['data-bm-enabled'] });
    document.addEventListener('visibilitychange', sync);
    sync();
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.2 })
        : null;
    if (ref.current) observer?.observe(ref.current);
    return () => {
      observer?.disconnect();
      pref.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  useEffect(() => {
    if (!visible || !automatic || !motion) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % views.length), 9600);
    return () => clearInterval(timer);
  }, [visible, automatic, motion]);
  return (
    <div
      className="hp-tour"
      ref={ref}
      data-motion-skip=""
      dir="ltr"
      role="region"
      aria-label="Boardly sample screens"
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          go(index + (e.key === 'ArrowRight' ? 1 : -1));
        }
      }}
    >
      <div
        className="hp-shell"
        onFocus={() => setAutomatic(false)}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchCancel={() => {
          touch.current = null;
        }}
        onTouchEnd={(e) => {
          const start = touch.current;
          touch.current = null;
          if (!start) return;
          const t = e.changedTouches[0],
            dx = t.clientX - start.x;
          if (Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(t.clientY - start.y) * 1.4)
            go(index + (dx < 0 ? 1 : -1));
        }}
      >
        <i className="hp-key" />
        <i className="hp-key" />
        <i className="hp-key" />
        <div className="hp-glass">
          <div className="hp-status" aria-hidden="true">
            9:41
            <i />
            <Signal />
            <Wifi />
            <BatteryFull />
          </div>
          <div className="hp-brand" aria-hidden="true">
            <Logo compact height="6cqi" />
            <Bell />
            <Moon />
            <span>A</span>
            <Menu />
          </div>
          <div key={index} className="hp-page" aria-live={automatic ? 'off' : 'polite'}>
            <Preview index={index} />
          </div>
          <div className="hp-dock" role="group" aria-label="Choose a preview">
            {views.map(({ name, icon: Icon }, i) => (
              <button key={name} type="button" aria-pressed={index === i} onClick={() => go(i)}>
                <Icon />
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="hp-controls">
        <button type="button" aria-label="Previous preview" onClick={() => go(index - 1)}>
          <ChevronLeft />
        </button>
        <Link to={views[index].to}>
          Explore {views[index].name} <ArrowRight />
        </Link>
        <button type="button" aria-label="Next preview" onClick={() => go(index + 1)}>
          <ChevronRight />
        </button>
        {motion && (
          <button
            type="button"
            aria-label={automatic ? 'Pause tour' : 'Play tour'}
            onClick={() => setAutomatic((a) => !a)}
          >
            {automatic ? <Pause /> : <Play />}
          </button>
        )}
      </div>
      <small>Sample dashboard · Swipe or tap to explore</small>
    </div>
  );
}
export default PhoneMockup;
