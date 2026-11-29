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
import { saveUserStickerRecord } from '@/services/userStickersService';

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

const EXTRA_GROUPS: Array<{
  key: keyof Omit<CrewMakeGif, 'id' | 'kind' | 'createdAt'>;
  label: string;
  options: Array<[string, string]>;
}> = [
  {
    key: 'font',
    label: 'Font',
    options: [
      ['grot', 'Clean'],
      ['dot', 'Dot-matrix'],
      ['mono', 'Mono'],
      ['serif', 'Serif'],
    ],
  },
  {
    key: 'textColor',
    label: 'Text colour',
    options: [
      ['auto', 'Auto'],
      ['#ffffff', 'White'],
      ['#111111', 'Black'],
      ['#eab308', 'Yellow'],
      ['#d71921', 'Red'],
    ],
  },
  {
    key: 'gradient',
    label: 'Gradient',
    options: [
      ['', 'None'],
      ['sunset', 'Sunset'],
      ['ocean', 'Ocean'],
      ['neon', 'Neon'],
      ['gold', 'Gold'],
      ['mono', 'Mono'],
    ],
  },
  {
    key: 'effect',
    label: 'Effect',
    options: [
      ['', 'None'],
      ['conf', 'Confetti'],
      ['spark', 'Sparkles'],
      ['rain', 'Rain'],
      ['scan', 'Scanlines'],
    ],
  },
  {
    key: 'frame',
    label: 'Frame',
    options: [
      ['', 'None'],
      ['solid', 'Solid'],
      ['dots', 'Dotted'],
      ['neon', 'Neon'],
      ['thick', 'Thick'],
    ],
  },
  {
    key: 'speed',
    label: 'Speed',
    options: [
      ['slow', 'Slow'],
      ['', 'Normal'],
      ['fast', 'Fast'],
    ],
  },
  {
    key: 'stickerLayout',
    label: 'Sticker layout',
    options: [
      ['side', 'Beside'],
      ['above', 'Above'],
      ['both', 'Both sides'],
    ],
  },
];

const DRAW_W = 480;
const DRAW_H = 270;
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

function createOffscreenFrame(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = DRAW_W;
  c.height = DRAW_H;
  return c;
}

interface GifStudioSheetProps {
  open: boolean;
  uid: string;
  isPlus: boolean;
  library: CrewGifPayload[];
  initialTab?: 'lib' | 'mk' | 'dr';
  onClose: () => void;
  onRequireUpgrade: () => void;
  onSendGif: (gif: CrewGifPayload) => Promise<void>;
  onSavedToStickers?: () => void;
  onToast: (msg: string) => void;
}

export const GifStudioSheet: React.FC<GifStudioSheetProps> = ({
  open,
  uid,
  isPlus,
  library,
  initialTab = 'lib',
  onClose,
  onRequireUpgrade,
  onSendGif,
  onSavedToStickers,
  onToast,
}) => {
  const [tab, setTab] = useState<'lib' | 'mk' | 'dr'>(initialTab);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Make-one state
  const [maker, setMaker] = useState<Omit<CrewMakeGif, 'id' | 'kind' | 'createdAt'>>({
    text: 'LET’S GO',
    caption: '',
    motion: 'bounce',
    bg: 'dots',
    size: 1,
    color: '#d71921',
    gradient: '',
    font: 'grot',
    textColor: 'auto',
    sticker: '🔥',
    stickerLayout: 'side',
    effect: '',
    frame: '',
    speed: '',
  });

  // Draw canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const framesRef = useRef<HTMLCanvasElement[]>([]);
  const historyRef = useRef<ImageData[][]>([]);
  const drawingRef = useRef<{ active: boolean; lastPos: [number, number] | null }>({
    active: false,
    lastPos: null,
  });
  const playTimerRef = useRef<number | null>(null);

  const [curFrame, setCurFrame] = useState(0);
  const [frameThumbs, setFrameThumbs] = useState<string[]>([]);
  const [drawTool, setDrawTool] = useState<'pen' | 'eraser'>('pen');
  const [drawColor, setDrawColor] = useState('#111111');
  const [drawSize, setDrawSize] = useState(7);
  const [drawBg, setDrawBg] = useState('#ffffff');
  const [drawDelay, setDrawDelay] = useState(220);
  const [isPlaying, setIsPlaying] = useState(false);

  const guardPlus = useCallback((): boolean => {
    if (!isPlus) {
      onClose();
      onRequireUpgrade();
      return false;
    }
    return true;
  }, [isPlus, onClose, onRequireUpgrade]);

  const stopPlayback = useCallback(() => {
    if (playTimerRef.current !== null) {
      window.clearInterval(playTimerRef.current);
      playTimerRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const compositeFrameToDataUrl = useCallback(
    (index: number, w: number, h: number, bg: string): string => {
      const src = framesRef.current[index];
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const ctx = out.getContext('2d');
      if (!ctx) return '';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      if (src) ctx.drawImage(src, 0, 0, w, h);
      return out.toDataURL('image/png');
    },
    []
  );

  const refreshThumbs = useCallback(
    (bgOverride?: string) => {
      const bg = bgOverride ?? drawBg;
      setFrameThumbs(
        framesRef.current.map((_, idx) => compositeFrameToDataUrl(idx, 96, 54, bg))
      );
    },
    [compositeFrameToDataUrl, drawBg]
  );

  const paintMainCanvas = useCallback(
    (frameIndex?: number, playingOverride?: boolean, bgOverride?: string) => {
      const cv = canvasRef.current;
      if (!cv) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const idx = frameIndex ?? curFrame;
      const playing = playingOverride ?? isPlaying;
      const bg = bgOverride ?? drawBg;

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, DRAW_W, DRAW_H);

      // Onion skin of previous frame when not playing
      if (!playing && idx > 0 && framesRef.current[idx - 1]) {
        ctx.globalAlpha = 0.25;
        ctx.drawImage(framesRef.current[idx - 1], 0, 0);
        ctx.globalAlpha = 1;
      }
      if (framesRef.current[idx]) {
        ctx.drawImage(framesRef.current[idx], 0, 0);
      }
    },
    [curFrame, isPlaying, drawBg]
  );

  const resetDrawSession = useCallback(() => {
    stopPlayback();
    framesRef.current = [createOffscreenFrame()];
    historyRef.current = [[]];
    setCurFrame(0);
    setDrawBg('#ffffff');
    setDrawTool('pen');
    setFrameThumbs([compositeFrameToDataUrl(0, 96, 54, '#ffffff')]);
  }, [stopPlayback, compositeFrameToDataUrl]);

  useEffect(() => {
    if (!open) {
      stopPlayback();
      return;
    }
    if (!isPlus) {
      onClose();
      onRequireUpgrade();
      return;
    }
    if (framesRef.current.length === 0) {
      resetDrawSession();
    }
  }, [open, isPlus, onClose, onRequireUpgrade, resetDrawSession, stopPlayback]);

  useEffect(() => {
    if (open && tab === 'dr') {
      paintMainCanvas();
      refreshThumbs();
    }
  }, [open, tab, curFrame, drawBg, paintMainCanvas, refreshThumbs]);

  useEffect(() => {
    return () => {
      if (playTimerRef.current !== null) {
        window.clearInterval(playTimerRef.current);
      }
    };
  }, []);

  if (!open || !isPlus) return null;

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const cv = canvasRef.current;
    if (!cv) return [0, 0];
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) * DRAW_W) / r.width, ((e.clientY - r.top) * DRAW_H) / r.height];
  };

  const drawSegment = (a: [number, number], b: [number, number]) => {
    const frameCanvas = framesRef.current[curFrame];
    if (!frameCanvas) return;
    const ctx = frameCanvas.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = drawTool === 'eraser' ? drawSize * 2.2 : drawSize;
    ctx.globalCompositeOperation = drawTool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = drawColor;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0] + 0.01, b[1]);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    paintMainCanvas(curFrame, false);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!guardPlus()) return;
    if (isPlaying) stopPlayback();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const frameCanvas = framesRef.current[curFrame];
    if (frameCanvas) {
      const ctx = frameCanvas.getContext('2d');
      if (ctx) {
        const stack = historyRef.current[curFrame] || [];
        stack.push(ctx.getImageData(0, 0, DRAW_W, DRAW_H));
        if (stack.length > 15) stack.shift();
        historyRef.current[curFrame] = stack;
      }
    }
    const p = getPointerPos(e);
    drawingRef.current = { active: true, lastPos: p };
    drawSegment(p, p);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active || !drawingRef.current.lastPos) return;
    const p = getPointerPos(e);
    drawSegment(drawingRef.current.lastPos, p);
    drawingRef.current.lastPos = p;
  };

  const handleCanvasPointerUp = () => {
    if (drawingRef.current.active) {
      drawingRef.current = { active: false, lastPos: null };
      refreshThumbs();
    }
  };

  const handleDrawAction = (action: 'undo' | 'clear' | 'add' | 'dup' | 'del' | 'play') => {
    if (!guardPlus()) return;
    const frameCanvas = framesRef.current[curFrame];
    const ctx = frameCanvas?.getContext('2d');

    if (action === 'undo') {
      const stack = historyRef.current[curFrame];
      if (ctx && stack && stack.length > 0) {
        const snap = stack.pop();
        if (snap) ctx.putImageData(snap, 0, 0);
        paintMainCanvas(curFrame, false);
        refreshThumbs();
      }
      return;
    }

    if (action === 'clear') {
      if (ctx) {
        const stack = historyRef.current[curFrame] || [];
        stack.push(ctx.getImageData(0, 0, DRAW_W, DRAW_H));
        if (stack.length > 15) stack.shift();
        historyRef.current[curFrame] = stack;
        ctx.clearRect(0, 0, DRAW_W, DRAW_H);
        paintMainCanvas(curFrame, false);
        refreshThumbs();
      }
      return;
    }

    if (action === 'add' || action === 'dup') {
      if (framesRef.current.length >= 8) {
        onToast('Up to 8 frames');
        return;
      }
      stopPlayback();
      const next = createOffscreenFrame();
      if (action === 'dup' && frameCanvas) {
        next.getContext('2d')?.drawImage(frameCanvas, 0, 0);
      }
      framesRef.current.splice(curFrame + 1, 0, next);
      historyRef.current.splice(curFrame + 1, 0, []);
      const nextIdx = curFrame + 1;
      setCurFrame(nextIdx);
      refreshThumbs();
      return;
    }

    if (action === 'del') {
      stopPlayback();
      if (framesRef.current.length > 1) {
        framesRef.current.splice(curFrame, 1);
        historyRef.current.splice(curFrame, 1);
        setCurFrame(Math.min(curFrame, framesRef.current.length - 1));
      } else if (ctx) {
        ctx.clearRect(0, 0, DRAW_W, DRAW_H);
        paintMainCanvas(0, false);
      }
      refreshThumbs();
      return;
    }

    if (action === 'play') {
      if (isPlaying) {
        stopPlayback();
        paintMainCanvas(curFrame, false);
      } else {
        setIsPlaying(true);
        let step = 0;
        playTimerRef.current = window.setInterval(() => {
          const total = framesRef.current.length || 1;
          paintMainCanvas(step % total, true);
          step++;
        }, drawDelay);
      }
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !guardPlus()) return;
    if (file.type !== 'image/gif' || file.size > 2 * 1024 * 1024) {
      onToast('Pick a GIF file under 2 MB');
      return;
    }
    setBusy(true);
    try {
      const saved = await uploadCrewGifFile(uid, file);
      void saveUserStickerRecord({
        type: 'gif',
        source: 'uploaded',
        url: saved.url,
        name: saved.name || file.name,
        payload: saved,
        markUsed: true,
      })
        .then(() => onSavedToStickers?.())
        .catch(() => {});
      onToast('GIF added to My GIFs');
    } catch (err: any) {
      onToast(err?.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMakeGif = async () => {
    if (!guardPlus()) return;
    if (!maker.text.trim()) {
      onToast('Type some text first');
      return;
    }
    setBusy(true);
    try {
      const saved = await saveMadeCrewGif(uid, { ...maker, text: maker.text.trim() });
      void saveUserStickerRecord({
        type: 'gif',
        source: 'made',
        url: `boardly-gif://made/${saved.id}`,
        name: saved.text || 'Custom GIF',
        payload: saved,
        markUsed: true,
      })
        .then(() => onSavedToStickers?.())
        .catch(() => {});
      setTab('lib');
      onToast('GIF added to My GIFs');
    } catch (err: any) {
      onToast(err?.message || 'Could not save GIF');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDrawGif = async () => {
    if (!guardPlus()) return;
    stopPlayback();
    setBusy(true);
    try {
      const frames = framesRef.current.map((_, idx) =>
        compositeFrameToDataUrl(idx, DRAW_W, DRAW_H, drawBg)
      );
      const saved = await saveDrawnCrewGif(uid, frames, drawDelay);
      void saveUserStickerRecord({
        type: 'gif',
        source: 'drawn',
        url: `boardly-gif://drawn/${saved.id}`,
        name: 'Hand-drawn GIF',
        payload: saved,
        markUsed: true,
      })
        .then(() => onSavedToStickers?.())
        .catch(() => {});
      resetDrawSession();
      setTab('lib');
      onToast('Drawing added to My GIFs');
    } catch (err: any) {
      onToast(err?.message || 'Could not save drawing');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveGif = async (gifId: string) => {
    try {
      await removeUserCrewGif(uid, gifId);
      onToast('GIF removed');
    } catch (err: any) {
      onToast(err?.message || 'Could not remove GIF');
    }
  };

  const previewGif: CrewMakeGif = {
    id: 'preview',
    kind: 'make',
    ...maker,
    text: maker.text.trim() || 'Your text',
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
        className="crw-sheet"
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

        <div className="crw-chs">
          <button
            type="button"
            className="crw-ch"
            aria-pressed={tab === 'lib'}
            onClick={() => {
              if (!guardPlus()) return;
              stopPlayback();
              setTab('lib');
            }}
          >
            My GIFs <span style={{ marginLeft: 4, opacity: 0.7 }}>{library.length}</span>
          </button>
          <button
            type="button"
            className="crw-ch"
            aria-pressed={tab === 'mk'}
            onClick={() => {
              if (!guardPlus()) return;
              stopPlayback();
              setTab('mk');
            }}
          >
            Make one
          </button>
          <button
            type="button"
            className="crw-ch"
            aria-pressed={tab === 'dr'}
            onClick={() => {
              if (!guardPlus()) return;
              setTab('dr');
            }}
          >
            Draw
          </button>
        </div>

        {/* TAB 1: MY GIFS */}
        {tab === 'lib' ? (
          <div className="crw-gg">
            <button
              type="button"
              className="crw-gt up"
              disabled={busy}
              onClick={() => {
                if (!guardPlus()) return;
                fileInputRef.current?.click();
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>{busy ? 'Uploading...' : 'Upload GIF'}</span>
            </button>

            {library.map((g) => (
              <div key={g.id} className="crw-gt">
                <button
                  type="button"
                  className="crw-gs1"
                  aria-label={`Send GIF ${g.kind === 'make' ? g.text : g.kind === 'file' ? g.name || 'GIF' : 'Drawing'}`}
                  onClick={() => {
                    if (!guardPlus()) return;
                    void onSendGif(g);
                  }}
                >
                  <GifRenderer gif={g} />
                </button>
                <button
                  type="button"
                  className="crw-rm"
                  aria-label="Remove GIF"
                  onClick={() => void handleRemoveGif(g.id)}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {/* TAB 2: MAKE ONE */}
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
              value={maker.text}
              onChange={(e) => setMaker((p) => ({ ...p, text: e.target.value }))}
            />
            <input
              className="crw-fi"
              maxLength={28}
              placeholder="Small caption (optional)"
              aria-label="GIF caption"
              autoComplete="off"
              value={maker.caption || ''}
              onChange={(e) => setMaker((p) => ({ ...p, caption: e.target.value }))}
            />

            <div className="crw-lb">Quick phrases</div>
            <div className="crw-chs">
              {QUICK_PHRASES.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="crw-ch"
                  aria-pressed={maker.text === q}
                  onClick={() => setMaker((p) => ({ ...p, text: q }))}
                >
                  {q}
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
                  aria-pressed={maker.motion === m}
                  onClick={() => setMaker((p) => ({ ...p, motion: m }))}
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
                  aria-pressed={maker.bg === val}
                  onClick={() => setMaker((p) => ({ ...p, bg: val }))}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Text size</div>
            <div className="crw-chs">
              {SIZES.map(([val, label]) => (
                <button
                  key={label}
                  type="button"
                  className="crw-ch"
                  aria-pressed={maker.size === val}
                  onClick={() => setMaker((p) => ({ ...p, size: val }))}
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
                  aria-pressed={maker.color === c && !maker.gradient}
                  style={{ background: c }}
                  onClick={() => setMaker((p) => ({ ...p, color: c, gradient: '' }))}
                />
              ))}
              <label
                className="crw-ch"
                style={{
                  width: 'auto',
                  height: 34,
                  padding: '0 12px',
                  borderRadius: 17,
                  border: '1.5px solid var(--crw-line)',
                }}
              >
                Custom
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(maker.color) ? maker.color : '#d71921'}
                  onChange={(e) =>
                    setMaker((p) => ({ ...p, color: e.target.value, gradient: '' }))
                  }
                  style={{ width: 24, height: 24, border: 0, padding: 0, background: 'none' }}
                />
              </label>
            </div>

            <div className="crw-lb">Sticker</div>
            <div className="crw-chs">
              {EMOJIS.map((em, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="crw-ch"
                  aria-pressed={maker.sticker === em}
                  onClick={() => setMaker((p) => ({ ...p, sticker: em }))}
                >
                  {em || 'None'}
                </button>
              ))}
            </div>

            {EXTRA_GROUPS.map((grp) => (
              <React.Fragment key={grp.key}>
                <div className="crw-lb">{grp.label}</div>
                <div className="crw-chs">
                  {grp.options.map(([val, label]) => (
                    <button
                      key={val || 'none'}
                      type="button"
                      className="crw-ch"
                      aria-pressed={(maker[grp.key] ?? '') === val}
                      onClick={() =>
                        setMaker((p) => ({
                          ...p,
                          [grp.key]: val,
                        }))
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </React.Fragment>
            ))}

            <button
              type="button"
              className="crw-pb"
              style={{ width: '100%', marginTop: 16 }}
              disabled={busy || !maker.text.trim()}
              onClick={() => void handleSaveMakeGif()}
            >
              {busy ? 'Saving...' : 'Add to my GIFs'}
            </button>
          </div>
        ) : null}

        {/* TAB 3: DRAW */}
        {tab === 'dr' ? (
          <div>
            <div className="crw-dw">
              <canvas
                ref={canvasRef}
                width={DRAW_W}
                height={DRAW_H}
                aria-label="Drawing canvas"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
              />
            </div>

            <div className="crw-chs" role="group" aria-label="Frames">
              {frameThumbs.map((src, i) => (
                <button
                  key={i}
                  type="button"
                  className="crw-dth"
                  aria-pressed={i === curFrame}
                  aria-label={`Frame ${i + 1}`}
                  onClick={() => {
                    stopPlayback();
                    setCurFrame(i);
                  }}
                >
                  <img src={src} alt="" />
                  <i>{i + 1}</i>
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
                aria-pressed={drawTool === 'pen'}
                onClick={() => setDrawTool('pen')}
              >
                Pen
              </button>
              <button
                type="button"
                className="crw-ch"
                aria-pressed={drawTool === 'eraser'}
                onClick={() => setDrawTool('eraser')}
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
                  aria-label={`Brush colour ${c}`}
                  aria-pressed={drawTool === 'pen' && drawColor === c}
                  style={{ background: c }}
                  onClick={() => {
                    setDrawColor(c);
                    setDrawTool('pen');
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
                  key={String(sz)}
                  type="button"
                  className="crw-ch"
                  aria-pressed={drawSize === sz}
                  onClick={() => setDrawSize(Number(sz))}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crw-lb">Canvas</div>
            <div className="crw-chs crw-sw">
              {DRAW_BG_COLORS.map((bg) => (
                <button
                  key={bg}
                  type="button"
                  className="crw-ch"
                  aria-label={`Canvas colour ${bg}`}
                  aria-pressed={drawBg === bg}
                  style={{ background: bg }}
                  onClick={() => {
                    setDrawBg(bg);
                    refreshThumbs(bg);
                    paintMainCanvas(curFrame, false, bg);
                  }}
                />
              ))}
            </div>

            <div className="crw-lb">Speed</div>
            <div className="crw-chs">
              {[
                [400, 'Slow'],
                [220, 'Normal'],
                [110, 'Fast'],
              ].map(([d, label]) => (
                <button
                  key={String(d)}
                  type="button"
                  className="crw-ch"
                  aria-pressed={drawDelay === d}
                  onClick={() => {
                    stopPlayback();
                    setDrawDelay(Number(d));
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="crw-pb"
              style={{ width: '100%', marginTop: 16 }}
              disabled={busy}
              onClick={() => void handleSaveDrawGif()}
            >
              {busy ? 'Uploading frames...' : 'Add to my GIFs'}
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
