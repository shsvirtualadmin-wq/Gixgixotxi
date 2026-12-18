import { useState, type ReactNode } from 'react';
import { Bodi, choices, start } from './BodiArt';

// Legacy studio exports were square, with concentric rings at 126 and 170 SVG units.
// Remove only connected background pixels. Never change the stored image.
export function separateStudioArt(pixels: Uint8ClampedArray, size: number) {
  const offset = (x: number, y: number) => 4 * (Math.round(y * size / 320) * size + Math.round(x * size / 320));
  if (pixels[3] === 0) {
    return pixels[offset(160, 128) + 3] > 240
      && pixels[offset(160, 281) + 3] > 0
      && pixels[offset(160, 281) + 3] < 120
      && pixels[offset(160, 306) + 3] === 0;
  }
  const near = (i: number, tolerance: number) =>
    Math.max(Math.abs(pixels[i]-pixels[0]), Math.abs(pixels[i+1]-pixels[1]), Math.abs(pixels[i+2]-pixels[2])) <= tolerance;
  if (!choices.Background.some(hex => [0,1,2].every(c =>
    Math.abs(parseInt(hex.slice(1+2*c,3+2*c),16) - pixels[c]) <= 10))) return false;
  if (![[12,160],[308,160],[160,10],[160,306],[45,125],[275,125]]
    .every(([x,y]) => near(offset(x,y),12))) return false;
  // Require both sides of the inner ring and an opaque central silhouette.
  if ([126,160,194].every(x => [128,148,160].every(y => near(offset(x,y),36))) || ![34,286].every(x =>
    [-1,0,1].some(dx => !near(offset(x+dx,160),3)))) return false;
  const stack = [0];
  while (stack.length) {
    const i = stack.pop()!;
    if (!pixels[i+3] || !near(i,12) && !(near(i,48) && [126,170].some(r =>
      Math.abs(Math.hypot((i/4)%size - size/2, Math.floor(i/4/size) - size/2) - r*size/320) < 3))) continue;
    pixels[i+3] = 0;
    if (i % (size*4)) stack.push(i-4);
    if ((i+4) % (size*4)) stack.push(i+4);
    if (i >= size*4) stack.push(i-size*4);
    if (i+size*4 < pixels.length) stack.push(i+size*4);
  }
  return true;
}

export function ProfilePortrait({ src, name, children }: {
  src: string | null; name: string; children: ReactNode;
}) {
  const [art, setArt] = useState<{source:string; url:string} | null>(null);
  if (!src) return <div className="bp-character" role="img" aria-label={name}>
    <Bodi look={start} transparent />
  </div>;
  if (art?.source === src) return <img className="bp-character" alt={name} src={art.url} />;
  return <div className="rounded-full p-1 bg-[var(--card)] ring-2 ring-[var(--border)] shadow-md"
    onLoadCapture={event => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || img.src !== new URL(src, document.baseURI).href ||
          img.naturalWidth !== 256 || img.naturalHeight !== 256) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const raster = ctx.getImageData(0, 0, 256, 256);
        if (!separateStudioArt(raster.data, 256)) return;
        ctx.putImageData(raster, 0, 0);
        setArt({source: src, url: canvas.toDataURL()});
      } catch { /* Cross-origin photographs retain their standard frame. */ }
    }}>{children}</div>;
}
