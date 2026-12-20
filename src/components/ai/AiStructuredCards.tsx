import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  getMentorConfig,
  isRawJsonArtifactLine,
  looksLikeRawJsonText,
  normalizeVisualSubject,
  parseStoredPhysicsScene,
  parseStructuredAiMessage,
  sanitizeTutorSvg,
  validateAndCompileDiagram,
  type AiMentorId,
} from '@/utils/aiMentorsLogic';
import { AiLatexText } from './AiLatexText';
import { AishaPhysicsWhiteboard } from './AishaPhysicsWhiteboard';

export interface AiStructuredCardProps {
  rawText: string;
  msgId: string;
  chatId: string;
  uid: string | null;
  mentorId: AiMentorId;
  onRedirectMentor: (targetMentor: AiMentorId, originalQuestion: string) => void;
  onExplainSimplerWithHamza: (topicOrQuestion: string) => void;
  onRegenerateDiagram?: () => void;
  isRegenerating?: boolean;
}

/* ── 0. NOOR: DOUBT SOLVER ── */
const DoubtCard: React.FC<{ data: any }> = ({ data }) => {
  const steps: string[] = Array.isArray(data.steps) ? data.steps : [];
  return (
    <div className="bai-db">
      {data.answer && (
        <div className="bai-ans">
          <AiLatexText text={String(data.answer)} />
        </div>
      )}
      {steps.map((step, i) => (
        <div key={i} className="bai-st">
          <i>{i + 1}</i>
          <span>
            <AiLatexText text={String(step)} />
          </span>
        </div>
      ))}
      {data.note && (
        <p style={{ marginTop: 8, color: 'var(--mut)', fontSize: 14 }}>
          <AiLatexText text={String(data.note)} />
        </p>
      )}
    </div>
  );
};

/* ── 1. ZAIN: MCQ COACH ── */
interface McqQuestion {
  q: string;
  options: string[];
  answer: number;
  why: string;
  topic?: string;
}

const McqCoachCard: React.FC<{
  data: any;
  onExplainSimpler: (qText: string) => void;
}> = ({ data, onExplainSimpler }) => {
  const questions: McqQuestion[] = Array.isArray(data.questions) ? data.questions : [];
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const quizRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (index > 0 && !finished) quizRef.current?.scrollIntoView({ block: 'nearest' });
  }, [index, finished]);
  const [missedTopics, setMissedTopics] = useState<string[]>([]);

  if (!questions.length) {
    return <p>No quiz questions were generated. Try asking again with a chapter name.</p>;
  }

  if (finished) {
    const verdict =
      score === questions.length
        ? 'Perfect. You’re exam ready on this topic.'
        : score >= Math.ceil(questions.length * 0.65)
          ? 'Good work. Review the ones you missed below.'
          : 'Let’s revise the core concept and retry.';
    const uniqueMissed = [...new Set(missedTopics.filter(Boolean))];
    return (
      <div className="bai-mq">
        <div className="bai-mqh">
          <span className="bai-tag">MCQ Coach</span>
          <b>
            Score {score}/{questions.length}
          </b>
        </div>
        <p className="bai-mqq">{verdict}</p>
        {uniqueMissed.length > 0 && (
          <div className="bai-missed">
            <strong>Topics to revise</strong>
            {uniqueMissed.join(' · ')}
          </div>
        )}
        <div className="bai-mr">
          <button
            type="button"
            onClick={() => {
              setIndex(0);
              setSelected(null);
              setScore(0);
              setFinished(false);
              setMissedTopics([]);
            }}
          >
            Try again
          </button>
          {uniqueMissed.length > 0 && (
            <button
              type="button"
              className="gh"
              onClick={() =>
                onExplainSimpler(`Explain the concept of ${uniqueMissed[0]} simply.`)
              }
            >
              Revise with Hamza
            </button>
          )}
        </div>
      </div>
    );
  }

  const current = questions[index] || questions[0];
  const isCorrect = selected === current.answer;
  const progressPct = ((index + (selected !== null ? 1 : 0)) / questions.length) * 100;

  const handlePick = (optIdx: number) => {
    if (selected !== null) return;
    setSelected(optIdx);
    if (optIdx === current.answer) {
      setScore((s) => s + 1);
    } else {
      setMissedTopics((prev) => [...prev, current.topic || data.topic || `Question ${index + 1}`]);
    }
  };

  const handleNext = () => {
    if (index < questions.length - 1) {
      setIndex((i) => i + 1);
      setSelected(null);
    } else {
      setFinished(true);
    }
  };

  return (
    <div className="bai-mq" ref={quizRef}>
      <div className="bai-mqh" aria-live="polite" aria-atomic="true">
        <span>
          Question {index + 1} of {questions.length}
        </span>
        <i className="bai-mqp">
          <u style={{ width: `${progressPct}%` }} />
        </i>
      </div>
      <div className="bai-mqq">
        <AiLatexText text={current.q} />
      </div>
      {current.options.map((opt, j) => {
        let cls = 'bai-mo';
        if (selected !== null) {
          if (j === current.answer) cls += ' ok';
          else if (j === selected) cls += ' no';
          else cls += ' dim';
        }
        return (
          <button
            key={j}
            type="button"
            className={cls}
            onClick={() => handlePick(j)}
            disabled={selected !== null}
          >
            <b>{'ABCD'[j] || String(j + 1)}</b>
            <span>
              <AiLatexText text={opt} />
            </span>
          </button>
        );
      })}
      {selected !== null && (
        <>
          <div className={`bai-mw ${isCorrect ? 'ok' : 'no'}`}>
            <b>{isCorrect ? 'Correct ✓' : 'Not quite ✗'}</b>
            <AiLatexText text={current.why} />
          </div>
          <div className="bai-mr">
            <button type="button" onClick={handleNext}>
              {index === questions.length - 1 ? 'See score' : 'Next question'}
            </button>
            <button
              type="button"
              className="gh"
              onClick={() =>
                onExplainSimpler(
                  `Explain this concept simply: ${current.q} (Topic: ${current.topic || data.topic || 'this topic'})`
                )
              }
            >
              Explain simpler
            </button>
          </div>
        </>
      )}
    </div>
  );
};

/* ── 2. SEHAR: STUDY PLANNER ── */
const StudyPlanCard: React.FC<{
  data: any;
  storageKey: string;
}> = ({ data, storageKey }) => {
  const days: Array<{ day: string; task: string; duration: string }> = Array.isArray(data.days)
    ? data.days
    : [];

  const [doneIndices, setDoneIndices] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : [];
    } catch {
      return [];
    }
  });

  const toggleDay = (idx: number) => {
    setDoneIndices((prev) => {
      const next = prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx];
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  if (days.length === 0 && data.question) {
    return (
      <div className="bai-pn">
        <div className="bai-mqh">
          <span className="bai-tag">{data.title || 'Study Planner'}</span>
        </div>
        <p className="bai-mqq">
          <AiLatexText text={String(data.question)} />
        </p>
      </div>
    );
  }

  const pct = days.length > 0 ? (doneIndices.length / days.length) * 100 : 0;

  return (
    <div className="bai-pn">
      <div className="bai-mqh">
        <span className="bai-tag">{data.title || 'Study Plan'}</span>
        <b>
          {doneIndices.length}/{days.length} done
        </b>
      </div>
      <i className="bai-mqp">
        <u style={{ width: `${pct}%` }} />
      </i>
      {data.subtitle && (
        <p style={{ fontSize: 13.5, color: 'var(--mut)', marginBottom: 8 }}>
          <AiLatexText text={String(data.subtitle)} />
        </p>
      )}
      {days.map((row, idx) => {
        const checked = doneIndices.includes(idx);
        return (
          <button
            key={idx}
            type="button"
            className={`bai-pd${checked ? ' on' : ''}`}
            onClick={() => toggleDay(idx)}
            aria-pressed={checked}
          >
            <span className="bai-ck">{checked ? '✓' : ''}</span>
            <div>
              <b>{row.day}</b>
              <small>
                <AiLatexText text={row.task} />
              </small>
            </div>
            <em>{row.duration}</em>
          </button>
        );
      })}
    </div>
  );
};

/* ── 3. HAMZA: CONCEPT TEACHER ── */
const ConceptTeacherCard: React.FC<{ data: any }> = ({ data }) => {
  const points: string[] = Array.isArray(data.points) ? data.points : [];
  return (
    <div className="bai-cc">
      <span className="bai-tag">Concept · {data.topic || 'Core idea'}</span>
      <p className="bai-mqq">
        Big idea: <AiLatexText text={String(data.bigIdea || '')} />
      </p>
      {data.analogy && (
        <div className="bai-cb">
          <b>Think of it like…</b>
          <AiLatexText text={String(data.analogy)} />
        </div>
      )}
      {points.map((pt, i) => (
        <div key={i} className="bai-cl">
          <i>{i + 1}</i>
          <span>
            <AiLatexText text={String(pt)} />
          </span>
        </div>
      ))}
      {data.commonMistake && (
        <div className="bai-cb wr">
          <b>Common mistake</b>
          <AiLatexText text={String(data.commonMistake)} />
        </div>
      )}
      {data.checkQuestion && (
        <details className="bai-ck2">
          <summary>
            Check yourself: <AiLatexText text={String(data.checkQuestion)} />
          </summary>
          <div className="bai-ck2-ans">
            <AiLatexText text={String(data.checkAnswer || '')} />
          </div>
        </details>
      )}
    </div>
  );
};

/* ── 4. MAHNOOR: ADMISSIONS GUIDE ── */
const AdmissionsGuideCard: React.FC<{ data: any }> = ({ data }) => {
  const calc = data.calculator;
  const wM = Number(calc?.weights?.matric ?? 10);
  const wF = Number(calc?.weights?.fsc ?? 40);
  const wT = Number(calc?.weights?.test ?? 50);
  const totalW = wM + wF + wT || 100;

  const [matric, setMatric] = useState<string>(String(calc?.defaults?.matric ?? 85));
  const [fsc, setFsc] = useState<string>(String(calc?.defaults?.fsc ?? 80));
  const [testScore, setTestScore] = useState<string>(String(calc?.defaults?.test ?? 70));

  const aggregate = useMemo(() => {
    const m = Math.max(0, Math.min(100, Number(matric) || 0));
    const f = Math.max(0, Math.min(100, Number(fsc) || 0));
    const t = Math.max(0, Math.min(100, Number(testScore) || 0));
    return ((m * wM + f * wF + t * wT) / totalW).toFixed(1);
  }, [matric, fsc, testScore, wM, wF, wT, totalW]);

  const steps: string[] = Array.isArray(data.steps) ? data.steps : [];

  return (
    <div className="bai-am">
      <div className="bai-mqh">
        <span className="bai-tag">Admissions · {data.title || 'Guide'}</span>
      </div>
      {data.summary && (
        <p style={{ marginBottom: 10 }}>
          <AiLatexText text={String(data.summary)} />
        </p>
      )}
      {calc && (
        <>
          <p className="bai-mqq">
            {calc.label || 'Merit calculator'}
            <small>{calc.note || 'Always confirm current-year weights on the university’s official page.'}</small>
          </p>
          <div className="bai-mg3">
            <label>
              Matric %
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                value={matric}
                onChange={(e) => setMatric(e.target.value)}
              />
            </label>
            <label>
              FSc %
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                value={fsc}
                onChange={(e) => setFsc(e.target.value)}
              />
            </label>
            <label>
              Test %
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                value={testScore}
                onChange={(e) => setTestScore(e.target.value)}
              />
            </label>
          </div>
          <div className="bai-mw ok">
            <b>Aggregate {aggregate}%</b>
            {calc.formulaLabel || `${wM}% Matric + ${wF}% FSc + ${wT}% entry test`}
          </div>
        </>
      )}
      {steps.map((step, i) => (
        <div key={i} className="bai-cl">
          <i>{i + 1}</i>
          <span>
            <AiLatexText text={String(step)} />
          </span>
        </div>
      ))}
      {data.source && (
        <div className="bai-src">
          <strong>Source:</strong> {String(data.source)}
        </div>
      )}
    </div>
  );
};

/* ── 5. AISHA: VISUAL TUTOR (ALL SUBJECTS) ── */
const VisualTutorCard: React.FC<{
  data: any;
  onRegenerateDiagram?: () => void;
  isRegenerating?: boolean;
}> = ({ data, onRegenerateDiagram, isRegenerating = false }) => {
  const svgHostRef = useRef<HTMLDivElement | null>(null);

  const diagramRender = useMemo(() => {
    if (data.diagram && typeof data.diagram === 'object' && !Array.isArray(data.diagram)) {
      const compiled = validateAndCompileDiagram({
        ...data.diagram,
        title: data.diagram.title || data.title,
      });
      if (compiled.valid && compiled.svg) {
        return { svg: compiled.svg, isCompiledEngine: true, error: null as string | null };
      }
      return {
        svg: null,
        isCompiledEngine: false,
        error: compiled.error || 'Diagram failed validation.',
      };
    }
    if (typeof data.svg === 'string' && data.svg.trim()) {
      const res = sanitizeTutorSvg(data.svg);
      if (res.valid && res.svg) {
        return { svg: res.svg, isCompiledEngine: false, error: null as string | null };
      }
      return {
        svg: null,
        isCompiledEngine: false,
        error: res.error || 'Diagram failed validation.',
      };
    }
    return {
      svg: null,
      isCompiledEngine: false,
      error: data.diagramFallbackNote ? String(data.diagramFallbackNote) : null,
    };
  }, [data.diagram, data.svg, data.title, data.diagramFallbackNote]);

  const safeSvg = diagramRender.svg;

  useLayoutEffect(() => {
    const host = svgHostRef.current;
    if (!host || !safeSvg) return;
    const svg = host.querySelector('svg');
    if (!svg) return;

    svg.removeAttribute('width');
    svg.removeAttribute('height');
    if (!svg.getAttribute('preserveAspectRatio')) {
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }

    // Compiled 800x600 engine diagrams already guarantee padded bounds & collision-free layout
    if (diagramRender.isCompiledEngine) {
      return;
    }

    // Legacy raw SVG safety fit: expand viewBox if legacy labels/shapes overflow
    const fitViewBox = () => {
      try {
        const bbox = svg.getBBox();
        if (
          !bbox ||
          !Number.isFinite(bbox.width) ||
          !Number.isFinite(bbox.height) ||
          bbox.width <= 0 ||
          bbox.height <= 0
        ) {
          return;
        }
        const vbRaw = (svg.getAttribute('viewBox') || '0 0 800 600')
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const hasValidVb =
          vbRaw.length === 4 &&
          vbRaw.every((n) => Number.isFinite(n)) &&
          vbRaw[2] > 0 &&
          vbRaw[3] > 0;
        const vbX = hasValidVb ? vbRaw[0] : 0;
        const vbY = hasValidVb ? vbRaw[1] : 0;
        const vbW = hasValidVb ? vbRaw[2] : 800;
        const vbH = hasValidVb ? vbRaw[3] : 600;

        const pad = 16;
        const contentMinX = bbox.x - pad;
        const contentMinY = bbox.y - pad;
        const contentMaxX = bbox.x + bbox.width + pad;
        const contentMaxY = bbox.y + bbox.height + pad;

        const overflows =
          contentMinX < vbX ||
          contentMinY < vbY ||
          contentMaxX > vbX + vbW ||
          contentMaxY > vbY + vbH;

        if (overflows) {
          const nextMinX = Math.min(vbX, contentMinX);
          const nextMinY = Math.min(vbY, contentMinY);
          const nextMaxX = Math.max(vbX + vbW, contentMaxX);
          const nextMaxY = Math.max(vbY + vbH, contentMaxY);
          const nextW = Math.max(120, Math.ceil(nextMaxX - nextMinX));
          const nextH = Math.max(90, Math.ceil(nextMaxY - nextMinY));
          svg.setAttribute(
            'viewBox',
            `${Math.floor(nextMinX)} ${Math.floor(nextMinY)} ${nextW} ${nextH}`
          );
        }
      } catch {
        // Ignore getBBox errors on hidden/unmounted SVG nodes
      }
    };

    fitViewBox();
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) fitViewBox();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [safeSvg, diagramRender.isCompiledEngine]);

  const legend: Array<{ label: string; color: string }> = Array.isArray(data.legend)
    ? data.legend
    : [];
  const steps: string[] = Array.isArray(data.steps)
    ? data.steps
        .map((s: unknown) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s: string) => Boolean(s) && !isRawJsonArtifactLine(s))
    : [];
  const safeAnswer =
    typeof data.answer === 'string' && !isRawJsonArtifactLine(data.answer)
      ? data.answer.trim()
      : '';
  const displaySubject = normalizeVisualSubject(data.subject);

  return (
    <div className="bai-vz">
      <span className="bai-tag">
        {displaySubject ? `${displaySubject} · ` : ''}
        {data.title || 'Visual Tutor'}
      </span>
      {safeSvg ? (
        <div
          ref={svgHostRef}
          className="bai-dg-wrap"
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
      ) : (
        <div className="bai-dg-fallback" role="status">
          <b>Diagram unavailable</b>
          <p>
            {data.diagramFallbackNote
              ? String(data.diagramFallbackNote)
              : 'This diagram did not pass layout checks, so it was hidden instead of rendering broken.'}
          </p>
          {onRegenerateDiagram && (
            <button
              type="button"
              className="bai-regen-btn"
              onClick={onRegenerateDiagram}
              disabled={isRegenerating}
              aria-busy={isRegenerating}
            >
              {isRegenerating ? 'Regenerating diagram…' : 'Regenerate diagram'}
            </button>
          )}
        </div>
      )}
      {legend.length > 0 && (
        <div className="bai-lg">
          {legend.map((item, i) => (
            <span key={i} style={{ '--c': item.color } as React.CSSProperties}>
              {item.label}
            </span>
          ))}
        </div>
      )}
      {steps.length > 0 && <p className="bai-mqq">Derivation</p>}
      {steps.map((s, i) => (
        <div key={i} className="bai-st" style={{ '--n': i } as React.CSSProperties}>
          <i>{i + 1}</i>
          <span>
            <AiLatexText text={s} markdown />
          </span>
        </div>
      ))}
      {safeAnswer && (
        <div className="bai-ans" style={{ marginTop: 10 }}>
          <AiLatexText text={safeAnswer} markdown />
        </div>
      )}
    </div>
  );
};

/* ── SCOPE GUARD REDIRECT CARD ── */
const ScopeRedirectCard: React.FC<{
  data: any;
  onRedirect: (targetMentor: AiMentorId, originalQuestion: string) => void;
}> = ({ data, onRedirect }) => {
  const targetId = Math.max(0, Math.min(5, Number(data.targetMentor) || 0)) as AiMentorId;
  const target = getMentorConfig(targetId);

  return (
    <div className="bai-rd">
      <p>
        {data.message ||
          `For this, ask ${target.name}, your ${target.role}.`}
      </p>
      <button
        type="button"
        style={{ background: target.accent }}
        onClick={() => onRedirect(targetId, String(data.originalQuestion || ''))}
      >
        Ask {target.name}
      </button>
    </div>
  );
};

export const AiStructuredCard: React.FC<AiStructuredCardProps> = React.memo(
  ({
    rawText,
    msgId,
    chatId,
    uid,
    onRedirectMentor,
    onExplainSimplerWithHamza,
    onRegenerateDiagram,
    isRegenerating = false,
  }) => {
    const structured = useMemo(() => parseStructuredAiMessage(rawText), [rawText]);

    // Legacy Aisha physics whiteboard scenes stored in older Firestore history
    const legacyScene = useMemo(() => {
      if (structured) return null;
      return parseStoredPhysicsScene(rawText);
    }, [structured, rawText]);

    if (structured) {
      switch (structured.type) {
        case 'doubt':
          return <DoubtCard data={structured} />;
        case 'mcq':
          return (
            <McqCoachCard
              data={structured}
              onExplainSimpler={onExplainSimplerWithHamza}
            />
          );
        case 'plan':
          return (
            <StudyPlanCard
              data={structured}
              storageKey={`boardly_ai_plan_${uid || 'anon'}_${chatId}_${msgId}`}
            />
          );
        case 'concept':
          return <ConceptTeacherCard data={structured} />;
        case 'admission':
          return <AdmissionsGuideCard data={structured} />;
        case 'visual':
          return (
            <VisualTutorCard
              data={structured}
              onRegenerateDiagram={onRegenerateDiagram}
              isRegenerating={isRegenerating}
            />
          );
        case 'redirect':
          return <ScopeRedirectCard data={structured} onRedirect={onRedirectMentor} />;
        default:
          break;
      }
    }

    if (legacyScene) {
      return <AishaPhysicsWhiteboard scene={legacyScene} accentColor="#0891b2" />;
    }

    // NEVER render raw/truncated JSON to the user even if loaded from older history
    if (looksLikeRawJsonText(rawText)) {
      return (
        <VisualTutorCard
          data={{
            type: 'visual',
            title: 'Visual Tutor',
            diagramFallbackNote:
              'This response could not be formatted cleanly. Tap Regenerate diagram to try again.',
            legend: [],
            steps: [],
            answer: '',
          }}
          onRegenerateDiagram={onRegenerateDiagram}
          isRegenerating={isRegenerating}
        />
      );
    }

    // Legacy plain-text Firestore messages render cleanly with zero-flash KaTeX & markdown
    return (
      <div style={{ overflowWrap: 'anywhere' }}>
        <AiLatexText text={rawText} markdown />
      </div>
    );
  }
);

AiStructuredCard.displayName = 'AiStructuredCard';
