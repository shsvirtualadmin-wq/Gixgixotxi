import React from 'react';

export interface LogoProps extends React.SVGProps<SVGSVGElement> {
  /**
   * Numeric height in pixels (e.g. 30 or 32), or string ('32px'),
   * or preset name ('navbar' | 'footer' | 'sidebar' | 'admin' | 'onboarding')
   */
  size?: number | string | 'navbar' | 'footer' | 'sidebar' | 'admin' | 'onboarding';
  height?: number | string;
  className?: string;
  alt?: string;
  /** Use the tight art bounds in compact headers without changing the original logo geometry. */
  compact?: boolean;
}

export const Logo = React.memo(function Logo({
  size = 'navbar',
  height,
  className = '',
  style,
  alt = 'Boardly',
  compact = false,
  ...rest
}: LogoProps) {
  let resolvedClass = className;
  let inlineHeight: string | undefined = undefined;

  if (height !== undefined) {
    inlineHeight = typeof height === 'number' ? `${height}px` : height;
  } else if (typeof size === 'number') {
    inlineHeight = `${size}px`;
  } else if (size === 'navbar') {
    resolvedClass = `h-[40px] sm:h-[46px] md:h-[48px] ${className}`.trim();
  } else if (size === 'footer') {
    resolvedClass = `h-[44px] sm:h-[52px] ${className}`.trim();
  } else if (size === 'sidebar') {
    resolvedClass = `h-[32px] ${className}`.trim();
  } else if (size === 'admin') {
    resolvedClass = `h-[32px] ${className}`.trim();
  } else if (size === 'onboarding') {
    resolvedClass = `h-[36px] sm:h-[40px] ${className}`.trim();
  } else if (typeof size === 'string') {
    inlineHeight = isNaN(Number(size)) ? size : `${size}px`;
  }

  return (
    <svg
      role="img"
      aria-label={alt}
      data-boardly-logo=""
      data-compact={compact || undefined}
      viewBox="0 0 900 300"
      className={`boardly-brand-logo select-none shrink-0 transition-colors ${resolvedClass}`}
      style={{
        height: inlineHeight,
        width: 'auto',
        maxWidth: '100%',
        aspectRatio: '3 / 1',
        display: 'inline-block',
        verticalAlign: 'middle',
        ...style,
      }}
      {...rest}
    >
      <image href="/bodi-logo.webp" width="900" height="300" />
    </svg>
  );
});

export default Logo;
