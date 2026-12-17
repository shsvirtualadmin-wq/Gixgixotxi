import React from 'react';
import { Logo } from '@/components/ui/Logo';

export interface AppBootSplashProps {
  /** Optional subtle label for screen readers */
  label?: string;
  className?: string;
}

/**
 * Full-screen pre-ready loading screen matching the inline `#b-app-boot-splash`
 * HTML shell in `index.html` so there is zero visual jump or flash of unstyled
 * content while CSS, theme, fonts, and Firebase auth/session initialize.
 */
export const AppBootSplash: React.FC<AppBootSplashProps> = ({
  label = 'Loading Boardly',
  className = '',
}) => {
  const [{ spinDelay, shimmerDelay }] = React.useState(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    return {
      spinDelay: `${-((now % 750) / 1000).toFixed(3)}s`,
      shimmerDelay: `${-((now % 1400) / 1000).toFixed(3)}s`,
    };
  });

  return (
    <div
      id="b-app-boot-splash"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      className={`b-boot-screen ${className}`.trim()}
      style={{
        minHeight: '100dvh',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        boxSizing: 'border-box',
        backgroundColor: 'var(--bg, #f8f9fd)',
        color: 'var(--text, #19182b)',
      }}
    >
      <div
        className="b-boot-center"
        style={{
          width: '100%',
          maxWidth: '340px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '20px',
        }}
      >
        <Logo
          height={44}
          className="b-boot-logo"
          style={{
            display: 'block',
            color: 'var(--text, #19182b)',
            transition: 'none',
          }}
        />

        <div
          className="b-boot-spinner"
          aria-hidden="true"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '9999px',
            border: '2.5px solid color-mix(in_srgb,var(--bodi-accent)_22%,transparent)',
            borderTopColor: 'var(--accent, #6c4dff)',
            animation: `b-spin 0.75s linear infinite`,
            animationDelay: spinDelay,
          }}
        />

        <div
          className="b-boot-skeleton-card"
          aria-hidden="true"
          style={{
            width: '100%',
            borderRadius: '22px',
            padding: '16px',
            boxSizing: 'border-box',
            background: 'var(--surface, #13131a)',
            border: '1px solid var(--border, rgba(255, 255, 255, 0.12))',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              className="b-boot-bar"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '9999px',
                flexShrink: 0,
                animationDelay: shimmerDelay,
              }}
            />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div
                className="b-boot-bar"
                style={{ width: '58%', height: '11px', animationDelay: shimmerDelay }}
              />
              <div
                className="b-boot-bar"
                style={{ width: '36%', height: '9px', animationDelay: shimmerDelay }}
              />
            </div>
          </div>
          <div
            className="b-boot-bar"
            style={{ width: '88%', height: '10px', animationDelay: shimmerDelay }}
          />
          <div
            className="b-boot-bar"
            style={{ width: '64%', height: '10px', animationDelay: shimmerDelay }}
          />
        </div>
      </div>
    </div>
  );
};

export default AppBootSplash;
