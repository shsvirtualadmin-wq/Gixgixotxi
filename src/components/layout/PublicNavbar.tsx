import { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { Menu, X } from 'lucide-react';
import { Logo } from '@/components/ui/Logo';
import { useTheme } from '@/hooks/useTheme';
import { GRAND_LINE_NAME, NAKAMA_CAPTAINS_NAME } from '@/constants/branding';
import { useHomeUrl } from '@/utils/homeUrl';

const ALL_NAV_LINKS = [
  { to: '/rewards', label: 'Rewards' },
  { to: '/grand-line', label: GRAND_LINE_NAME },
  { to: '/mcqs', label: 'Subject MCQs', shortLabel: 'MCQs' },
  { to: '/commons', label: 'Boardly Commons', shortLabel: 'Commons' },
  { to: '/formulas', label: 'Formula Vault', shortLabel: 'Formulas' },
  { to: '/material', label: 'Study Material', shortLabel: 'Material' },
  { to: '/features', label: 'Features' },
  { to: '/examiners', label: NAKAMA_CAPTAINS_NAME, shortLabel: 'Examiners' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/guides', label: 'Guides' },
  { to: '/contact', label: 'Contact' },
];

// Top desktop navbar excludes Grand Line and Rewards buttons to keep it clean and focused
const DESKTOP_NAV_LINKS = ALL_NAV_LINKS.filter(
  (link) => link.to !== '/grand-line' && link.to !== '/rewards'
);

const MOBILE_NAV_GROUPS = [
  { name: 'Study', links: ['/mcqs', '/material', '/formulas', '/guides'] },
  { name: 'Community', links: ['/commons', '/rewards', '/grand-line'] },
  { name: 'Explore', links: ['/pricing', '/features'] },
  { name: 'More', links: ['/examiners', '/contact'] },
];

export function Navbar() {
  const client = useQueryClient();
  const warmMaterial = () => {
    void import('@/pages/material/MaterialLibraryPage').catch(() => {});
    void import('@/pages/material/useMaterialFeed').then(({materialQuery}) =>
      client.prefetchQuery(materialQuery())
    ).catch(() => {});
  };
  const [isMounted, setIsMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [moreLinksOpen, setMoreLinksOpen] = useState(false);
  const { canChangeTheme, themeSetting, resolvedTheme, setTheme } = useTheme();
  const location = useLocation();
  const homeUrl = useHomeUrl();
  const closeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleOpen = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setIsMounted(true);
    // Mount the backdrop fully visible in the same render as the menu.
    setIsOpen(true);
  };

  const handleClose = () => {
    setIsOpen(false);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setIsMounted(false);
    }, 300);
  };

  // Close on route change
  useEffect(() => {
    handleClose();
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, [location.pathname, location.hash]);

  // Close mobile menu cleanly if viewport expands to desktop (xl >= 1280px)
  useEffect(() => {
    if (!isMounted || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) handleClose();
    };
    if (mq.matches) {
      handleClose();
      return;
    }
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [isMounted]);

  // Lock page scroll while mobile menu is open
  useBodyScrollLock(isMounted && isOpen, 'public-navbar-drawer');

  const isLinkActive = (to: string) => {
    if (location.pathname === to) return true;
    if (to === '/commons/about' && (location.pathname === '/commons/about' || location.pathname === '/about-commons')) return true;
    return false;
  };

  const isDark = resolvedTheme === 'dark';

  const pillElement = (
    <header
      role="banner"
      aria-label="Main Navigation"
      className="boardly-top-nav-pill public-header-glass-bar dark-surface-preserve"
    >
      {/* Left side: Boardly logo/wordmark */}
      <Link
        to={homeUrl}
        onClick={handleClose}
        className="flex items-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-full text-white"
        style={{ color: '#FFFFFF' }}
        aria-label="Boardly Home"
      >
        <Logo
          size="navbar"
          className="h-[36px] sm:h-[40px] w-auto text-white"
          style={{ color: '#FFFFFF' }}
          alt="Boardly"
        />
      </Link>

      {/* Center Desktop Navigation */}
      <nav
        aria-label="Primary Links"
        className="hidden xl:flex items-center gap-1 2xl:gap-1.5"
      >
        {DESKTOP_NAV_LINKS.map((link) => {
          const active = isLinkActive(link.to);
          return (
            <Link
              key={link.to}
              onPointerDown={link.to === '/material' ? warmMaterial : undefined}
              onMouseEnter={link.to === '/material' ? warmMaterial : undefined}
              onFocus={link.to === '/material' ? warmMaterial : undefined}
              to={link.to}
              onClick={handleClose}
              className={`px-2.5 py-1.5 rounded-full text-[13px] font-heading font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'text-white font-semibold bg-white/[0.18]'
                  : 'text-white/85 hover:text-white hover:bg-white/[0.10]'
              }`}
            >
              {link.shortLabel || link.label}
            </Link>
          );
        })}
      </nav>

      {/* Right side on Desktop: Sign In & Get Started buttons */}
      <div className="hidden xl:flex items-center gap-2.5 shrink-0">
        <Link
          to="/login"
          onClick={handleClose}
          className="h-9 px-4 rounded-full inline-flex items-center justify-center text-xs font-heading font-semibold border border-white/25 text-white bg-white/[0.12] hover:bg-white/[0.20] transition-colors whitespace-nowrap"
        >
          Sign In
        </Link>
        <Link
          to="/signup"
          onClick={handleClose}
          className="h-9 px-4.5 rounded-full inline-flex items-center justify-center text-xs font-heading font-semibold bg-white text-[#780a14] hover:bg-white/90 transition-colors whitespace-nowrap"
          style={{ color: '#780a14' }}
        >
          Get Started
        </Link>
      </div>

      {/* Right side on Mobile & Mid-size screens (<1280px): 44px translucent white circle Hamburger button */}
      <button
        type="button"
        onClick={() => (isOpen ? handleClose() : handleOpen())}
        aria-label={isOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={isOpen}
        className="boardly-top-nav-circle-btn xl:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        {isOpen ? (
          <X size={20} className="stroke-[2.25]" />
        ) : (
          <Menu size={20} className="stroke-[2.25]" />
        )}
      </button>
    </header>
  );

  const shellElement = (
    <div
      className={`boardly-nav-shell ${isMounted ? 'boardly-nav-shell--open' : ''}`}
      data-boardly-mobile-menu={isMounted ? (isOpen ? 'open' : 'closing') : 'closed'}
      style={isMounted && !isOpen ? { pointerEvents: 'none' } : undefined}
      data-scroll-hide-top={isMounted ? undefined : 'true'}
    >
      {/* Header pill stays mounted in the same container as the mobile menu overlay */}
      {pillElement}

      {/* Mobile Menu Overlay inside the same fixed container anchored at top: var(--ad-h) */}
      {isMounted && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
          className="absolute inset-0 xl:hidden select-none"
        >
          {/* Dimmed backdrop covers only below the ad banner so the top ad stays visible & clickable */}
          <div
            onClick={handleClose}
            className="boardly-menu-backdrop absolute inset-0 z-0 bg-black/55 cursor-pointer"
            aria-hidden="true"
          />

          <div className="boardly-mobile-menu-panel-slot">
            <div
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto relative w-full max-w-lg mx-auto rounded-[28px] sm:rounded-[32px] p-5 sm:p-7 flex flex-col gap-5 glass allow-backdrop-blur boardly-motion-drawer max-h-full overflow-y-auto overscroll-contain"
              style={{
                opacity: isOpen ? 1 : 0,
                transform: isOpen ? 'none' : 'translateY(-6px)',
              }}
            >
              {/* Balanced, compact category navigation with room for account actions. */}
              <div className="grid grid-cols-2 gap-3 py-1 shrink-0">
                {MOBILE_NAV_GROUPS.filter((group) => group.name !== 'More').map((group) => (
                  <section
                    key={group.name}
                    aria-label={group.name}
                    className="min-w-0 rounded-2xl border border-black/10 dark:border-white/10 bg-white/35 dark:bg-black/10 p-3 flex flex-col gap-2"
                  >
                    <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                      {group.name}
                    </h3>
                    <div className="grid grid-cols-2 gap-1">
                      {group.links.map((to) => {
                        const link = ALL_NAV_LINKS.find((item) => item.to === to);
                        if (!link) return null;
                        const active = isLinkActive(link.to);
                        return (
                          <Link
                            key={link.to}
                            onPointerDown={link.to === '/material' ? warmMaterial : undefined}
                            onMouseEnter={link.to === '/material' ? warmMaterial : undefined}
                            onFocus={link.to === '/material' ? warmMaterial : undefined}
                            to={link.to}
                            onClick={handleClose}
                            className={`font-heading text-[14px] sm:text-[15px] leading-tight min-h-[42px] flex items-center px-2.5 py-2 rounded-lg boardly-motion-press tracking-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/25 ${
                              active
                                ? 'text-[var(--accent-red)] font-bold bg-transparent border-0 shadow-none'
                                : isDark
                                  ? 'text-[var(--text)] hover:text-[#D71921] hover:bg-white/[0.07]'
                                  : 'text-[#111827] hover:text-[#D71921] hover:bg-black/[0.04]'
                            }`}
                            style={{ opacity: isOpen ? 1 : 0, transform: isOpen ? 'translateY(0)' : 'translateY(-6px)' }}
                          >
                            {link.shortLabel || link.label}
                          </Link>
                        );
                      })}
                    </div>
                  </section>
                ))}
                <section className="col-span-2 min-w-0 rounded-xl border border-black/10 dark:border-white/10 bg-white/25 dark:bg-black/[0.08] px-3">
                  <button
                    type="button"
                    onClick={() => setMoreLinksOpen((open) => !open)}
                    aria-expanded={moreLinksOpen}
                    className="w-full min-h-[42px] flex items-center justify-between text-sm font-semibold text-[var(--text-muted)] rounded-lg outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/25"
                  >
                    <span>More</span>
                    <span aria-hidden="true" className="text-lg">{moreLinksOpen ? '−' : '+'}</span>
                  </button>
                  {moreLinksOpen && (
                    <div className="grid grid-cols-2 gap-1 pb-2">
                      {MOBILE_NAV_GROUPS.find((group) => group.name === 'More')?.links.map((to) => {
                        const link = ALL_NAV_LINKS.find((item) => item.to === to);
                        if (!link) return null;
                        const active = isLinkActive(link.to);
                        return (
                          <Link
                            key={link.to}
                            to={link.to}
                            onClick={handleClose}
                            className={`font-heading text-[14px] min-h-[42px] flex items-center px-2.5 py-2 rounded-lg boardly-motion-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/25 ${
                              active ? 'text-[var(--accent-red)] font-bold bg-transparent border-0 shadow-none' : 'text-[var(--text)] hover:bg-black/[0.04]'
                            }`}
                          >
                            {link.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              {/* Bottom Auth Buttons & Appearance segmented control */}
              <div
                className={`flex flex-col gap-2 pt-3 shrink-0 border-t ${
                  isDark ? 'border-white/10' : 'border-black/10'
                }`}
              >
                <Link
                  to="/login"
                  onClick={handleClose}
                  className={`w-full flex items-center justify-center rounded-full transition-all text-[14px] font-semibold border text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] active:scale-[0.98] ${
                    isDark
                      ? 'border-white/15 hover:border-white/30 bg-white/[0.05] hover:bg-white/[0.1]'
                      : 'border-black/12 hover:border-black/25 bg-black/[0.04] hover:bg-black/[0.08]'
                  }`}
                  style={{
                    height: '44px',
                    fontFamily: 'var(--font-heading)',
                    letterSpacing: '-0.02em',
                  }}
                >
                  Sign In
                </Link>
                <Link
                  to="/signup"
                  onClick={handleClose}
                  className="w-full flex items-center justify-center rounded-full transition-all text-[14px] font-semibold bg-[#D71921] hover:bg-[#b8141b] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] active:scale-[0.98]"
                  style={{
                    height: '48px',
                    fontFamily: 'var(--font-heading)',
                    letterSpacing: '-0.02em',
                  }}
                >
                  Get Started
                </Link>
                <button
                  type="button"
                  onClick={handleClose}
                  className={`w-full flex items-center justify-center rounded-full transition-all text-[12px] font-medium py-1.5 cursor-pointer ${
                    isDark
                      ? 'text-white/65 hover:text-white hover:bg-white/[0.05]'
                      : 'text-[#4B5563] hover:text-[#111827] hover:bg-black/[0.04]'
                  }`}
                  style={{
                    fontFamily: 'var(--font-heading)',
                    letterSpacing: '-0.01em',
                  }}
                >
                  Continue without an account
                </button>

                {/* Three-option segmented control: Light, Dark, System */}
                {canChangeTheme && (<div className="pt-1 pb-0 shrink-0 flex justify-center">
                  <div
                    role="radiogroup"
                    aria-label="Appearance"
                    className={`inline-flex items-center p-1 rounded-full border text-xs font-medium transition-colors ${
                      isDark
                        ? 'bg-white/[0.06] border-white/10'
                        : 'bg-black/[0.05] border-black/10'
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
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(shellElement, document.body)
    : shellElement;
}

export default Navbar;
