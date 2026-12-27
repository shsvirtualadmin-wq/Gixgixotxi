// Only coarse, allow-listed campaign labels. No storage, personal identifiers or network calls.
let source='direct';
let entered=false;
export function arenaEvent(event:'arena_visit'|'arena_submit'|'signup_auth_success') {
  if(typeof window==='undefined') return;
  try {
    if(event==='arena_visit'){
      if(entered) return;
      entered=true;
      const tag=new URLSearchParams(window.location.search).get('utm_source') || '';
      source=/^(?:school|college|academy|group)-[1-5]$|^(?:instagram|whatsapp|reddit|wingmates)$/.test(tag)?tag:'direct';
    }
    const target=window as Window & {dataLayer?:unknown[]};
    if(Array.isArray(target.dataLayer)) target.dataLayer.push({event,arena_source:source});
    window.dispatchEvent(new CustomEvent('boardly:arena',{detail:{event,source}}));
  } catch { /* Analytics must never interrupt a submission. */ }
}
