import { type ReactNode, type ButtonHTMLAttributes } from 'react';
import { ButtonLineLoader } from './LineLoader';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
  loading?: boolean;
  loadingText?: string;
  progress?: number;
  loadingProgress?: number;
  loadingMessages?: string[];
  successText?: string;
  error?: string | null;
  onRetry?: () => void;
  onCancel?: () => void;
  fullWidth?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  children,
  loading = false,
  loadingText,
  loadingMessages,
  successText,
  error,
  fullWidth = false,
  className = '',
  disabled,
  style,
  ...props
}: ButtonProps) {
  let bg = 'transparent';
  let color = 'var(--text)';
  let border = '1px solid var(--glass-border)';
  let boxShadow = 'none';

  if (variant === 'primary' || variant === 'danger') {
    bg = variant === 'danger' ? '#B91C1C' : 'var(--accent)';
    color = '#FFFFFF';
    border = '1px solid rgba(255, 255, 255, 0.22)';
    boxShadow = variant === 'danger' ? '0 5px 15px #ef44442b' :
      '0 10px 24px -6px rgba(108, 77, 255, 0.45), inset 0 1px 1px rgba(255, 255, 255, 0.28)';
  } else if (variant === 'secondary' || variant === 'outline') {
    bg = 'var(--glass-pill-bg)';
    color = 'var(--text)';
    border = '1px solid var(--glass-border)';
    boxShadow = 'inset 0 1px 1px var(--glass-highlight)';
  } else if (variant === 'ghost') {
    bg = 'transparent';
    color = 'var(--muted)';
    border = '1px solid transparent';
  }

  const height = size === 'sm' ? '36px' : 'var(--study-action-height, 46px)';
  const paddingInline = size === 'sm' ? '14px' : size === 'lg' ? '24px' : '20px';
  const fontSize = size === 'sm' ? '13px' : '14px';

  const activeLabel = loading
    ? loadingText || loadingMessages?.[0] || children
    : children;

  return (
    <button
      {...props}
      data-primary={variant === 'primary'}
      data-complete={!!successText && !loading && !error}
      disabled={disabled || loading}
      aria-busy={loading || props['aria-busy']}
      className={`
        relative overflow-hidden inline-flex items-center justify-center gap-2 rounded-full font-bold
        boardly-motion-control boardly-motion-press cursor-pointer
        disabled:opacity-75 disabled:cursor-not-allowed
        ${fullWidth ? 'w-full' : ''}
        ${className}
      `}
      style={{
        fontFamily: 'var(--font-heading)',
        letterSpacing: '-0.02em',
        lineHeight: '1.1',
        height,
        paddingInline,
        backgroundColor: bg,
        color,
        border,
        fontSize,
        boxShadow,
        ...style,
      }}
    >
      <span>{activeLabel}</span>
      {loading && <ButtonLineLoader />}
    </button>
  );
}
