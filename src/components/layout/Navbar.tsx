import { createPortal } from 'react-dom';
import { Logo } from '@/components/ui/Logo';
import { buildLoginRedirectUrl, buildSignupRedirectUrl } from '@/utils/routeGuards';
import './mobileMenu.css';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect, useRef, useState } from 'react';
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
      .then(({ materialQuery }) => client.prefetchQuery(materialQuery(user?.uid)))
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
  const [open, setOpen] = useState(false);
  const { canChangeTheme, themeSetting, setTheme } = useTheme();
  const location = useLocation();
  useBodyScrollLock(open, 'public-navbar-drawer');
  useEffect(() => {
    panel.current?.close();
  }, [location.key]);
  useEffect(() => {
    window.dispatchEvent(new Event('boardly:modal-change'));
  }, [open]);
  const close = () => panel.current?.close();
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia('(min-width: 1280px)');
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [open]);

  return (
    <>
      <button type="button" className={triggerClass} aria-label="Open menu"
        aria-haspopup="dialog" aria-expanded={open} aria-controls="boardly-navigation"
        onClick={() => {
          panel.current?.showModal();
          setOpen(true);
        }}>
        <Menu size={20} />
      </button>
      {typeof document !== 'undefined' && createPortal(
        <dialog ref={panel} id="boardly-navigation" aria-label="Site navigation"
          onClick={event => { if (event.target === event.currentTarget) close(); }}
          onClose={event => {
            if (event.currentTarget.open) return;
            setOpen(false);
            const details = event.currentTarget.querySelector('details');
            if (details) details.open = false;
            event.currentTarget.querySelector('nav')?.scrollTo(0, 0);
          }}>
          <div className="bm-top">
            <Link aria-label="Boardly Home" to={member ? '/dashboard' : '/'} onClick={close}>
              <Logo size="navbar" alt="Boardly" className="h-9 w-auto text-white" style={{ color: '#fff' }} />
            </Link>
            <button type="button" aria-label="Close menu" onClick={close}><X size={20} /></button>
          </div>
          <nav aria-label="Mobile navigation">
            {member && <div className="bm-grid">
              <Link to="/dashboard" onClick={close}>Dashboard</Link>
              <Link to="/dashboard/practice" onClick={close}>Practice</Link>
              <Link to="/settings" onClick={close}>Settings</Link>
            </div>}
            {groups.map(([name, links]) => {
              const items = <div className="bm-grid">
                {links.map(([to, label, Icon]) => (
                  <NavLink key={to} to={to} onClick={close}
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
              <Link to={buildLoginRedirectUrl(location.pathname, location.search, location.hash)} onClick={close}>Sign In</Link>
              <Link to={buildSignupRedirectUrl(location.pathname, location.search, location.hash)} onClick={close}>Get Started</Link>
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
