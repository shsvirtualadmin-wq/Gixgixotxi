import React, { useCallback, useEffect, useRef } from 'react';
import {
  AI_DEPTHS,
  getDepthBaseCostForMentor,
  type AiDepthId,
  type AiMentorId,
} from '@/utils/aiMentorsLogic';
import { BaiIcon } from './AiIcons';

const GA = [165, 115, 65, 15];
const MINA = 15;
const TICKS = Array.from({ length: 31 }, (_, i) => 165 - i * 5);

function pt(angleDeg: number, radius: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [150 + radius * Math.cos(rad), 150 - radius * Math.sin(rad)];
}

export interface AiSpeedometerSheetProps {
  open: boolean;
  selectedDepth: AiDepthId;
  mentorId: AiMentorId;
  deepMaxUnlocked: boolean;
  onSelectDepth: (depth: AiDepthId) => void;
  onLockedDepth: (label: string) => void;
  onClose: () => void;
}

export const AiSpeedometerSheet: React.FC<AiSpeedometerSheetProps> = ({
  open,
  selectedDepth,
  mentorId,
  deepMaxUnlocked,
  onSelectDepth,
  onLockedDepth,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const needleRef = useRef<SVGGElement | null>(null);
  const arcFillRef = useRef<SVGPathElement | null>(null);
  const sparkGroupRef = useRef<SVGGElement | null>(null);
  const ticksRef = useRef<(SVGLineElement | null)[]>([]);
  const draggingRef = useRef(false);

  const animStateRef = useRef({
    X: GA[selectedDepth],
    V: 0,
    TG: GA[selectedDepth],
    lastT: 0,
    raf: 0,
    depth: selectedDepth,
    sparks: [] as Array<{
      el: SVGCircleElement;
      x: number;
      y: number;
      vx: number;
      vy: number;
      life: number;
      r: number;
    }>,
  });

  const spawnBurst = useCallback((count: number, depthIdx: number) => {
    const group = sparkGroupRef.current;
    if (!group) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const st = animStateRef.current;
    const [x, y] = pt(st.X, 92);
    const palette = ['#ffd24a', '#ff8a3d', '#ff3b30', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 40 + Math.random() * (60 + depthIdx * 40);
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('fill', palette[i % palette.length]);
      group.appendChild(circle);
      st.sparks.push({
        el: circle,
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 20,
        life: 1,
        r: 1.5 + Math.random() * 2,
      });
    }
  }, []);

  // Keep target angle synced with selectedDepth
  useEffect(() => {
    const st = animStateRef.current;
    const prev = st.depth;
    st.depth = selectedDepth;
    st.TG = GA[selectedDepth];
    if (open && selectedDepth > prev) {
      st.V -= 60 * (selectedDepth - prev);
      spawnBurst(8 + selectedDepth * 4, selectedDepth);
    }
    if (open && navigator.vibrate) {
      try {
        navigator.vibrate(selectedDepth === 3 ? [18, 30, 18] : 12);
      } catch {
        // ignore
      }
    }
  }, [selectedDepth, open, spawnBurst]);

  // Run physics animation loop while sheet is open
  useEffect(() => {
    const st = animStateRef.current;
    if (!open) {
      if (st.raf) {
        cancelAnimationFrame(st.raf);
        st.raf = 0;
      }
      st.sparks.forEach((s) => s.el.remove());
      st.sparks = [];
      return;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let sweepTimer: number | null = null;
    if (reducedMotion) {
      st.X = GA[selectedDepth];
      st.TG = GA[selectedDepth];
      st.V = 0;
    } else {
      st.X = 165;
      st.V = 0;
      st.TG = MINA;
      sweepTimer = window.setTimeout(() => {
        st.TG = GA[st.depth];
        spawnBurst(14, st.depth);
      }, 650);
    }

    st.lastT = performance.now();

    const frame = (t: number) => {
      const dt = Math.min((t - st.lastT) / 1000 || 0.016, 0.033);
      st.lastT = t;
      const k = st.depth;
      const F = 180;
      const Dm = 9;

      if (reducedMotion) {
        st.X = st.TG;
        st.V = 0;
      } else {
        st.V += ((st.TG - st.X) * F - st.V * Dm) * dt;
        st.X += st.V * dt;
      }

      const jitter = reducedMotion
        ? 0
        : k === 3
          ? Math.sin(t / 38) * 1.3 + Math.sin(t / 71) * 0.9
          : k === 2
            ? Math.sin(t / 55) * 0.5
            : 0;
      const angle = st.X + jitter;

      if (needleRef.current) {
        needleRef.current.style.transform = `rotate(${-angle}deg)`;
        needleRef.current.style.filter = `drop-shadow(0 0 ${2 + k * 3}px color-mix(in_srgb,var(--bodi-accent)_80%,transparent))`;
      }
      if (arcFillRef.current) {
        const pct = Math.max(0, Math.min(100, ((165 - st.X) / 150) * 100));
        arcFillRef.current.setAttribute('stroke-dasharray', `${pct} 200`);
        arcFillRef.current.style.filter = `drop-shadow(0 0 ${3 + k * 5}px rgba(215,25,33,${0.25 + k * 0.2}))`;
      }

      ticksRef.current.forEach((line, i) => {
        if (!line) return;
        const lit = TICKS[i] >= st.X - 1;
        const stroke = lit ? (k >= 2 ? 'var(--bodi-accent)' : '#f97316') : 'var(--line)';
        if (line.getAttribute('stroke') !== stroke) {
          line.setAttribute('stroke', stroke);
        }
      });

      if (!reducedMotion && k === 3 && Math.random() < 0.55) {
        spawnBurst(1, 3);
      }

      if (st.sparks.length > 0) {
        st.sparks = st.sparks.filter((q) => {
          q.life -= dt * 1.6;
          q.x += q.vx * dt;
          q.y += q.vy * dt;
          q.vy += 90 * dt;
          if (q.life <= 0) {
            q.el.remove();
            return false;
          }
          q.el.setAttribute('cx', String(q.x));
          q.el.setAttribute('cy', String(q.y));
          q.el.setAttribute('r', String(Math.max(0.2, q.r * q.life)));
          q.el.setAttribute('opacity', String(q.life));
          return true;
        });
      }

      st.raf = requestAnimationFrame(frame);
    };

    st.raf = requestAnimationFrame(frame);
    return () => {
      if (sweepTimer !== null) window.clearTimeout(sweepTimer);
      if (st.raf) {
        cancelAnimationFrame(st.raf);
        st.raf = 0;
      }
      st.sparks.forEach((s) => s.el.remove());
      st.sparks = [];
    };
  }, [open, selectedDepth, spawnBurst]);

  const tryPickDepth = useCallback(
    (idx: AiDepthId) => {
      const cfg = AI_DEPTHS[idx];
      if (!cfg) return;
      if (!cfg.freeAllowed && !deepMaxUnlocked) {
        onLockedDepth(cfg.label);
        return;
      }
      if (idx !== selectedDepth) {
        onSelectDepth(idx);
      }
    },
    [deepMaxUnlocked, onLockedDepth, onSelectDepth, selectedDepth]
  );

  const aimPointer = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const svg = svgRef.current;
      if (!svg) return;
      const r = svg.getBoundingClientRect();
      const s = r.width / 300;
      const x = e.clientX - (r.left + 150 * s);
      const y = r.top + 150 * s - e.clientY;
      let a = (Math.atan2(y, x) * 180) / Math.PI;
      if (a < 0) a = a < -90 ? 180 : 0;
      let best = 0;
      let bestDist = 999;
      GA.forEach((g, i) => {
        const dist = Math.abs(g - a);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      });
      tryPickDepth(best as AiDepthId);
    },
    [tryPickDepth]
  );

  const currentCfg = AI_DEPTHS[selectedDepth] || AI_DEPTHS[1];
  const currentBaseCost = getDepthBaseCostForMentor(mentorId, selectedDepth);
  const metrics = [
    { label: 'Speed', val: currentCfg.speed },
    { label: 'Detail', val: currentCfg.detail },
    { label: 'Accuracy', val: currentCfg.accuracy },
  ];

  const arcPath = 'M43.7 121.5A110 110 0 0 1 256.3 121.5';

  return (
    <div
      className={`bai-ov${open ? ' on' : ''}`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Think harder answer depth"
    >
      <div className="bai-sh" onClick={(e) => e.stopPropagation()}>
        <div className="bai-grip" />
        <div className="bai-sht">
          <div style={{ flex: 1 }}>
            <h3 className="bai-d" style={{ textAlign: 'left', fontSize: 26 }}>
              Think harder
            </h3>
            <div style={{ color: 'var(--mut)', fontSize: 14 }}>
              Drag the needle or pick an answer depth
            </div>
          </div>
          <button
            type="button"
            className="bai-rb"
            onClick={onClose}
            aria-label="Close depth selector"
          >
            <BaiIcon name="x" />
          </button>
        </div>

        <div className="bai-gz">
          <svg
            ref={svgRef}
            viewBox="0 0 300 175"
            aria-label="Answer depth gauge"
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              aimPointer(e);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) aimPointer(e);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
          >
            <defs>
              <linearGradient id="bai-gg" x1="0" x2="1">
                <stop offset="0" stopColor="#ff8a3d" />
                <stop offset="0.5" stopColor="#f97316" />
                <stop offset="1" stopColor="var(--bodi-accent)" />
              </linearGradient>
            </defs>
            <path
              d={arcPath}
              fill="none"
              stroke="var(--line)"
              strokeWidth="24"
              strokeLinecap="round"
              pathLength={100}
            />
            <path
              ref={arcFillRef}
              d={arcPath}
              fill="none"
              stroke="url(#bai-gg)"
              strokeWidth="24"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="0 200"
            />
            {TICKS.map((a, i) => {
              const len = i % 10 === 0 ? 16 : i % 5 === 0 ? 12 : 7;
              const [x1, y1] = pt(a, 84);
              const [x2, y2] = pt(a, 84 - len);
              return (
                <line
                  key={i}
                  ref={(el) => {
                    ticksRef.current[i] = el;
                  }}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--line)"
                  strokeWidth={i % 5 === 0 ? 3 : 2}
                  strokeLinecap="round"
                />
              );
            })}
            {GA.map((a, i) => {
              const [x, y] = pt(a, 110);
              return (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r={i === selectedDepth ? 8 : 5}
                  fill={i <= selectedDepth ? 'var(--bodi-accent)' : 'var(--mut)'}
                />
              );
            })}
            <g ref={sparkGroupRef} />
            <g
              ref={needleRef}
              style={{ transformOrigin: '150px 150px', transformBox: 'view-box' }}
            >
              <line
                x1="150"
                y1="150"
                x2="238"
                y2="150"
                stroke="var(--red)"
                strokeWidth="6"
                strokeLinecap="round"
              />
              <circle cx="242" cy="150" r="9" fill="var(--red)" />
              <circle cx="242" cy="150" r="3.5" fill="#fff" />
            </g>
            <circle cx="150" cy="150" r="13" fill="var(--card)" stroke="var(--red)" strokeWidth="7" />
          </svg>
        </div>

        <div className="bai-gl" key={selectedDepth}>
          <span className="bai-d">{currentCfg.label}</span>
          <span className="bai-cp">
            {currentBaseCost} {currentBaseCost === 1 ? 'credit' : 'credits'} base
          </span>
          <p>{currentCfg.subtitle}</p>
        </div>

        <div className="bai-pk">
          {AI_DEPTHS.map((d) => {
            const isLocked = !d.freeAllowed && !deepMaxUnlocked;
            const cr = getDepthBaseCostForMentor(mentorId, d.id);
            return (
              <button
                key={d.id}
                type="button"
                className={`${d.id === selectedDepth ? 'on' : ''}${isLocked ? ' locked' : ''}`.trim()}
                onClick={() => tryPickDepth(d.id)}
              >
                <span>{d.label}</span>
                <small>{isLocked ? 'Plus' : `${cr} cr`}</small>
              </button>
            );
          })}
        </div>

        <div className="bai-mt">
          {metrics.map((m) => (
            <div key={m.label}>
              <span>{m.label}</span>
              <i style={{ '--w': `${m.val}%` } as React.CSSProperties} />
              <em>{m.val}%</em>
            </div>
          ))}
        </div>

        <button type="button" className="bai-cta" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
};
