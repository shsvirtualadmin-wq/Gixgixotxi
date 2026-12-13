import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export function CookieChoice() {
  const [open, setOpen] = useState(() => {
    try {
      return !['granted', 'denied'].includes(localStorage.getItem('boardly.adConsent.v1') || '');
    } catch { return true; }
  });
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('boardly:cookie-settings', show);
    return () => window.removeEventListener('boardly:cookie-settings', show);
  }, []);
  function choose(value: 'granted' | 'denied') {
    try { localStorage.setItem('boardly.adConsent.v1', value); } catch { /* Storage disabled */ }
    window.dispatchEvent(new CustomEvent('boardly:ad-consent', { detail: value }));
    setOpen(false);
  }
  if (!open) return null;
  return <aside aria-label="Advertising cookies"
    className="fixed z-[9999] left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md rounded-2xl border border-gray-300 bg-white text-gray-950 shadow-xl p-4 text-sm leading-relaxed"
    style={{bottom:'calc(1rem + env(safe-area-inset-bottom))',maxHeight:'45dvh',overflowY:'auto'}}>
    <strong>Advertising cookies</strong>
    <p>Google AdSense may use cookies to personalise and measure ads. You can decline and keep studying. Change your choice in the footer. <Link className="underline" to="/privacy">Privacy Policy</Link></p>
    <div className="mt-3 flex gap-3">
      <button type="button" className="flex-1 border rounded-xl py-2 font-semibold" onClick={() => choose('denied')}>Decline</button>
      <button type="button" className="flex-1 border rounded-xl py-2 font-semibold" onClick={() => choose('granted')}>Accept</button>
    </div>
  </aside>;
}
