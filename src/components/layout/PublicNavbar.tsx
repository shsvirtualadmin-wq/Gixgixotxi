import { MobileMenu } from './Navbar';
import { useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { Logo } from '@/components/ui/Logo';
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

export function Navbar() {
  const client = useQueryClient();
  const warmMaterial = () => {
    void import('@/pages/material/MaterialLibraryPage').catch(() => {});
    void import('@/pages/material/useMaterialFeed').then(({materialQuery}) =>
      client.prefetchInfiniteQuery(materialQuery())
    ).catch(() => {});
  };
  const location = useLocation();
  const homeUrl = useHomeUrl();
  const isLinkActive = (to: string) => location.pathname === to;
  const pillElement = (
    <header
      role="banner"
      aria-label="Main Navigation"
      className="boardly-top-nav-pill public-header-glass-bar dark-surface-preserve"
    >
      {/* Left side: Boardly logo/wordmark */}
      <Link
        to={homeUrl}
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
              className={`inline-flex items-center min-h-10 px-2.5 py-1.5 rounded-full text-[13px] font-heading font-medium transition-colors whitespace-nowrap ${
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
          className="h-10 px-4 rounded-full inline-flex items-center justify-center text-xs font-heading font-semibold border border-white/25 text-white bg-white/[0.12] hover:bg-white/[0.20] transition-colors whitespace-nowrap"
        >
          Sign In
        </Link>
        <Link
          to="/signup"
          className="h-10 px-4.5 rounded-full inline-flex items-center justify-center text-xs font-heading font-semibold bg-white text-[var(--bodi-violet-deep)] hover:bg-white/90 transition-colors whitespace-nowrap"
        >
          Get Started
        </Link>
      </div>

      <MobileMenu triggerClass="boardly-top-nav-circle-btn min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-white xl:hidden" warmMaterial={warmMaterial} />
    </header>
  );
  const shellElement = (
    <div className="boardly-nav-shell" data-scroll-hide-top="true">{pillElement}</div>
  );
  return typeof document !== 'undefined'
    ? createPortal(shellElement, document.body)
    : shellElement;
}

export default Navbar;
