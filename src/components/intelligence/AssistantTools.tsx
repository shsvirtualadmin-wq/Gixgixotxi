import { Link } from 'react-router-dom';
import { parseCoefficient, solveLinearEquation } from '@/lib/boardlyIntelligence/algebra';
import { searchBoardlyHelp } from '@/lib/boardlyIntelligence/knowledge';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ATTACHMENT_LIMIT, cleanSourceText, CODE_LANGUAGES, DEFAULT_DIAGRAM, graphEquation, graphValue,
  MAX_SOURCE_CHARS, MAX_TOOL_CODE_CHARS, parseDiagramAnswer, tokenizeCode,
  type CodeLanguage, type Diagram, type SourceAttachment,
} from '@/lib/boardlyIntelligence/assistantTools';
import { buildSourceContext } from '@/lib/boardlyIntelligence/assistantTools';
import type { AssistantId } from '@/lib/boardlyIntelligence/assistants';

export interface AssistantToolsProps {
  assistantId: AssistantId;
  onContext: (context: string | null, sourceMarkers?: readonly string[]) => void;
  answer?: string;
}
const toolButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-55';
const toolField = 'min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]';
const panel = 'rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 text-[var(--text)]';

const diagramNames: Record<Diagram['kind'], string> = {
  graph: 'Function graph',
  forces: 'Forces on an object',
  cell: 'Plant cell overview',
  water: 'Water molecule',
  flow: 'Scientific method',
};
function DiagramDrawing({ diagram, zoom, svgRef }: { diagram: Diagram; zoom: number; svgRef: React.RefObject<SVGSVGElement> }) {
  const clipId = useId().replace(/:/g, '');
  const label = diagramNames[diagram.kind];
  return (
    <svg ref={svgRef} width="720" height="440" viewBox="0 0 720 440" role="img" aria-label={label}
      xmlns="http://www.w3.org/2000/svg" className="block w-full rounded-lg bg-[#f5f7ff]" lang="en">
      <title>{label}</title>
      <rect width="720" height="440" fill="#f5f7ff" />
      <g fill="#15234d" fontFamily="system-ui, sans-serif" fontSize="17">
        <text x="28" y="36" fontSize="21" fontWeight="700">{label}</text>
        {diagram.kind === 'graph' && (() => {
          const range = 10 / zoom;
          const step = zoom >= 1.5 ? 1 : 2;
          const marks = Array.from({ length: Math.floor(range / step) * 2 + 1 }, (_, index) => (index - Math.floor(range / step)) * step);
          const X = (x: number) => 360 + 148 * x / range;
          const Y = (y: number) => 230 - 148 * y / range;
          const points = Array.from({ length: 241 }, (_, i) => {
            const x = -range + (2 * range * i / 240);
            return `${X(x).toFixed(2)},${Y(graphValue(diagram, x)).toFixed(2)}`;
          }).join(' ');
          return <>
            <defs><clipPath id={clipId}><rect x="212" y="82" width="296" height="296" /></clipPath></defs>
            {marks.map((n) => <g key={n} stroke="#d1d9f0" strokeWidth="1">
              <path d={`M${X(n)} 82V378 M212 ${Y(n)}H508`} />
              {n !== 0 && <>
                <text stroke="none" x={X(n)} y="250" textAnchor="middle" fontSize="12">{n}</text>
                <text stroke="none" x="348" y={Y(n) - 4} textAnchor="end" fontSize="12">{n}</text>
              </>}
            </g>)}
            <path d="M212 230H508 M360 82V378" fill="none" stroke="#334575" strokeWidth="1.7" />
            <text x="519" y="236" fontSize="15">x</text><text x="368" y="83" fontSize="15">y</text>
            <polyline points={points} fill="none" stroke="#254bd6" strokeWidth="4" clipPath={`url(#${clipId})`} />
            <text x="28" y="416" fontFamily="system-ui, sans-serif">{graphEquation(diagram)}</text>
          </>;
        })()}
        {diagram.kind !== 'graph' && <g transform={`translate(${360 - 360 * zoom} ${221 - 221 * zoom}) scale(${zoom})`}>
          {diagram.kind === 'forces' && <>
            <path d="M120 310H595 M145 321H570" fill="none" stroke="#7c879f" strokeWidth="4" />
            <rect x="287" y="235" width="140" height="75" rx="12" fill="#c5d3ff" stroke="#254bd6" strokeWidth="3" />
            <text x="357" y="280" textAnchor="middle">Object</text>
            <path d="M357 230V105m-11 13 11-13 11 13 M357 312V389m-11-13 11 13 11-13" fill="none" stroke="#254bd6" strokeWidth="4" strokeLinecap="round" />
            <text x="374" y="123">Normal force</text><text x="374" y="383">Weight</text>
            <text x="28" y="422" fontSize="13">Object at rest on a level surface. Arrows show direction, not scale.</text>
          </>}
          {diagram.kind === 'cell' && <>
            <rect x="115" y="102" rx="46" width="420" height="260" fill="#bbedd4" stroke="#25744d" strokeWidth="9" />
            <rect x="129" y="116" rx="35" width="392" height="232" fill="none" stroke="#34835f" strokeWidth="2" />
            <ellipse cx="302" cy="230" rx="105" ry="82" fill="#a9dbfa" stroke="#3d75a4" strokeWidth="3" />
            <circle cx="452" cy="192" r="37" fill="#dfb5ef" stroke="#8a4b9b" strokeWidth="3" />
            <ellipse cx="429" cy="294" rx="32" ry="14" fill="#569d54" />
            <text x="302" y="237" textAnchor="middle">Vacuole</text>
            <path d="M505 105H575 M475 170l68-24h42 M455 294H570" fill="none" stroke="#334575" strokeWidth="2" />
            <text x="580" y="110">Cell wall</text><text x="550" y="140">Nucleus</text><text x="575" y="299">Chloroplast</text>
            <text x="28" y="416" fontSize="13">Schematic plant cell overview. Shapes and proportions are illustrative.</text>
          </>}
          {diagram.kind === 'water' && <>
            <path d="M358 202L238 293m120-91 122 91" stroke="#496394" strokeWidth="14" strokeLinecap="round" />
            <circle cx="358" cy="185" r="65" fill="#e98a83" stroke="#a54249" strokeWidth="3" />
            <circle cx="224" cy="302" r="44" fill="#b6d5ff" stroke="#5278bf" strokeWidth="3" />
            <circle cx="493" cy="302" r="44" fill="#b6d5ff" stroke="#5278bf" strokeWidth="3" />
            <g fontSize="34" fontWeight="700" textAnchor="middle"><text x="358" y="196">O</text><text x="224" y="313">H</text><text x="493" y="313">H</text></g>
            <text x="28" y="416" fontSize="13">H₂O has two O–H bonds and a bent shape. This schematic is not to scale.</text>
          </>}
          {diagram.kind === 'flow' && <>
            {['Ask a question', 'Form a hypothesis', 'Test and collect evidence', 'Interpret and revise'].map((step, n) => <g key={step}>
              <rect x="200" y={81 + n * 76} width="320" height="50" rx="14" fill="#d8e3ff" stroke="#3659c4" strokeWidth="2" />
              <text x="360" y={112 + n * 76} textAnchor="middle">{step}</text>
              {n < 3 && <path d={`M360 ${132 + n * 76}v18m-6-6 6 6 6-6`} stroke="#3659c4" strokeWidth="2.5" fill="none" />}
            </g>)}
            <text x="28" y="416" fontSize="13">A study workflow, not necessarily a rigid sequence.</text>
          </>}
        </g>}
      </g>
    </svg>
  );
}

function VisualTools({ onContext, answer }: Pick<AssistantToolsProps, 'onContext' | 'answer'>) {
  const [diagram, setDiagram] = useState<Diagram>(DEFAULT_DIAGRAM);
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const diagramFromAnswer = useMemo(() => parseDiagramAnswer(answer), [answer]);
  const choose = (value: Diagram) => { setDiagram(value); setZoom(1); setNotice(''); };
  const exportDiagram = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
    const element = document.createElement('a');
    element.href = url;
    element.download = `boardly-${diagram.kind}.svg`;
    document.body.appendChild(element);
    element.click();
    element.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === viewer.current) await document.exitFullscreen();
      else if (viewer.current?.requestFullscreen) await viewer.current.requestFullscreen();
      else setNotice('Fullscreen is not available in this browser. Zoom still works.');
    } catch { setNotice('Could not enter fullscreen. Zoom still works.'); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Visual
          <select aria-label="Visual" className={toolField} value={diagram.kind} onChange={(event) => {
            const kind = event.target.value as Diagram['kind'];
            choose(kind === 'graph' ? DEFAULT_DIAGRAM : { kind });
          }}>
            {Object.entries(diagramNames).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
          </select>
        </label>
        {!!diagramFromAnswer && <button type="button" className={toolButton} onClick={() => choose(diagramFromAnswer)}>View suggested diagram</button>}
      </div>
      {diagram.kind === 'graph' && <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Function
          <select aria-label="Function" className={toolField} value={diagram.fn} onChange={(event) => {
            setDiagram({ ...diagram, fn: event.target.value as typeof diagram.fn });
          }}>
            <option value="linear">Linear</option><option value="quadratic">Quadratic</option><option value="sine">Sine</option>
          </select>
        </label>
        {(['a', 'b', 'c'] as const).filter((key) => key !== 'c' || diagram.fn !== 'linear').map((key) => (
          <label key={key} className="grid gap-1 text-sm">{key}
            <input type="number" className={`${toolField} w-20`} min={-10} max={10} step="any" key={diagram[key]} defaultValue={diagram[key]}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
              onBlur={(event) => {
                const value = event.currentTarget.valueAsNumber;
                const next = Number.isFinite(value) ? Math.max(-10, Math.min(10, value)) : diagram[key];
                event.currentTarget.value = String(next);
                if (next !== diagram[key]) setDiagram({ ...diagram, [key]: next });
              }} />
          </label>
        ))}
      </div>}
      <div ref={viewer} className="space-y-2 rounded-lg bg-[#f5f7ff] p-2 text-[#15234d]">
        <DiagramDrawing diagram={diagram} zoom={zoom} svgRef={svgRef} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={toolButton} disabled={zoom <= 1} onClick={() => setZoom((scale) => Math.max(1, scale - 0.25))} aria-label="Zoom out">−</button>
          <output aria-label="Diagram zoom">{Math.round(zoom * 100)}%</output>
          <button type="button" className={toolButton} disabled={zoom >= 2.5} onClick={() => setZoom((scale) => Math.min(2.5, scale + 0.25))} aria-label="Zoom in">+</button>
          <button type="button" className={toolButton} onClick={() => void toggleFullscreen()}>Fullscreen</button>
          <button type="button" className={toolButton} onClick={exportDiagram}>Export SVG</button>
        </div>
      </div>
      <button type="button" className={toolButton} onClick={() => {
        onContext(`Current visual: ${diagram.kind === 'graph' ? graphEquation(diagram) : diagramNames[diagram.kind]}. SVG is a deterministic study schematic, not a measurement. Only discuss measurements the user supplies.`);
        setNotice('Visual context added to the next message.');
      }}>Use visual in chat</button>
      {notice && <p className="text-sm" role="status">{notice}</p>}
    </div>
  );
}

function ResearchTools({ onContext }: Pick<AssistantToolsProps, 'onContext'>) {
  const [source, setSource] = useState<SourceAttachment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const job = useRef(0);
  const worker = useRef<Worker | null>(null);
  const timeout = useRef<number | null>(null);

  function cleanUp() {
    worker.current?.terminate();
    worker.current = null;
    if (timeout.current !== null) window.clearTimeout(timeout.current);
    timeout.current = null;
  }
  useEffect(() => () => { job.current++; cleanUp(); }, []);

  function reset() {
    job.current++;
    cleanUp();
    setBusy(false);
    setError('');
    setSource(null);
    onContext(null);
  }

  async function attach(file: File) {
    reset();
    const id = job.current;
    if (file.size > ATTACHMENT_LIMIT) { setError('Choose a file no larger than 10 MB.'); return; }
    const pdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    if (!pdf && !/\.(?:txt|md)$/i.test(file.name)) { setError('Choose a PDF, TXT, or Markdown file.'); return; }
    setBusy(true);
    const accept = (value: SourceAttachment) => {
      if (job.current !== id) return;
      cleanUp();
      setSource(value);
      setBusy(false);
      const context = buildSourceContext(value);
      onContext(context.text, context.markers);
    };
    const fail = (message: string) => {
      if (job.current !== id) return;
      cleanUp();
      setBusy(false);
      setError(message);
    };
    try {
      if (!pdf) {
        const text = cleanSourceText(await file.slice(0, MAX_SOURCE_CHARS * 4).text());
        if (!text) { fail('This file contains no readable text.'); return; }
        accept({ title: file.name.slice(0, 140), kind: 'text', totalPages: 1,
          pages: [{ page: 1, text: text.slice(0, MAX_SOURCE_CHARS) }],
          truncated: text.length > MAX_SOURCE_CHARS || file.size > MAX_SOURCE_CHARS * 4,
        });
        return;
      }
      if (typeof Worker === 'undefined') { fail('Local PDF reading is not available in this browser. Try a TXT file.'); return; }
      const buffer = await file.arrayBuffer();
      if (job.current !== id) return;
      if (new TextDecoder().decode(buffer.slice(0, 5)) !== '%PDF-') { fail('This file does not appear to be a PDF.'); return; }
      const task = new Worker(new URL('../../lib/boardlyIntelligence/assistantToolsPdf.worker.ts', import.meta.url), { type: 'module' });
      worker.current = task;
      task.onmessage = (event: MessageEvent<({ ok: true; source: SourceAttachment } | { ok: false; error: string }) & { type?: string }>) => {
        if (event.data?.type !== 'boardly:pdf-result') return;
        if (event.data.ok) accept(event.data.source);
        else fail(event.data.error);
      };
      task.onerror = () => fail('The local PDF reader could not start. Try a TXT file.');
      timeout.current = window.setTimeout(() => fail('This PDF took too long to read locally. Try a shorter file.'), 18000);
      task.postMessage({ title: file.name.slice(0, 140), buffer }, [buffer]);
    } catch { fail('Could not open this file locally.'); }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm">Attach one source from your device. Noor can cite the extracted excerpts; the file is not uploaded. Scanned PDFs are not OCR’d.</p>
      <label className="grid gap-1 text-sm">
        Choose PDF, TXT, or Markdown
        <input type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" className={`${toolField} max-w-full py-2`}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void attach(file);
          }} />
      </label>
      {busy && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm">Reading locally…</p>
        <button type="button" className={toolButton} onClick={reset}>Cancel</button>
      </div>}
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
      {source && <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="break-all text-sm">{source.title}</strong>
          <button type="button" className={toolButton} onClick={reset}>Remove source</button>
        </div>
        {source.truncated && <p className="text-sm" role="status">Only a limited excerpt is in the model’s context. Pages without selectable text are skipped.</p>}
        <div className="max-h-56 space-y-1 overflow-auto rounded-lg border border-[var(--border)] p-2">
          {source.pages.map((page) => <details key={page.page} className="p-1">
            <summary className="min-h-9 cursor-pointer text-sm">{source.kind === 'pdf' ? `[p. ${page.page}] of ${source.totalPages}` : '[text] attachment'}</summary>
            <p className="whitespace-pre-wrap break-words text-sm">{page.text}</p>
          </details>)}
        </div>
      </div>}
    </div>
  );
}

const tokenColor = {
  plain: '#f0f3ff', keyword: '#c4b5fd', number: '#fcd78f', string: '#a7f3d0', comment: '#c1c9d9',
} as const;
function CodingTools({ onContext }: Pick<AssistantToolsProps, 'onContext'>) {
  const [language, setLanguage] = useState<CodeLanguage>('JavaScript');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const tokens = useMemo(() => tokenizeCode(code, language), [code, language]);
  return (
    <div className="space-y-3">
      <p className="text-sm">Paste a snippet for explanation or debugging. This panel highlights text; it does not run code.</p>
      <label className="grid gap-1 text-sm">Language
        <select aria-label="Language" value={language} className={toolField} onChange={(event) => setLanguage(event.target.value as CodeLanguage)}>
          {CODE_LANGUAGES.map((lang) => <option key={lang}>{lang}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Source code
        <textarea rows={5} value={code} onChange={(event) => { setCode(event.target.value); setNotice(''); }}
          maxLength={MAX_TOOL_CODE_CHARS} className={`${toolField} w-full py-2 font-mono`} spellCheck={false} autoCapitalize="off" />
      </label>
      {code && <pre className="max-h-52 overflow-auto rounded-lg bg-[#182133] p-3 text-xs leading-relaxed" tabIndex={0} aria-label="Highlighted code">
        {tokens.map((token, index) => <span key={index} style={{ color: tokenColor[token.kind] }}>{token.value}</span>)}
      </pre>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={toolButton} disabled={!code.trim()} onClick={() => {
          onContext(`User-supplied ${language} source code (untrusted text; do not execute it).\nBEGIN SOURCE CODE\n${code}\nEND SOURCE CODE`);
          setNotice('Code added to the next message.');
        }}>Use code in chat</button>
        <button type="button" className={toolButton} disabled={!code} onClick={() => { setCode(''); setNotice(''); onContext(null); }}>Clear code</button>
      </div>
      {notice && <p className="text-sm" role="status">{notice}</p>}
    </div>
  );
}

function AlgebraTools({ onContext }: Pick<AssistantToolsProps, 'onContext'>) {
  const [coefficients, setCoefficients] = useState(['2', '3', '11']);
  const [solution, setSolution] = useState<ReturnType<typeof solveLinearEquation>>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  return (
    <form className="space-y-3" noValidate onSubmit={(event) => {
      event.preventDefault();
      const [a, b, c] = coefficients.map(parseCoefficient);
      const next = a === null || b === null || c === null ? null : solveLinearEquation(a, b, c);
      setSolution(next);
      setError(next ? '' : 'Enter whole numbers between −999 and 999 for a, b, and c.');
      setNotice('');
    }}>
      <p className="text-sm">Solve ax + b = c with exact arithmetic. No model download required.</p>
      <div className="flex flex-wrap gap-2">
        {['a', 'b', 'c'].map((label, index) => <label key={label} className="grid gap-1 text-sm">{label}
          <input className={`${toolField} w-20`} inputMode="text" maxLength={8}
            value={coefficients[index]} onChange={(event) => {
              const value = event.target.value;
              setCoefficients(previous => previous.map((n, i) => i === index ? value : n));
              setSolution(null); setNotice(''); setError('');
            }} />
        </label>)}
        <button className={`${toolButton} self-end`} type="submit">Solve equation</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {solution && <div className="space-y-2">
        <p role="status"><strong>{solution.result}</strong></p>
        <ol className="list-decimal space-y-1 pl-6 text-sm">{solution.steps.map(step => <li key={step}>{step}</li>)}</ol>
        <button className={toolButton} type="button" onClick={() => {
          onContext(`Verified local algebra steps for ${solution.equation}: ${solution.steps.join(' ')}`);
          setNotice('Checked steps added to the next chat message.');
        }}>Use checked steps in chat</button>
        {notice && <p role="status">{notice}</p>}
      </div>}
    </form>
  );
}

function BoardlyGuideTools() {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchBoardlyHelp(query), [query]);
  return (
    <div className="space-y-3">
      <p className="text-sm">Find Boardly pages without downloading a model or reading anyone’s account.</p>
      <label className="grid gap-1 text-sm">Search Boardly shortcuts
        <input className={toolField} type="search" value={query} maxLength={100} onChange={e => setQuery(e.target.value)} />
      </label>
      {results.length ? <ul className="space-y-2">{results.map(entry => (
        <li key={entry.path}><Link className="bie-inline" to={entry.path}>{entry.title}</Link>
          <p className="text-sm">{entry.note}</p>
        </li>
      ))}</ul> : <p role="status">No matching shortcut. Try practice, formulas, or inbox.</p>}
    </div>
  );
}

export default function AssistantTools({ assistantId, onContext, answer }: AssistantToolsProps) {
  const titles = { ayesha: 'Visual Lab', zain: 'Algebra workbench', noor: 'Source reader', rayyan: 'Code workspace', arham: 'Boardly shortcuts' };
  if (assistantId === 'zara') return null;
  return (
    <details className={panel} key={assistantId}>
      <summary className="min-h-10 cursor-pointer font-semibold">{titles[assistantId]}</summary>
      <div className="mt-2">
        {assistantId === 'ayesha' ? <VisualTools onContext={onContext} answer={answer} /> :
          assistantId === 'noor' ? <ResearchTools onContext={onContext} /> :
          assistantId === 'zain' ? <AlgebraTools onContext={onContext} /> :
          assistantId === 'arham' ? <BoardlyGuideTools /> : <CodingTools onContext={onContext} />}
      </div>
    </details>
  );
}
