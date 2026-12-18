import { localPortrait, readBodi } from './bodiSource';
import { useEffect, useState, type ReactNode } from 'react';
import { Bodi, choices, start, type Look } from './BodiArt';

// Legacy studio exports were square, with a fixed background palette.
// Remove only connected background pixels. Never change the stored image.
export function separateStudioArt(pixels: Uint8ClampedArray, size: number) {
  const offset = (x: number, y: number) => 4 * (Math.round(y * size / 320) * size + Math.round(x * size / 320));
  if (pixels[3] === 0) {
    return pixels[offset(160, 128) + 3] > 240 && pixels[offset(160, 306) + 3] < 12;
  }
  const near = (i: number, tolerance: number) =>
    Math.max(Math.abs(pixels[i]-pixels[0]), Math.abs(pixels[i+1]-pixels[1]), Math.abs(pixels[i+2]-pixels[2])) <= tolerance;
  if (!choices.Background.some(hex => [0,1,2].every(c =>
    Math.abs(parseInt(hex.slice(1+2*c,3+2*c),16) - pixels[c]) <= 10))) return false;
  if (![[12,160],[308,160],[160,10],[160,306],[45,125],[275,125]]
    .every(([x,y]) => near(offset(x,y),12))) return false;
  if ([126,160,194].every(x => [128,148,160].every(y => near(offset(x,y),36)))) return false;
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


type Portrait = { source: string; look?: Look; image?: string; photo?: boolean };

export function ProfilePortrait({ src, uid, name, children, own }: {
  own: boolean; src: string | null; uid: string; name: string; children: ReactNode;
}) {
  const [art, setArt] = useState<Portrait | null>(null);
  const outfit = readBodi(src) ?? (own ? localPortrait(uid) : null);
  const direct = !!outfit;
  useEffect(() => {
    if (!src || direct) return;
    const showPhoto = () => { if (active) setArt({source:src, photo:true}); };
    let active = true;
    // Decode the original independently of the small, clipped feed thumbnail.
    const img = new Image();
    if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
    img.src = src;
    void img.decode().then(() => {
      if (!active) return;
      if (img.naturalWidth !== img.naturalHeight) return showPhoto();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 320;
      const ctx = canvas.getContext('2d');
      if (!ctx) return showPhoto();
      ctx.drawImage(img, 0, 0, 320, 320);
      const raster = ctx.getImageData(0, 0, 320, 320);
      const p = raster.data;
      const transparent = p[3] === 0;
      if (transparent && img.naturalWidth !== 256 && img.naturalWidth !== 384) return showPhoto();
      if (!separateStudioArt(p,320)) return showPhoto();
      if (img.naturalWidth === 384 && transparent) {
        setArt({source:src, image:src});
        return;
      }
      // Identify the original graduate preset when no device recipe is available.
      const violet = (x:number,y:number) => {
        const i = (320*y+x)*4;
        return p[i+3]>180 && p[i+2]>p[i]+48 && p[i+2]>p[i+1]+55;
      };
      if (violet(143,55) && violet(158,212) && violet(97,211)
        && p[(320*116+158)*4] > 225) {
        setArt({source:src,look:start});
        return;
      }
      ctx.putImageData(raster,0,0);
      setArt({source:src,image:canvas.toDataURL()});
    }).catch(showPhoto);
    return () => { active = false; };
  },[src,uid,direct]);
  if (!direct && src && art?.source === src && art.photo) return (
    <div className="rounded-full p-1 bg-[var(--card)] ring-2 ring-[var(--border)] shadow-md">{children}</div>
  );
  return <div className="bp-character" role="img" aria-label={name}>
    {!direct && src && art?.source === src && art.image ? <img alt="" src={art.image} /> : <Bodi look={outfit ?? (art?.source === src ? art?.look : null) ?? start} transparent />}
  </div>;
}
