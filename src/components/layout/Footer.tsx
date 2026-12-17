import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/ui/Logo';
import { GRAND_LINE_NAME } from '@/constants/branding';
import { useHomeUrl, useSessionStatus } from '@/utils/homeUrl';

const socialLinks = [
  { label: "Instagram", href: "https://www.instagram.com/boardlyofficial/", icon: <><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" /></> },
  { label: "Reddit", href: "https://www.reddit.com/user/BoardlyOfficial/", icon: <><path d="M3 12a2 2 0 1 1 3-1.7C7.6 9.2 9.8 8.7 12 8.7s4.4.5 6 1.6a2 2 0 1 1 3 1.7c.1.4.2.8.2 1.3 0 2.8-4.1 5.2-9.2 5.2s-9.2-2.4-9.2-5.2c0-.5.1-.9.2-1.3Z" /><path d="m12 8.7 1.2-5 4.3 1M8.5 14.8c2 1.6 5 1.6 7 0M8 12h.01m7.98 0h.01" /><circle cx="19" cy="5" r="1.5" /></> },
  { label: "Discord", href: "https://discord.gg/crgfsucar", icon: <><path d="M8 6a15 15 0 0 0-3 1.3C3.1 10 2.3 13 2.5 16a14 14 0 0 0 4 2l1-2m8.5-10a15 15 0 0 1 3 1.3c1.9 2.7 2.7 5.7 2.5 8.7a14 14 0 0 1-4 2l-1-2M8 8c2.6-.9 5.4-.9 8 0M7 15.6c3.3 1.3 6.7 1.3 10 0M9 12h.01m5.98 0h.01" /></> },
  { label: "WhatsApp Community", href: "https://chat.whatsapp.com/L3EYfjDXFNOGTzZjAjRuvg", icon: <><path d="m3 21 1.2-4.4a9 9 0 1 1 3.5 3.5L3 21Z" /><path d="M8.2 8.1c.6-.6 1.1-.5 1.4.1l.8 1.5c.2.4.1.7-.3 1l-.5.4a6 6 0 0 0 3.3 3.3l.4-.5c.3-.4.6-.5 1-.3l1.5.8c.6.3.7.8.1 1.4-1 1-3.4.6-5.7-1.7C7.6 11.5 7.2 9.1 8.2 8.1Z" /></> },
];

export function Footer() {
  const [expanded, setExpanded] = useState([false, false, false]);
  const sessionStatus = useSessionStatus();
  const homeUrl = useHomeUrl();
  if (sessionStatus !== 'unauthenticated') {
    return null;
  }

  return (
    <footer
      className="boardly-red-footer relative overflow-hidden isolate w-full mt-auto bg-[#D71921] text-white rounded-t-[36px] sm:rounded-t-[48px] lg:rounded-t-[58px] pt-16 sm:pt-20 lg:pt-24 select-none border-t border-white/25 shadow-[0_-8px_24px_rgba(0,0,0,0.45),inset_0_1.5px_1px_rgba(255,255,255,0.35)]"
      style={{
        backgroundColor: '#D71921',
        width: '100%',
        maxWidth: '100vw',
        overflowX: 'clip',
        boxSizing: 'border-box',
        containerType: 'inline-size',
      }}
    >
      {/* Soft specular sheen line on the top curved edge */}
      <div
        className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 max-w-[800px] h-[1.5px] bg-gradient-to-r from-transparent via-white/45 to-transparent pointer-events-none"
        aria-hidden="true"
      />

      <div className="boardly-container w-full max-w-[1200px] mx-auto px-5 sm:px-6 md:px-8 box-border">
        {/* 4-column grid on desktop, 2 columns on mobile with brand on top */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-10 w-full lg:[grid-template-columns:1.25fr_repeat(3,minmax(0,1fr))] items-start">
          {/* Brand info (Full width on mobile, 1 col on desktop) */}
          <div className="sm:col-span-2 lg:col-span-1 min-w-0">
            <Link to={homeUrl} className="inline-flex items-center mb-5 group text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-lg" aria-label="Boardly Home">
              <Logo
                size="footer"
                className="h-[52px] sm:h-[60px] w-auto max-w-none text-white transition-transform group-hover:scale-[1.02]"
                style={{ maxHeight: 'none' }}
                alt="Boardly"
              />
            </Link>
            <p className="text-sm text-white/90 leading-relaxed mb-3 max-w-xs break-words">
              Boardly: MCQ practice and learning for every student. A project of{' '}
              <a
                href="https://shsvirtualacademy.pro"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white underline font-semibold hover:opacity-90 underline-offset-2 transition-opacity"
              >
                SHS Virtual Academy
              </a>
              .
            </p>
            <div className="text-xs text-white/80 break-words">
              Built with precision for learners across Pakistan.
            </div>
            <nav aria-label="Boardly social links" className="mt-3 flex flex-wrap gap-2">
              {socialLinks.map(({ label, href, icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    {icon}
                  </svg>
                  {label}
                </a>
              ))}
            </nav>
          </div>

          {/* Subjects & Practice -> real /mcqs subject & material hubs */}
          <div className="min-w-0">
            <h4
              className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white mb-4 sm:mb-5 font-heading drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
            >
              <span className="hidden sm:inline">Subjects &amp; Practice</span>
              <button type="button" aria-expanded={expanded[0]} aria-controls={'footer-group-0'}
                className="flex w-full min-h-11 items-center justify-between text-left sm:hidden"
                onClick={() => setExpanded(old => old.map((value, index) => index === 0 ? !value : value))}>
                Subjects &amp; Practice <span aria-hidden="true">{expanded[0] ? '−' : '+'}</span>
              </button>
            </h4>
            <ul id="footer-group-0" className={`space-y-2.5 text-sm text-white/85 sm:block ${expanded[0] ? 'block' : 'hidden'}`}>
              <li>
                <Link to="/mcqs/mathematics" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Mathematics
                </Link>
              </li>
              <li>
                <Link to="/mcqs/physics" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Physics
                </Link>
              </li>
              <li>
                <Link to="/mcqs/chemistry" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Chemistry
                </Link>
              </li>
              <li>
                <Link to="/mcqs/biology" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Biology
                </Link>
              </li>
              <li>
                <Link to="/mcqs/computer-science" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Computer Science
                </Link>
              </li>
              <li>
                <Link to="/mcqs" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  All Subject MCQs
                </Link>
              </li>
              <li>
                <Link to="/aggregate-calculator" className="hover:text-white hover:underline">Aggregate calculator</Link>
              </li>
              <li>
                <Link to="/material" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Study Material Library
                </Link>
              </li>
            </ul>
          </div>

          {/* Platform -> /features, /commons, /commons/about, /kobans, /pricing, /examiners, /grand-line, /how-it-works, /contact */}
          <div className="min-w-0">
            <h4
              className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white mb-4 sm:mb-5 font-heading drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
            >
              <span className="hidden sm:inline">Platform</span>
              <button type="button" aria-expanded={expanded[1]} aria-controls={'footer-group-1'}
                className="flex w-full min-h-11 items-center justify-between text-left sm:hidden"
                onClick={() => setExpanded(old => old.map((value, index) => index === 1 ? !value : value))}>
                Platform <span aria-hidden="true">{expanded[1] ? '−' : '+'}</span>
              </button>
            </h4>
            <ul id="footer-group-1" className={`space-y-2.5 text-sm text-white/85 sm:block ${expanded[1] ? 'block' : 'hidden'}`}>
              <li>
                <Link to="/features" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Platform features
                </Link>
              </li>
              <li>
                <Link to="/how-it-works" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  How Boardly Works
                </Link>
              </li>
              <li>
                <Link to="/commons" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Boardly Commons
                </Link>
              </li>
              <li>
                <Link to="/rewards" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words font-semibold">
                  Rewards
                </Link>
              </li>
              <li>
                <Link to="/kobans" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  About Kobans
                </Link>
              </li>
              <li>
                <Link to="/pricing" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Pricing &amp; plans
                </Link>
              </li>
              <li>
                <Link to="/examiners" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Boardly Examiners
                </Link>
              </li>
              <li>
                <Link to="/grand-line" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  {GRAND_LINE_NAME} (Public Mocks)
                </Link>
              </li>
              <li>
                <Link to="/guides" className="hover:text-white hover:underline">Guides</Link>
              </li>
              <li>
                <button type="button" className="hover:text-white hover:underline" onClick={() => window.dispatchEvent(new Event('boardly:cookie-settings'))}>Cookie settings</button>
              </li>
              <li>
                <Link to="/contact" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Contact support
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal & trust -> /about, /faq, /guidelines, /privacy, /terms */}
          <div className="min-w-0">
            <h4
              className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white mb-4 sm:mb-5 font-heading drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
            >
              <span className="hidden sm:inline">Legal &amp; trust</span>
              <button type="button" aria-expanded={expanded[2]} aria-controls={'footer-group-2'}
                className="flex w-full min-h-11 items-center justify-between text-left sm:hidden"
                onClick={() => setExpanded(old => old.map((value, index) => index === 2 ? !value : value))}>
                Legal &amp; trust <span aria-hidden="true">{expanded[2] ? '−' : '+'}</span>
              </button>
            </h4>
            <ul id="footer-group-2" className={`space-y-2.5 text-sm text-white/85 sm:block ${expanded[2] ? 'block' : 'hidden'}`}>
              <li>
                <Link to="/about" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  About Boardly
                </Link>
              </li>
              <li>
                <Link to="/faq" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  FAQ
                </Link>
              </li>
              <li>
                <Link to="/guidelines" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Community guidelines
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Privacy policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words">
                  Terms of service
                </Link>
              </li>
              <li>
                <a
                  href="https://shsvirtualacademy.pro"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white hover:underline hover:translate-x-0.5 transition-all duration-200 inline-block break-words"
                >
                  SHS Virtual Academy &rarr;
                </a>
              </li>
              <li>
                <span className="text-xs text-white/80 block break-words mt-1">
                  Not affiliated with any university official testing body.
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* Thin semi-transparent gradient line separating columns from bottom bar */}
        <div
          className="w-full my-8 sm:my-10 h-[1px] bg-gradient-to-r from-transparent via-white/25 to-transparent"
          aria-hidden="true"
        />

        {/* Copyright and contact info */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-white/90 pb-4">
          <div className="break-words">
            &copy; {new Date().getFullYear()} Boardly. All rights reserved.
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3 sm:gap-4 break-words">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span>Phone / WhatsApp:</span>
              <a href="tel:+923058969050" className="hover:text-white hover:underline underline-offset-2">
                0305 8969050
              </a>
              <span className="opacity-75">(</span>
              <a
                href="https://wa.me/923058969050"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white underline underline-offset-2 font-medium"
              >
                WhatsApp
              </a>
              <span className="opacity-75">)</span>
            </div>
            <span className="opacity-60 hidden sm:inline">&bull;</span>
            <a href="mailto:support@boardly.cfd" className="hover:text-white hover:underline underline-offset-2">
              support@boardly.cfd
            </a>
            <span className="opacity-60 hidden sm:inline">&bull;</span>
            <span>Asia/Karachi (PKT)</span>
          </div>
        </div>
      </div>

      {/* Display the same canonical logo at footer scale without font measurement. */}
      <div className="w-full flex items-center justify-center px-4 pt-2 pb-[calc(88px+env(safe-area-inset-bottom,0px))] pointer-events-none">
        <Logo compact height="auto" className="text-white" style={{ width: 'min(92%, 68rem)' }} aria-hidden="true" />
      </div>
    </footer>
  );
}

export default Footer;
