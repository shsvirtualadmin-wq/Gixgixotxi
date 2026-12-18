import { choices, type Look } from './BodiArt';

const fields: (keyof Look)[] = ['Outfits','Tops','Bottoms','Hair','Face','Eyes','Body',
  'Facial hair','Hats','Right hand','Left hand','Background'];
const prefix = 'data:image/webp;base64,';

export function validLook(value: unknown): value is Look {
  if (!value || typeof value !== 'object') return false;
  const look = value as Look;
  return fields.every(k => Number.isInteger(look[k]) &&
    look[k] >= (k === 'Outfits' ? -1 : 0) && look[k] < choices[k].length);
}

// Optional RIFF chunk. Standard WebP viewers ignore it and show the feed thumbnail.
// Only store cosmetic indices, never user identifiers or markup.
export function tagBodi(url: string, look: Look) {
  if (!url.startsWith(prefix) || !validLook(look)) return url;
  const bytes = atob(url.slice(prefix.length));
  if (!bytes.startsWith('RIFF') || bytes.slice(8,12) !== 'WEBP') return url;
  const size = bytes.length + 20 - 8;
  const length = String.fromCharCode(size & 255, size >>> 8 & 255, size >>> 16 & 255, size >>> 24);
  const values = String.fromCharCode(...fields.map(k => look[k]+1));
  return prefix + btoa('RIFF'+length+bytes.slice(8)+'BD01\x0c\x00\x00\x00'+values);
}

export function readBodi(url: string | null): Look | null {
  if (!url?.startsWith(prefix)) return null;
  try {
    const tail = atob(url.slice(-32)).slice(-20);
    if (tail.length !== 20 || !tail.startsWith('BD01\x0c\x00\x00\x00')) return null;
    const look = Object.fromEntries(fields.map((k,i) => [k,tail.charCodeAt(i+8)-1]));
    return validLook(look) ? look : null;
  } catch { return null; }
}

export function rememberPortrait(uid: string, look: Look | null) {
  try {
    localStorage.setItem('boardly:portrait:v3:'+uid, JSON.stringify(look));
  } catch { /* The inline portrait still carries the outfit. */ }
}

export function localPortrait(uid: string): Look | null {
  try {
    const value = localStorage.getItem('boardly:portrait:v3:'+uid)
      ?? localStorage.getItem('boardly:bodi:v2:'+uid);
    const look = JSON.parse(value || 'null');
    return validLook(look) ? look : null;
  } catch { return null; }
}
