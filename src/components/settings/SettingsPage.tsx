import React, { useEffect, useRef } from 'react';
import { ChevronLeft, Search } from 'lucide-react';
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
  /** Optional search field above the settings groups */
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
        <div className={`mx-auto flex h-[52px] w-full items-center justify-between gap-2 px-4 pointer-events-none bg-[var(--bg)] ${contentWidthClassName}`}>
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label={t('nav.goBack')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full dashboard-topbar-icon-btn allow-backdrop-blur motion-safe:transition-transform motion-safe:active:scale-95 cursor-pointer pointer-events-auto"
              style={{ color: 'var(--text)' }}
            >
              <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={2} />
            </button>
          ) : (
            <div className="h-11 w-11 shrink-0 pointer-events-none" aria-hidden="true" />
          )}

          <h1
            className="inline-flex items-center justify-center gap-2 min-w-0 flex-1 text-center text-[17px] font-bold leading-tight px-1 py-1.5 pointer-events-auto"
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
            <span className="line-clamp-2 [overflow-wrap:anywhere]">{title}</span>
          </h1>

          {rightAction ? (
            <button
              type="button"
              onClick={rightAction.onClick}
              aria-label={rightAction.label}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full dashboard-topbar-icon-btn allow-backdrop-blur motion-safe:transition-transform motion-safe:active:scale-95 cursor-pointer pointer-events-auto"
              style={{ color: 'var(--text)' }}
            >
              {rightAction.icon}
            </button>
          ) : (
            <div className="h-11 w-11 shrink-0 pointer-events-none" aria-hidden="true" />
          )}
        </div>
      </header>

      {/* Centered content column (16px horizontal padding, max-w 640px) */}
      <main
        className={`mx-auto w-full px-4 pt-4 ${contentWidthClassName}`}
        style={{
          paddingBottom: 'calc(96px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {search && (
          <div role="search" data-settings-search="inline"
            className="mb-5 flex min-h-[52px] w-full items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] ps-4 pe-2 focus-within:border-[var(--accent)] motion-safe:transition-colors">
            <Search className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              inputMode="search"
              value={search.value}
              onChange={event => search.onChange(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape' && search.value && !event.nativeEvent.isComposing) {
                  event.stopPropagation();
                  search.onChange('');
                }
              }}
              placeholder={search.placeholder || t('settings.searchPlaceholder')}
              aria-label={search.placeholder || t('settings.searchPlaceholder')}
              className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-base text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
            />
            {search.value.length > 0 && (
              <button type="button" className="min-h-11 min-w-11 max-w-[40%] px-1 text-sm font-semibold text-[var(--accent-text)] [overflow-wrap:anywhere]"
                onClick={() => {
                  search.onChange('');
                  searchInputRef.current?.focus();
                }}>
                {t('common.clear')}
              </button>
            )}
          </div>
        )}
        {children}
      </main>
    </div>
  );
};
