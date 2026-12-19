import React, { useEffect, useRef } from 'react';
import { ChevronLeft, Search, X } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

export interface SettingsPageProps {
  title: string;
  /** Optional leading icon rendered inside the centered header title pill */
  titleIcon?: React.ReactNode;
  onBack?: () => void;
  rightAction?: {
    icon: React.ReactNode;
    label: string;
    onClick: () => void;
  };
  /** Optional floating bottom "Search settings" pill */
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
  };
  /** When embedded inside an overlay/drawer (e.g. More tab), uses its own scroll container */
  scrollContainer?: 'window' | 'self';
  /** Optional responsive max-width class for a wider content layout. */
  contentWidthClassName?: string;
  children: React.ReactNode;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  title,
  titleIcon,
  onBack,
  rightAction,
  search,
  scrollContainer = 'window',
  contentWidthClassName = 'max-w-[640px]',
  children,
}) => {
  const { t } = useLanguage();
  const selfScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Always start at scrollTop = 0 when entering a settings page/sub-page
  useEffect(() => {
    if (scrollContainer === 'self') {
      if (selfScrollRef.current) {
        selfScrollRef.current.scrollTop = 0;
      }
      return;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [title, scrollContainer]);

  const containerClass =
    scrollContainer === 'self'
      ? 'h-full max-h-[100dvh] overflow-y-auto overscroll-contain'
      : 'min-h-[100dvh]';

  return (
    <div
      ref={scrollContainer === 'self' ? selfScrollRef : undefined}
      data-scroll-chrome-container={scrollContainer === 'self' ? 'true' : undefined}
      className={`${containerClass} w-full overflow-x-hidden`}
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
      }}
    >
      {/* Floating transparent top bar — zero full-width rectangular strip behind pills */}
      <header
        data-scroll-hide-top="true"
        className="sticky top-0 z-30 w-full pointer-events-none bg-transparent border-0 shadow-none backdrop-blur-none"
        style={{
          paddingTop: 'calc(8px + env(safe-area-inset-top, 0px))',
          paddingBottom: '4px',
        }}
      >
        <div className={`mx-auto flex h-[52px] w-full items-center justify-between gap-3 px-4 pointer-events-none bg-transparent ${contentWidthClassName}`}>
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label={t('nav.goBack')}
              className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full dashboard-topbar-icon-btn allow-backdrop-blur transition-all active:scale-95 cursor-pointer pointer-events-auto"
              style={{ color: 'var(--text)' }}
            >
              <ChevronLeft className="h-5 w-5" strokeWidth={2} />
            </button>
          ) : (
            <div className="h-[40px] w-[40px] shrink-0 pointer-events-none" aria-hidden="true" />
          )}

          <h1
            className="inline-flex items-center justify-center gap-2 min-w-0 max-w-[68%] truncate text-center text-[16px] font-semibold leading-tight px-4 py-1.5 rounded-full dashboard-topbar-pill allow-backdrop-blur pointer-events-auto"
            style={{
              color: 'var(--text)',
              fontFamily: 'var(--font-sans, var(--font-heading), system-ui, sans-serif)',
            }}
          >
            {titleIcon && (
              <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]">
                {titleIcon}
              </span>
            )}
            <span className="truncate">{title}</span>
          </h1>

          {rightAction ? (
            <button
              type="button"
              onClick={rightAction.onClick}
              aria-label={rightAction.label}
              className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full dashboard-topbar-icon-btn allow-backdrop-blur transition-all active:scale-95 cursor-pointer pointer-events-auto"
              style={{ color: 'var(--text)' }}
            >
              {rightAction.icon}
            </button>
          ) : (
            <div className="h-[40px] w-[40px] shrink-0 pointer-events-none" aria-hidden="true" />
          )}
        </div>
      </header>

      {/* Centered content column (16px horizontal padding, max-w 640px) */}
      <main
        className={`mx-auto w-full px-4 pt-4 ${contentWidthClassName}`}
        style={{
          paddingBottom: search
            ? 'calc(56px + 16px + 24px + 16px + env(safe-area-inset-bottom, 0px))'
            : 'calc(40px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {children}
      </main>

      {/* Floating bottom "Search settings" pill — zero full-width fade scrim behind it */}
      {search && (
        <div
          data-scroll-hide-bottom="true"
          className="pointer-events-none fixed left-1/2 -translate-x-1/2 bottom-0 z-20 w-[min(608px,calc(100vw-32px))] bg-transparent border-0 shadow-none backdrop-blur-none"
          style={{
            paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          <div className="pointer-events-auto w-full">
            <div
              onClick={() => searchInputRef.current?.focus()}
              className="settings-search-pill dashboard-topbar-pill allow-backdrop-blur flex h-[54px] w-full items-center gap-3 rounded-full px-5 transition-[border-color,box-shadow] duration-150"
            >
              <Search
                className="h-5 w-5 shrink-0"
                style={{ color: 'var(--text-muted)' }}
                strokeWidth={2}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={search.value}
                onChange={(e) => search.onChange(e.target.value)}
                placeholder={search.placeholder || t('settings.searchPlaceholder')}
                aria-label={search.placeholder || t('settings.searchPlaceholder')}
                className="settings-search-input h-full min-w-0 flex-1 text-[16px] placeholder:text-[var(--text-muted)]"
                style={{
                  color: 'var(--text)',
                  background: 'transparent',
                  border: 0,
                  outline: 0,
                  boxShadow: 'none',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  borderRadius: 'inherit',
                  font: 'inherit',
                }}
              />
              {search.value.trim().length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    search.onChange('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label={t('common.clear')}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity active:opacity-70 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
