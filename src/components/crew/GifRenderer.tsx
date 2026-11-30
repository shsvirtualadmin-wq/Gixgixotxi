import React, { useEffect, useState } from 'react';
import type { CrewGifPayload, CrewMakeGif } from '@/services/boardlyCrewService';

export const GIF_GRADIENTS: Record<string, string> = {
  sunset: 'linear-gradient(135deg,#f97316,#d71921)',
  ocean: 'linear-gradient(135deg,#3b82f6,#14b8a6)',
  neon: 'linear-gradient(135deg,#8b5cf6,#ec4899)',
  gold: 'linear-gradient(135deg,#eab308,#f97316)',
  mono: 'linear-gradient(135deg,#111111,#555555)',
};

export const GIF_FONTS: Record<string, string> = {
  dot: '"Doto","Courier New",monospace',
  grot: '"Space Grotesk",system-ui,sans-serif',
  mono: '"Courier New",monospace',
  serif: 'Georgia,serif',
};

function isLightHex(hex: string): boolean {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#d71921';
  const n = parseInt(clean.slice(1), 16);
  return (((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000) > 150;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

const MakeGifView: React.FC<{ gif: CrewMakeGif; preview?: boolean }> = ({ gif, preview }) => {
  const grad = gif.gradient && GIF_GRADIENTS[gif.gradient] ? GIF_GRADIENTS[gif.gradient] : '';
  const bg = grad || gif.color || '#d71921';
  const tc =
    gif.textColor && gif.textColor !== 'auto'
      ? gif.textColor
      : grad
      ? gif.gradient === 'gold'
        ? '#111111'
        : '#ffffff'
      : isLightHex(gif.color || '#d71921')
      ? '#111111'
      : '#ffffff';

  const fontFamily = gif.font && GIF_FONTS[gif.font] ? GIF_FONTS[gif.font] : GIF_FONTS.grot;
  const sticker = gif.sticker || '';
  const layout = gif.stickerLayout || 'side';
  const text = gif.text || 'Your text';

  const cls = [
    'crw-gi crw-gx',
    `crw-a-${gif.motion || 'bounce'}`,
    `crw-b-${gif.bg || 'dots'}`,
    gif.frame ? `crw-fr-${gif.frame}` : '',
    gif.speed ? `crw-sp-${gif.speed}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cls}
      style={
        {
          '--z': gif.size || 1,
          '--fs': preview ? '34px' : undefined,
          background: bg,
          color: tc,
          fontFamily,
          fontWeight: gif.font === 'dot' ? 900 : 700,
        } as React.CSSProperties
      }
    >
      {gif.effect ? <i className={`crw-fx crw-fx-${gif.effect}`} aria-hidden="true" /> : null}
      <span>
        {!sticker ? (
          text
        ) : layout === 'above' ? (
          <>
            <em className="crw-sk">{sticker}</em>
            <br />
            {text}
          </>
        ) : layout === 'both' ? (
          `${sticker} ${text} ${sticker}`
        ) : (
          `${sticker} ${text}`
        )}
        {gif.caption ? <small className="crw-cp">{gif.caption}</small> : null}
      </span>
    </div>
  );
};

interface GifRendererProps {
  gif: CrewGifPayload;
  preview?: boolean;
}

/**
 * Renders any Crew GIF (`make`, `file`, or `draw`).
 * Strictly respects `prefers-reduced-motion` (freezes drawn frames on frame 0).
 */
export const GifRenderer: React.FC<GifRendererProps> = ({ gif, preview }) => {
  const reducedMotion = usePrefersReducedMotion();
  const [frameIdx, setFrameIdx] = useState(0);
  const drawFrames =
    gif && gif.kind === 'draw' && Array.isArray(gif.frames)
      ? gif.frames.filter((f): f is string => typeof f === 'string' && f.length > 0)
      : [];

  useEffect(() => {
    if (!gif || gif.kind !== 'draw' || reducedMotion || drawFrames.length < 2) {
      setFrameIdx(0);
      return;
    }
    const delay = Math.max(80, Math.min(1000, Number(gif.delayMs || 220)));
    const id = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % drawFrames.length);
    }, delay);
    return () => window.clearInterval(id);
  }, [gif, reducedMotion, drawFrames.length]);

  if (!gif || typeof gif !== 'object') return null;

  if (gif.kind === 'file') {
    if (!gif.url) return null;
    return (
      <img
        className="crw-gi"
        src={gif.url}
        alt={gif.name || 'Custom GIF'}
        loading="lazy"
      />
    );
  }

  if (gif.kind === 'draw') {
    if (drawFrames.length === 0) return null;
    const src = drawFrames[reducedMotion ? 0 : frameIdx % drawFrames.length] || drawFrames[0];
    return (
      <div className="crw-gi" style={{ background: '#ffffff', overflow: 'hidden' }}>
        <img
          src={src}
          alt="Hand-drawn GIF"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          loading="lazy"
        />
      </div>
    );
  }

  return <MakeGifView gif={gif} preview={preview} />;
};

export default GifRenderer;
