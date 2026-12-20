import { createPortal } from 'react-dom';
import { Logo } from '@/components/ui/Logo';
import { buildLoginRedirectUrl, buildSignupRedirectUrl } from '@/utils/routeGuards';
import './mobileMenu.css';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, X, BookOpen, Calculator, FileText, FlaskConical, Gift, GraduationCap, HelpCircle, Mail, MessagesSquare, Trophy, Wallet, Sparkles } from 'lucide-react';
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
      .then(({ materialQuery }) => client.prefetchInfiniteQuery(materialQuery(user?.uid)))
      .catch(() => {});
  };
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
      <MobileMenu triggerClass="bah-rb" member={member} warmMaterial={warmMaterial} />
    </>
  );
}

const groups = [
  ['Study', [
    ['/mcqs', 'MCQs', HelpCircle], ['/material', 'Material', FileText],
    ['/formulas', 'Formulas', FlaskConical], ['/guides', 'Guides', BookOpen],
    ['/aggregate-calculator', 'Merit Calculator', Calculator],
  ]],
  ['Community', [
    ['/commons', 'Commons', MessagesSquare], ['/rewards', 'Rewards', Gift],
    ['/grand-line', GRAND_LINE_NAME, Trophy],
  ]],
  ['Explore', [
    ['/pricing', 'Pricing', Wallet], ['/features', 'Features', Sparkles],
  ]],
  ['More', [
    ['/examiners', 'Examiners', GraduationCap], ['/contact', 'Contact', Mail],
  ]],
] as const;

export function MobileMenu({ triggerClass, member = false, warmMaterial }: {
  triggerClass: string;
  member?: boolean;
  warmMaterial: () => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const frame = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const { canChangeTheme, themeSetting, setTheme } = useTheme();
  const location = useLocation();

  const clearMotion = useCallback(() => {
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    frame.current = closeTimer.current = null;
  }, []);
  const finishClose = useCallback(() => {
    clearMotion();
    const dialog = panel.current;
    if (!dialog?.open) return;
    dialog.close();
    dialog.dataset.motionState = 'closed';
    const details = dialog.querySelector('details');
    if (details) details.open = false;
    dialog.querySelector('nav')?.scrollTo(0, 0);
    setOpen(false);
  }, [clearMotion]);
  const close = useCallback(() => {
    const dialog = panel.current;
    if (!dialog?.open || dialog.dataset.motionState === 'closing') return;
    const wasOpen = dialog.dataset.motionState === 'open';
    clearMotion();
    if (wasOpen && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.dataset.motionState = 'closing';
      // transitionend handles the usual case; a mobile browser can skip it
      // when the tab goes into the background or the OS changes motion settings.
      closeTimer.current = window.setTimeout(finishClose, 340);
    } else {
      finishClose();
    }
  }, [clearMotion, finishClose]);
  // On route selection release the native dialog's page-wide modal lock
  // immediately. Keep the normal exit animation for Escape/backdrop/close.
  const closeForNavigation = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.altKey || event.ctrlKey || event.shiftKey) return;
    finishClose();
  };
  const show = () => {
    const dialog = panel.current;
    if (!dialog || (dialog.open && dialog.dataset.motionState !== 'closing')) return;
    clearMotion();
    if (dialog.open) {
      dialog.dataset.motionState = 'open';
      return;
    }
    dialog.dataset.motionState = 'opening';
    dialog.showModal();
    setOpen(true);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.dataset.motionState = 'open';
      return;
    }
    // Consecutive frames commit the start style even where older Android
    // browsers don't implement @starting-style or discrete display transitions.
    frame.current = window.requestAnimationFrame(() => {
      frame.current = window.requestAnimationFrame(() => {
        frame.current = null;
        if (dialog.open) dialog.dataset.motionState = 'open';
      });
    });
  };

  useBodyScrollLock(open, 'public-navbar-drawer');
  useEffect(() => { finishClose(); }, [location.key, finishClose]);
  useEffect(() => () => clearMotion(), [clearMotion]);
  useEffect(() => {
    window.dispatchEvent(new Event('boardly:modal-change'));
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia('(min-width: 1280px)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onDesktop = () => { if (desktop.matches) finishClose(); };
    const onReducedMotion = () => {
      if (reducedMotion.matches && panel.current?.dataset.motionState === 'closing') finishClose();
    };
    desktop.addEventListener('change', onDesktop);
    reducedMotion.addEventListener('change', onReducedMotion);
    return () => {
      desktop.removeEventListener('change', onDesktop);
      reducedMotion.removeEventListener('change', onReducedMotion);
      window.dispatchEvent(new Event('boardly:modal-change'));
    };
  }, [open, finishClose]);

  return (
    <>
      <button type="button" className={triggerClass} aria-label="Open menu"
        aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId} onClick={show}>
        <Menu size={20} />
      </button>
      {typeof document !== 'undefined' && createPortal(
        <dialog ref={panel} id={panelId} className="boardly-navigation" aria-label="Site navigation"
          onClick={event => { if (event.target === event.currentTarget) close(); }}
          onCancel={event => { event.preventDefault(); close(); }}
          onTransitionEnd={event => {
            if (event.target === event.currentTarget && event.propertyName === 'opacity' &&
                event.currentTarget.dataset.motionState === 'closing') finishClose();
          }}
          onClose={event => {
            if (event.currentTarget.open) return;
            clearMotion();
            setOpen(false);
          }}>
          <div className="bm-top">
            <Link aria-label="Boardly Home" to={member ? '/dashboard' : '/'} onClick={closeForNavigation}>
              <Logo size="navbar" alt="Boardly" className="h-9 w-auto text-white" />
            </Link>
            <button type="button" aria-label="Close menu" onClick={close}><span className="boardly-close-word" aria-hidden="true">Close</span></button>
          </div>
          <nav aria-label="Mobile navigation">
            {member && <div className="bm-grid">
              <Link to="/dashboard" onClick={closeForNavigation}>Dashboard</Link>
              <Link to="/dashboard/practice" onClick={closeForNavigation}>Practice</Link>
              <Link to="/settings" onClick={closeForNavigation}>Settings</Link>
            </div>}
            {groups.map(([name, links]) => {
              const items = <div className="bm-grid">
                {links.map(([to, label, Icon]) => (
                  <NavLink key={to} to={to} onClick={closeForNavigation}
                    onPointerDown={to === '/material' ? warmMaterial : undefined}
                    onFocus={to === '/material' ? warmMaterial : undefined}>
                    <Icon size={17} aria-hidden="true" />{label}
                  </NavLink>
                ))}
              </div>;
              return name === 'More'
                ? <details key={name}><summary>More</summary>{items}</details>
                : <section key={name}><h3>{name}</h3>{items}</section>;
            })}
            {!member && <div className="bm-actions">
              <Link to={buildLoginRedirectUrl(location.pathname, location.search, location.hash)} onClick={closeForNavigation}>Sign In</Link>
              <Link to={buildSignupRedirectUrl(location.pathname, location.search, location.hash)} onClick={closeForNavigation}>Get Started</Link>
              <button type="button" onClick={close}>Continue without an account</button>
            </div>}
            {canChangeTheme && <div className="bm-theme" role="group" aria-label="Appearance">
              {(['light', 'dark', 'system'] as const).map(mode => (
                <button type="button" key={mode} aria-pressed={mode === themeSetting}
                  onClick={() => setTheme(mode)}>{mode}</button>
              ))}
            </div>}
          </nav>
        </dialog>, document.body
      )}
    </>
  );
}

export default Navbar;
