import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { useTheme } from '@/hooks/useTheme';
import { GRAND_LINE_NAME, NAKAMA_CAPTAINS_NAME } from '@/constants/branding';

const ALL_NAV_LINKS = [
  { to: '/rewards', label: 'Rewards' },
  { to: '/grand-line', label: GRAND_LINE_NAME },
  { to: '/mcqs', label: 'Subject MCQs', shortLabel: 'MCQs' },
  { to: '/commons', label: 'Boardly Commons', shortLabel: 'Commons' },
  { to: '/formulas', label: 'Formula Vault', shortLabel: 'Formulas' },
  { to: '/material', label: 'Study Material', shortLabel: 'Material' },
  { to: '/aggregate-calculator', label: 'Merit Calculator' },
  { to: '/features', label: 'Features' },
  { to: '/examiners', label: NAKAMA_CAPTAINS_NAME, shortLabel: 'Examiners' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/contact', label: 'Contact' },
];

export function Navbar({ member }: { member: boolean }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const warmMaterial = () => {
    void import('@/pages/material/MaterialLibraryPage').catch(() => {});
    void import('@/pages/material/useMaterialFeed')
      .then(({ materialQuery }) => client.prefetchQuery(materialQuery(user?.uid)))
      .catch(() => {});
  };
  const panel = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const { canChangeTheme, themeSetting, resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const location = useLocation();
  useBodyScrollLock(open, 'public-navbar-drawer');
  useEffect(() => {
    panel.current?.close();
  }, [location.key]);
  useEffect(() => {
    window.dispatchEvent(new Event('boardly:modal-change'));
  }, [open]);
  const close = () => panel.current?.close();
  const links = member
    ? [
        { to: '/dashboard', label: 'Dashboard' },
        { to: '/dashboard/practice', label: 'Practice' },
        ...ALL_NAV_LINKS,
        { to: '/settings', label: 'Settings' },
      ]
    : ALL_NAV_LINKS;
  return (
    <>
      <nav className="bah-links" aria-label="Primary links">
        {ALL_NAV_LINKS.filter(
          (link) => link.shortLabel || link.to === '/pricing' || link.to === '/features',
        ).map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            onPointerDown={link.to === '/material' ? warmMaterial : undefined}
            onFocus={link.to === '/material' ? warmMaterial : undefined}
            onMouseEnter={link.to === '/material' ? warmMaterial : undefined}
          >
            {link.shortLabel || link.label}
          </NavLink>
        ))}
      </nav>
      <button
        type="button"
        className="bah-rb"
        aria-label="Open navigation"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="boardly-navigation"
        onClick={() => {
          panel.current?.showModal();
          setOpen(true);
        }}
      >
        <Menu size={20} />
      </button>
      <dialog
        ref={panel}
        id="boardly-navigation"
        role={open ? 'dialog' : undefined}
        aria-modal={open || undefined}
        className="bah-menu"
        aria-label="Site navigation"
        onClose={(event) => {
          if (!event.currentTarget.open) setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="p-4">
          <div className="flex items-center justify-between">
            <strong>Boardly</strong>
            <button type="button" className="bah-rb" aria-label="Close navigation" onClick={close}>
              <X size={20} />
            </button>
          </div>
          <nav className="flex flex-col my-3" aria-label="All pages">
            {links.map((link) => (
              <NavLink
                end={link.to === '/dashboard'}
                key={link.to}
                to={link.to}
                onPointerDown={link.to === '/material' ? warmMaterial : undefined}
                onFocus={link.to === '/material' ? warmMaterial : undefined}
                onMouseEnter={link.to === '/material' ? warmMaterial : undefined}
                onClick={close}
              >
                {link.label}
              </NavLink>
            ))}
            {!member && (
              <>
                <Link to="/login" onClick={close}>
                  Sign In
                </Link>
                <Link to="/signup" onClick={close}>
                  Get Started
                </Link>
              </>
            )}
          </nav>
          {/* Three-option segmented control: Light, Dark, System */}
          {canChangeTheme && (<div className="pt-2 pb-1 shrink-0 flex justify-center">
            <div
              role="radiogroup"
              aria-label="Appearance"
              className={`inline-flex items-center p-1 rounded-full border text-xs font-medium transition-colors ${
                isDark ? 'bg-white/[0.06] border-white/10' : 'bg-black/[0.05] border-black/10'
              }`}
            >
              {(['light', 'dark', 'system'] as const).map((mode) => {
                const isSelected = themeSetting === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setTheme(mode)}
                    className={`px-3.5 py-1.5 rounded-full capitalize transition-all cursor-pointer text-[13px] ${
                      isSelected
                        ? 'bg-[#D71921] text-white font-semibold shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {mode === 'light' ? 'Light' : mode === 'dark' ? 'Dark' : 'System'}
                  </button>
                );
              })}
            </div>
          </div>)}
        </div>
      </dialog>
    </>
  );
}
export default Navbar;
