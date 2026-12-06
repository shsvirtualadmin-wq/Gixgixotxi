import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  removeUserCrewGif,
  saveDrawnCrewGif,
  saveMadeCrewGif,
  uploadCrewGifFile,
  type CrewGifPayload,
  type CrewMakeGif,
} from '@/services/boardlyCrewService';
import { GifRenderer } from './GifRenderer';

interface GifStudioSheetProps {
  open: boolean;
  initialTab?: 'make' | 'draw' | 'mine';
  uid: string;
  isPlus: boolean;
  library?: CrewGifPayload[];
  onClose: () => void;
  onRequireUpgrade: () => void;
  onSendGif: (gif: CrewGifPayload) => Promise<void> | void;
  onToast?: (msg: string) => void;
}

type StudioTab = 'lib' | 'mk' | 'dr';

const COLORS = [
  '#d71921',
  '#111111',
  '#eab308',
  '#8b5cf6',
  '#14b8a6',
  '#f97316',
  '#3b82f6',
  '#ec4899',
  '#22c55e',
  '#ffffff',
];

const MOTIONS = [
  'bounce',
  'shake',
  'pulse',
  'flash',
  'wobble',
  'float',
  'zoom',
  'glitch',
  'spin',
];

const EMOJIS = ['', '🔥', '⚡', '🎯', '🧠', '✅', '💯', '🚀', '👑', '📚', '😎', '😂', '💀', '❤️'];

const BACKGROUNDS: Array<[string, string]> = [
  ['dots', 'Dots'],
  ['stripes', 'Stripes'],
  ['grid', 'Grid'],
  ['glow', 'Glow'],
  ['solid', 'Solid'],
];

const SIZES: Array<[number, string]> = [
  [0.7, 'Small'],
  [1, 'Medium'],
  [1.4, 'Large'],
];

const QUICK_PHRASES = [
  'GG',
  'LET’S GO',
  'LOCK IN',
  'FOCUS',
  'STREAK',
  'MCQ TIME',
  'NICE',
  'W',
  'NEED HELP',
  'BREAK?',
];

const FONTS: Array<[string, string]> = [
  ['grot', 'Clean'],
  ['dot', 'Dot-matrix'],
  ['mono', 'Mono'],
  ['serif', 'Serif'],
];

const TEXT_COLORS: Array<[string, string]> = [
  ['auto', 'Auto'],
  ['#ffffff', 'White'],
  ['#111111', 'Black'],
  ['#eab308', 'Yellow'],
  ['#d71921', 'Red'],
];

const GRADIENTS: Array<[string, string]> = [
  ['', 'None'],
  ['sunset', 'Sunset'],
  ['ocean', 'Ocean'],
  ['neon', 'Neon'],
  ['gold', 'Gold'],
  ['mono', 'Mono'],
];

const EFFECTS: Array<[string, string]> = [
  ['', 'None'],
  ['conf', 'Confetti'],
  ['spark', 'Sparkles'],
  ['rain', 'Rain'],
  ['scan', 'Scanlines'],
];

const FRAMES_STYLE: Array<[string, string]> = [
  ['', 'None'],
  ['solid', 'Solid'],
  ['dots', 'Dotted'],
  ['neon', 'Neon'],
  ['thick', 'Thick'],
];

const SPEEDS: Array<[string, string]> = [
  ['slow', 'Slow'],
  ['', 'Normal'],
  ['fast', 'Fast'],
];

const STICKER_LAYOUTS: Array<[string, string]> = [
  ['side', 'Beside'],
  ['above', 'Above'],
  ['both', 'Both sides'],
];

const DRAW_WIDTH = 480;
const DRAW_HEIGHT = 270;
const DRAW_BG_COLORS = ['#ffffff', '#111111', '#fde68a', '#d71921', '#bfdbfe'];
const DRAW_PEN_COLORS = [
  '#111111',
  '#d71921',
  '#eab308',
  '#22c55e',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#ffffff',
];

function createBlankCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = DRAW_WIDTH;
  c.height = DRAW_HEIGHT;
  return c;
}

export const GifStudioSheet: React.FC<GifStudioSheetProps> = ({
  open,
  initialTab,
  uid,
  isPlus,
  library = [],
  onClose,
  onRequireUpgrade,
  onSendGif,
  onToast: _onToast,
}) => {
  const [tab, setTab] = useState<StudioTab>(
    initialTab === 'make' ? 'mk' : initialTab === 'draw' ? 'dr' : 'lib'
  );
  useEffect(() => {
    if (!open || !initialTab) return;
    setTab(initialTab === 'make' ? 'mk' : initialTab === 'draw' ? 'dr' : 'lib');
  }, [open, initialTab]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Maker state
  const [text, setText] = useState('LET’S GO');
  const [caption, setCaption] = useState('');
  const [motion, setMotion] = useState('bounce');
  const [bg, setBg] = useState('dots');
  const [size, setSize] = useState<number>(1);
  const [color, setColor] = useState('#d71921');
  const [gradient, setGradient] = useState('');
  const [font, setFont] = useState('grot');
  const [textColor, setTextColor] = useState('auto');
  const [sticker, setSticker] = useState('🔥');
  const [stickerLayout, setStickerLayout] = useState('side');
  const [effect, setEffect] = useState('');
  const [frameStyle, setFrameStyle] = useState('');
  const [speed, setSpeed] = useState('');

  // Draw studio state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const framesRef = useRef<HTMLCanvasElement[]>([]);
  const historyRef = useRef<ImageData[][]>([]);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<[number, number] | null>(null);
  const playTimerRef = useRef<number | null>(null);

  const [curFrame, setCurFrame] = useState(0);
  const [frameThumbs, setFrameThumbs] = useState<string[]>([]);
  const [penColor, setPenColor] = useState('#111111');
  const [penSize, setPenSize] = useState(7);
  const [isEraser, setIsEraser] = useState(false);
  const [drawBg, setDrawBg] = useState('#ffffff');
  const [delayMs, setDelayMs] = useState(220);
  const [isPlaying, setIsPlaying] = useState(false);

  const stopPlayback = useCallback(() => {
    if (playTimerRef.current !== null) {
      window.clearInterval(playTimerRef.current);
      playTimerRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const compositeFrame = useCallback(
    (index: number, w: number, h: number, background: string): HTMLCanvasElement => {
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const ctx = out.getContext('2d');
      if (ctx) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, w, h);
        const src = framesRef.current[index];
        if (src) {
          ctx.drawImage(src, 0, 0, w, h);
        }
      }
      return out;
    },
    []
  );

  const refreshThumbs = useCallback(
    (background: string) => {
      const thumbs = framesRef.current.map((_, idx) =>
        compositeFrame(idx, 96, 54, background).toDataURL()
      );
      setFrameThumbs(thumbs);
    },
    [compositeFrame]
  );

  const paintCanvas = useCallback(
    (frameIndex?: number, playingNow?: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const idx = frameIndex ?? curFrame;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = drawBg;
      ctx.fillRect(0, 0, DRAW_WIDTH, DRAW_HEIGHT);

      if (frameIndex === undefined && idx > 0 && !(playingNow ?? isPlaying)) {
        const prevFrame = framesRef.current[idx - 1];
        if (prevFrame) {
          ctx.globalAlpha = 0.25;
          ctx.drawImage(prevFrame, 0, 0);
          ctx.globalAlpha = 1;
        }
      }

      const activeFrame = framesRef.current[idx];
      if (activeFrame) {
        ctx.drawImage(activeFrame, 0, 0);
      }
    },
    [curFrame, drawBg, isPlaying]
  );

  const resetDrawStudio = useCallback(() => {
    stopPlayback();
    if (typeof document !== 'undefined') {
      framesRef.current = [createBlankCanvas()];
    } else {
      framesRef.current = [];
    }
    historyRef.current = [[]];
    setCurFrame(0);
    setIsEraser(false);
    setDrawBg('#ffffff');
    refreshThumbs('#ffffff');
  }, [refreshThumbs, stopPlayback]);

  useEffect(() => {
    if (open) {
      setTab('lib');
      setErrorMsg(null);
      setBusy(false);
      if (framesRef.current.length === 0 && typeof document !== 'undefined') {
        resetDrawStudio();
      }
    } else {
      stopPlayback();
    }
  }, [open, resetDrawStudio, stopPlayback]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  useEffect(() => {
    if (open && tab === 'dr') {
      paintCanvas();
      refreshThumbs(drawBg);
    }
  }, [open, tab, curFrame, drawBg, paintCanvas, refreshThumbs]);

  if (!open) return null;

  const ensurePlusOrGate = (): boolean => {
    if (!isPlus) {
      onRequireUpgrade();
      return false;
    }
    return true;
  };

  const handleSwitchTab = (next: StudioTab) => {
    if (!ensurePlusOrGate()) return;
    if (next !== 'dr') stopPlayback();
    setErrorMsg(null);
    setTab(next);
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ensurePlusOrGate()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await uploadCrewGifFile(uid, file);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload GIF.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveGif = async (gifId: string) => {
    setErrorMsg(null);
    try {
      await removeUserCrewGif(uid, gifId);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove GIF.');
    }
  };

  const handleSaveMadeGif = async () => {
    if (!ensurePlusOrGate()) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setErrorMsg('Type some text first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await saveMadeCrewGif(uid, {
        text: trimmed,
        caption: caption.trim(),
        motion,
        bg,
        size,
        color,
        gradient,
        font,
        textColor,
        sticker,
        stickerLayout,
        effect,
        frame: frameStyle,
        speed,
      });
      setTab('lib');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save GIF.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDrawnGif = async () => {
    if (!ensurePlusOrGate()) return;
    if (framesRef.current.length === 0) return;
    stopPlayback();
    setBusy(true);
    setErrorMsg(null);
    try {
      const frameDataUrls = framesRef.current.map((_, i) =>
        compositeFrame(i, DRAW_WIDTH, DRAW_HEIGHT, drawBg).toDataURL('image/png')
      );
      await saveDrawnCrewGif(uid, frameDataUrls, delayMs);
      resetDrawStudio();
      setTab('lib');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save drawing.');
    } finally {
      setBusy(false);
    }
  };

  // Canvas pointer drawing handlers
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * DRAW_WIDTH) / Math.max(1, rect.width),
      ((e.clientY - rect.top) * DRAW_HEIGHT) / Math.max(1, rect.height),
    ];
  };

  const drawSegment = (a: [number, number], b: [number, number]) => {
    const frameCanvas = framesRef.current[curFrame];
    if (!frameCanvas) return;
    const ctx = frameCanvas.getContext('2d');
    if (!ctx) return;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = isEraser ? penSize * 2.2 : penSize;
    ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = penColor;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0] + 0.01, b[1]);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    paintCanvas();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isPlaying) stopPlayback();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const frameCanvas = framesRef.current[curFrame];
    const ctx = frameCanvas?.getContext('2d');
    if (ctx) {
      const hist = historyRef.current[curFrame] || [];
      hist.push(ctx.getImageData(0, 0, DRAW_WIDTH, DRAW_HEIGHT));
      if (hist.length > 15) hist.shift();
      historyRef.current[curFrame] = hist;
    }
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPointRef.current = pt;
    drawSegment(pt, pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPointRef.current) return;
    const pt = getCanvasPoint(e);
    drawSegment(lastPointRef.current, pt);
    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    refreshThumbs(drawBg);
  };

  const handleDrawAction = (action: 'undo' | 'clear' | 'add' | 'dup' | 'del' | 'play') => {
    const frameCanvas = framesRef.current[curFrame];
    const ctx = frameCanvas?.getContext('2d');
    if (action === 'undo') {
      const hist = historyRef.current[curFrame];
      const prev = hist?.pop();
      if (prev && ctx) {
        ctx.putImageData(prev, 0, 0);
        paintCanvas();
        refreshThumbs(drawBg);
      }
      return;
    }
    if (action === 'clear') {
      if (ctx) {
        const hist = historyRef.current[curFrame] || [];
        hist.push(ctx.getImageData(0, 0, DRAW_WIDTH, DRAW_HEIGHT));
        historyRef.current[curFrame] = hist;
        ctx.clearRect(0, 0, DRAW_WIDTH, DRAW_HEIGHT);
        paintCanvas();
        refreshThumbs(drawBg);
      }
      return;
    }
    if (action === 'add' || action === 'dup') {
      if (framesRef.current.length >= 8) {
        setErrorMsg('Up to 8 frames');
        return;
      }
      stopPlayback();
      const next = createBlankCanvas();
      if (action === 'dup' && frameCanvas) {
        next.getContext('2d')?.drawImage(frameCanvas, 0, 0);
      }
      framesRef.current.splice(curFrame + 1, 0, next);
      historyRef.current.splice(curFrame + 1, 0, []);
      setCurFrame(curFrame + 1);
      refreshThumbs(drawBg);
      return;
    }
    if (action === 'del') {
      stopPlayback();
      if (framesRef.current.length > 1) {
        framesRef.current.splice(curFrame, 1);
        historyRef.current.splice(curFrame, 1);
        setCurFrame(Math.min(curFrame, framesRef.current.length - 1));
      } else if (ctx) {
        ctx.clearRect(0, 0, DRAW_WIDTH, DRAW_HEIGHT);
        paintCanvas();
      }
      refreshThumbs(drawBg);
      return;
    }
    if (action === 'play') {
      if (isPlaying) {
        stopPlayback();
        paintCanvas(curFrame, false);
      } else {
        setIsPlaying(true);
        let tick = 0;
        paintCanvas(0, true);
        playTimerRef.current = window.setInterval(() => {
          tick += 1;
          const idx = tick % Math.max(1, framesRef.current.length);
          paintCanvas(idx, true);
        }, delayMs);
      }
    }
  };

  const previewGif: CrewMakeGif = {
    id: 'preview',
    kind: 'make',
    text: text.trim() || 'Your text',
    caption: caption.trim(),
    motion,
    bg,
    size,
    color,
    gradient,
    font,
    textColor,
    sticker,
    stickerLayout,
    effect,
    frame: frameStyle,
    speed,
  };

  const content = (
    <div
      className="crw-portal crw-ov"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="crw-sheet tall"
        role="dialog"
        aria-modal="true"
        aria-label="My GIFs"
      >
        <div className="crw-grab" />
        <div className="crw-sh">
          <h2>My GIFs</h2>
          <span className="crw-plb crw-raise" style={{ '--c': '#e6a800' } as React.CSSProperties}>
            PLUS
          </span>
        </div>

        <div className="crw-chs" role="tablist" aria-label="GIF Studio mode">
          <button
            type="button"
            className="crw-ch"
            aria-pressed={tab === 'lib'}
            onClick={() => handleSwitchTab('lib')}
          >
            My GIFs{' '}
            <span style={{ marginLeft: 6, opacity: 0.7 }}>{library.length}</span>
          </button>
          <button
            type="button"
            className="crw-ch"
            aria-pressed={tab === 'mk'}
            onClick={() => handleSwitchTab('mk')}
          >
            Make one
          </button>
          <button
            type="button"
            className="crw-ch"
            aria-pressed={tab === 'dr'}
            onClick={() => handleSwitchTab('dr')}
          >
            Draw
          </button>
        </div>

        {errorMsg ? (
          <p style={{ color: 'var(--crw-red)', fontSize: 13, fontWeight: 600, marginTop: 10 }}>
            {errorMsg}
          </p>
        ) : null}

        {tab === 'lib' ? (
          <div className="crw-gg">
            <button
              type="button"
              className="crw-gt up"
              disabled={busy}
              onClick={() => {
                if (!ensurePlusOrGate()) return;
                fileInputRef.current?.click();
              }}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              {busy ? 'Uploading...' : 'Upload GIF'}
            </button>

            {library.map((item) => (
              <div key={item.id} className="crw-gt">
                <button
                  type="button"
                  className="crw-gs1"
                  aria-label={`Send GIF ${item.kind === 'make' ? item.text : item.kind === 'file' ? item.name || 'Custom GIF' : 'Drawing'}`}
                  onClick={() => void onSendGif(item)}
                >
                  <GifRenderer gif={item} />
                </button>
                <button
                  type="button"
                  className="crw-rm"
                  aria-label="Remove GIF"
                  onClick={() => void handleRemoveGif(item.id)}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {tab === 'mk' ? (
          <div>
            <div style={{ marginTop: 12 }}>
              <GifRenderer gif={previewGif} preview />
            </div>

            <input
              className="crw-fi"
              maxLength={18}
              placeholder="Your text"
              aria-label="GIF text"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <input
              className="crw-fi"
              maxLength={28}
              placeholder="Small caption (optional)"
              aria-label="GIF caption"
              autoComplete="off"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />

            <div className="crw-lb">Quick phrases</div>
            <div className="crw-chs">
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  className="crw-ch"
                  aria-pressed={text === phrase}
                  onClick={() => setText(phrase)}
                >
                  {phrase}
                </button>
              ))}
            </div>

            <div className="crw-lb">Motion</div>
            <div className="crw-chs">
              {MOTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="crw-ch"
                  aria-pressed={motion === m}
                  onClick={() => setMotion(m)}
                >
                  {m[0].toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>

            <div className="crw-lb">Background</div>
            <div className="crw-chs">
              {BACKGROUNDS.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="crw-ch"
                  aria-pressed={bg === val}
                  onClick={() => setBg(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Text size</div>
            <div className="crw-chs">
              {SIZES.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="crw-ch"
                  aria-pressed={size === val}
                  onClick={() => setSize(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Colour</div>
            <div className="crw-chs crw-sw">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="crw-ch"
                  aria-label={`Colour ${c}`}
                  aria-pressed={color === c && !gradient}
                  style={{ background: c }}
                  onClick={() => {
                    setColor(c);
                    setGradient('');
                  }}
                />
              ))}
              <label
                className="crw-ch"
                style={{
                  width: 'auto',
                  height: 34,
                  padding: '0 12px',
                  borderRadius: 17,
                  gap: 8,
                  border: '1.5px solid var(--crw-line)',
                }}
              >
                Custom
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#d71921'}
                  onChange={(e) => {
                    setColor(e.target.value);
                    setGradient('');
                  }}
                  style={{ width: 26, height: 26, border: 0, padding: 0, background: 'none' }}
                />
              </label>
            </div>

            <div className="crw-lb">Sticker</div>
            <div className="crw-chs">
              {EMOJIS.map((em) => (
                <button
                  key={em || 'none'}
                  type="button"
                  className="crw-ch"
                  aria-pressed={sticker === em}
                  onClick={() => setSticker(em)}
                >
                  {em || 'None'}
                </button>
              ))}
            </div>

            <div className="crw-lb">Font</div>
            <div className="crw-chs">
              {FONTS.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="crw-ch"
                  aria-pressed={font === val}
                  onClick={() => setFont(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Text colour</div>
            <div className="crw-chs">
              {TEXT_COLORS.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="crw-ch"
                  aria-pressed={textColor === val}
                  onClick={() => setTextColor(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Gradient</div>
            <div className="crw-chs">
              {GRADIENTS.map(([val, label]) => (
                <button
                  key={val || 'none'}
                  type="button"
                  className="crw-ch"
                  aria-pressed={gradient === val}
                  onClick={() => setGradient(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Effect</div>
            <div className="crw-chs">
              {EFFECTS.map(([val, label]) => (
                <button
                  key={val || 'none'}
                  type="button"
                  className="crw-ch"
                  aria-pressed={effect === val}
                  onClick={() => setEffect(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Frame</div>
            <div className="crw-chs">
              {FRAMES_STYLE.map(([val, label]) => (
                <button
                  key={val || 'none'}
                  type="button"
                  className="crw-ch"
                  aria-pressed={frameStyle === val}
                  onClick={() => setFrameStyle(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Speed</div>
            <div className="crw-chs">
              {SPEEDS.map(([val, label]) => (
                <button
                  key={val || 'normal'}
                  type="button"
                  className="crw-ch"
                  aria-pressed={speed === val}
                  onClick={() => setSpeed(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Sticker layout</div>
            <div className="crw-chs">
              {STICKER_LAYOUTS.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="crw-ch"
                  aria-pressed={stickerLayout === val}
                  onClick={() => setStickerLayout(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="crw-pb"
              style={{ width: '100%', marginTop: 14 }}
              disabled={busy}
              onClick={() => void handleSaveMadeGif()}
            >
              {busy ? 'Saving...' : 'Add to my GIFs'}
            </button>
          </div>
        ) : null}

        {tab === 'dr' ? (
          <div>
            <div className="crw-dw">
              <canvas
                ref={canvasRef}
                width={DRAW_WIDTH}
                height={DRAW_HEIGHT}
                aria-label="Drawing canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              />
            </div>

            <div className="crw-chs" role="group" aria-label="Frames">
              {frameThumbs.map((src, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="crw-dth"
                  aria-pressed={idx === curFrame}
                  aria-label={`Frame ${idx + 1}`}
                  onClick={() => {
                    stopPlayback();
                    setCurFrame(idx);
                  }}
                >
                  <img src={src} alt="" />
                  <i>{idx + 1}</i>
                </button>
              ))}
            </div>

            <div className="crw-chs">
              <button type="button" className="crw-sb" onClick={() => handleDrawAction('undo')}>
                Undo
              </button>
              <button type="button" className="crw-sb" onClick={() => handleDrawAction('clear')}>
                Clear
              </button>
              <button type="button" className="crw-sb" onClick={() => handleDrawAction('add')}>
                + Frame
              </button>
              <button type="button" className="crw-sb" onClick={() => handleDrawAction('dup')}>
                Duplicate
              </button>
              <button type="button" className="crw-sb" onClick={() => handleDrawAction('del')}>
                Delete frame
              </button>
              <button type="button" className="crw-sb red" onClick={() => handleDrawAction('play')}>
                {isPlaying ? 'Stop' : 'Play'}
              </button>
            </div>

            <div className="crw-lb">Brush</div>
            <div className="crw-chs">
              <button
                type="button"
                className="crw-ch"
                aria-pressed={!isEraser}
                onClick={() => setIsEraser(false)}
              >
                Pen
              </button>
              <button
                type="button"
                className="crw-ch"
                aria-pressed={isEraser}
                onClick={() => setIsEraser(true)}
              >
                Eraser
              </button>
            </div>

            <div className="crw-lb">Colour</div>
            <div className="crw-chs crw-sw">
              {DRAW_PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="crw-ch"
                  aria-label={`Colour ${c}`}
                  aria-pressed={!isEraser && penColor === c}
                  style={{ background: c }}
                  onClick={() => {
                    setPenColor(c);
                    setIsEraser(false);
                  }}
                />
              ))}
            </div>

            <div className="crw-lb">Size</div>
            <div className="crw-chs">
              {[
                [3, 'Thin'],
                [7, 'Medium'],
                [16, 'Thick'],
              ].map(([sz, label]) => (
                <button
                  key={sz}
                  type="button"
                  className="crw-ch"
                  aria-pressed={penSize === sz}
                  onClick={() => setPenSize(Number(sz))}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Canvas</div>
            <div className="crw-chs crw-sw">
              {DRAW_BG_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="crw-ch"
                  aria-label={`Canvas ${c}`}
                  aria-pressed={drawBg === c}
                  style={{ background: c }}
                  onClick={() => setDrawBg(c)}
                />
              ))}
            </div>

            <div className="crw-lb">Speed</div>
            <div className="crw-chs">
              {[
                [400, 'Slow'],
                [220, 'Normal'],
                [110, 'Fast'],
              ].map(([ms, label]) => (
                <button
                  key={ms}
                  type="button"
                  className="crw-ch"
                  aria-pressed={delayMs === ms}
                  onClick={() => {
                    stopPlayback();
                    setDelayMs(Number(ms));
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="crw-pb"
              style={{ width: '100%', marginTop: 14 }}
              disabled={busy}
              onClick={() => void handleSaveDrawnGif()}
            >
              {busy ? 'Saving...' : 'Add to my GIFs'}
            </button>
          </div>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/gif"
          hidden
          onChange={(e) => void handleUploadFile(e)}
        />
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default GifStudioSheet;
