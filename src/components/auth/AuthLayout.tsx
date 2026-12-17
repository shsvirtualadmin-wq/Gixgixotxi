import './authBrand.css';
import { Logo } from '@/components/ui/Logo';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Sun, Moon, ArrowLeft } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

interface AuthLayoutProps {
  children: ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
  const { canChangeTheme, theme, toggle: toggleTheme } = useTheme();

  return (
    <div
      className="boardly-auth-screen min-h-[100dvh] w-full flex flex-col justify-between relative overflow-x-clip"
    >
      <header className="relative z-10 w-full min-h-14 sm:min-h-16 border-b border-[var(--border)] bg-[var(--surface)] px-4 sm:px-8 flex items-center justify-between gap-3 shrink-0">
        <Link
          to="/"
          className="inline-flex items-center shrink-0 no-underline select-none"
          aria-label="Boardly Home"
        >
          <Logo compact height={22} aria-hidden="true" />
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-4 min-w-0">
          {canChangeTheme && (<button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer border border-[var(--border)]"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>)}
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-xs sm:text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
            style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.01em' }}
          >
            <ArrowLeft size={16} />
            <span>Back to home</span>
          </Link>
        </div>
      </header>

      {/* Centered Scrollable Main Area (16px side padding on phone, max-w-[440px] card on tablet/PC) */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-10 w-full">
        <div className="w-full max-w-[440px] flex flex-col items-center">
          {children}
        </div>
      </main>
    </div>
  );
}
