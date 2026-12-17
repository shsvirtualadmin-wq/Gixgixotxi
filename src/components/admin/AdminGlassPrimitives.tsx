import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AlertTriangle, Eye, Filter, RefreshCw, Search, X } from 'lucide-react';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';

/* ============================================================================
 * 0. SHARED HOOKS
 * ========================================================================== */

export function useDebouncedValue<T>(value: T, delayMs = 400): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Retained for API compatibility with existing callers; the redesigned
 * Super Admin buttons use crisp CSS press/shimmer transitions instead of
 * dynamic touch-bubble DOM overlays.
 */
export function useAdminButtonBubble(_enabled: boolean): void {
  // Intentionally no-op in the redesigned Super Admin UI
}

/**
 * Retained for API compatibility; the dot-matrix canvas replaces glowing blobs.
 */
export const AdminAmbientBubbles = memo(function AdminAmbientBubbles(_props: {
  enabled: boolean;
}) {
  return null;
});

/* ============================================================================
 * 1. TYPOGRAPHY & PAGE HEADER
 * ========================================================================== */

export interface DotHeadingProps {
  as?: 'h1' | 'h2' | 'h3' | 'div';
  size?: 'hero' | 'page' | 'section' | 'metric';
  className?: string;
  children: React.ReactNode;
}

export const DotHeading = memo(function DotHeading({
  as: Tag = 'h1',
  size = 'page',
  className = '',
  children,
}: DotHeadingProps) {
  const sizeClass =
    size === 'hero'
      ? 'text-[34px] sm:text-[42px] leading-[1.05]'
      : size === 'page'
        ? 'text-[26px] sm:text-[34px] leading-[1.08]'
        : size === 'metric'
          ? 'text-[28px] sm:text-[32px] leading-[1.08]'
          : 'text-[18px] sm:text-[21px] leading-[1.18]';

  return <Tag className={`ag-dot-heading ${sizeClass} ${className}`}>{children}</Tag>;
});

export const MonoLabel = memo(function MonoLabel({
  children,
  className = '',
  as: Tag = 'span',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'span' | 'div' | 'p' | 'label';
}) {
  return <Tag className={`ag-mono-label ${className}`}>{children}</Tag>;
});

export const AdminPageHeader = memo(function AdminPageHeader({
  title,
  subtitle,
  actions,
  showStudentView = true,
  className = '',
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  showStudentView?: boolean;
  className?: string;
}) {
  return (
    <div className={`sa-hd ${className}`}>
      <div className="min-w-0">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {actions}
        {showStudentView && (
          <Link to="/dashboard" className="sa-bt sa-so">
            <Eye size={15} aria-hidden="true" />
            <span>Student view</span>
          </Link>
        )}
      </div>
    </div>
  );
});

/* ============================================================================
 * 2. CARD SURFACE
 * ========================================================================== */

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'glass' | 'hero' | 'flat';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

export const GlassCard = memo(function GlassCard({
  variant = 'glass',
  padding = 'md',
  className = '',
  children,
  ...rest
}: GlassCardProps) {
  const padClass =
    padding === 'none'
      ? ''
      : padding === 'sm'
        ? 'p-3.5 sm:p-4'
        : padding === 'lg'
          ? 'p-5 sm:p-6'
          : 'p-4 sm:p-5';

  const surfaceClass =
    variant === 'flat'
      ? 'ag-flat-card rounded-[20px]'
      : variant === 'hero'
        ? 'sa-cd'
        : 'ag-glass-card rounded-[22px]';

  return (
    <div className={`${surfaceClass} ${padClass} ${className}`} {...rest}>
      {children}
    </div>
  );
});

/* ============================================================================
 * 3. PILL BUTTONS (.sa-bt / .ag-ios-btn)
 * ========================================================================== */

export type AdminButtonVariant =
  | 'primary'
  | 'accent'
  | 'secondary'
  | 'ghost'
  | 'pill'
  | 'icon'
  | 'danger'
  | 'dangerSolid'
  | 'done';

export interface AdminButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AdminButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  loading?: boolean;
  children: React.ReactNode;
}

export const AdminButton = memo(function AdminButton({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  loading = false,
  className = '',
  disabled,
  type = 'button',
  children,
  ...rest
}: AdminButtonProps) {
  const variantClass =
    variant === 'primary'
      ? 'ag-ios-btn--primary'
      : variant === 'accent'
        ? 'ag-ios-btn--accent'
        : variant === 'ghost'
          ? 'ag-ios-btn--ghost'
          : variant === 'pill'
            ? 'ag-ios-btn--pill'
            : variant === 'icon'
              ? 'ag-ios-btn--icon !w-10 !h-10 !min-w-[40px] !min-h-[40px] !p-0'
              : variant === 'danger'
                ? 'ag-ios-btn--danger'
                : variant === 'dangerSolid'
                  ? 'ag-ios-btn--danger-solid'
                  : variant === 'done'
                    ? 'sa-dd'
                    : 'ag-ios-btn--secondary';

  const sizeClass =
    size === 'sm'
      ? '!min-h-[34px] !px-3 !py-1.5 !text-[12px]'
      : size === 'lg'
        ? '!min-h-[44px] !px-5 !py-2.5 !text-[14px]'
        : '';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`ag-ios-btn ${variantClass} ${sizeClass} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

/* ============================================================================
 * 4. STATUS PILL (.sa-p / .ag-pill)
 * ========================================================================== */

export type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export interface PillProps {
  tone?: PillTone;
  children: React.ReactNode;
  className?: string;
  title?: string;
}

export const Pill = memo(function Pill({
  tone = 'neutral',
  children,
  className = '',
  title,
}: PillProps) {
  const toneClass =
    tone === 'success'
      ? 'ag-pill--success'
      : tone === 'warning'
        ? 'ag-pill--warning'
        : tone === 'danger'
          ? 'ag-pill--danger'
          : tone === 'accent' || tone === 'info'
            ? 'ag-pill--accent'
            : 'ag-pill--neutral';

  return (
    <span title={title} className={`ag-pill ${toneClass} ${className}`}>
      {children}
    </span>
  );
});

/* ============================================================================
 * 5. SEGMENTED CONTROL (.sa-seg / .ag-segmented)
 * ========================================================================== */

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  badge?: number;
  count?: number;
  testId?: string;
  icon?: React.ReactNode;
}

export interface SegmentedProps<T extends string = string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function Segmented<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel = 'Filter options',
  className = '',
}: SegmentedProps<T>) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={`ag-segmented ${className}`}>
      {options.map((opt) => {
        const active = opt.value === value;
        const badgeCount = typeof opt.badge === 'number' ? opt.badge : opt.count;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active ? '1' : '0'}
            data-testid={opt.testId}
            onClick={() => onChange(opt.value)}
            className="ag-segmented-item"
          >
            {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
            <span>{opt.label}</span>
            {typeof badgeCount === 'number' && badgeCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--sa-wnb)] text-[var(--sa-wn)] ag-tabular">
                {badgeCount}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * 6. STAT STRIP (.sa-st / .sa-sc)
 * ========================================================================== */

export interface AdminStatTileItem {
  label: string;
  value: React.ReactNode;
  sublabel?: string;
  tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
}

export const AdminStatGrid = memo(function AdminStatGrid({
  items,
  className = '',
}: {
  items: AdminStatTileItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  const valueToneClass = (tone?: AdminStatTileItem['tone']) => {
    if (tone === 'accent') return '!text-[var(--sa-a1)]';
    if (tone === 'success') return '!text-[var(--sa-ok)]';
    if (tone === 'warning') return '!text-[var(--sa-wn)]';
    if (tone === 'danger') return '!text-[var(--sa-bd)]';
    return '';
  };

  return (
    <div className={`sa-st ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="sa-sc min-w-[128px]">
          <b className={valueToneClass(item.tone)}>{item.value}</b>
          <span className="block mt-0.5">{item.label}</span>
          {item.sublabel && (
            <span className="block text-[11px] opacity-80 mt-0.5 truncate">{item.sublabel}</span>
          )}
        </div>
      ))}
    </div>
  );
});

/* ============================================================================
 * 7. SEARCH & FILTER BAR, ERROR & EMPTY STATES
 * ========================================================================== */

export interface AdminSearchFilterBarProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  onOpenFilters?: () => void;
  activeFilterCount?: number;
  filterLabel?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}

export const AdminSearchFilterBar = memo(function AdminSearchFilterBar({
  value,
  onChange,
  placeholder = 'Search…',
  onOpenFilters,
  activeFilterCount = 0,
  filterLabel = 'Filters',
  rightSlot,
  className = '',
}: AdminSearchFilterBarProps) {
  return (
    <div className={`flex items-center gap-2 flex-wrap sm:flex-nowrap min-w-0 ${className}`}>
      <div className="relative flex-1 min-w-[200px]">
        <Search
          size={16}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--sa-mu)]"
        />
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="sa-input !pl-10 !pr-9 !bg-[var(--sa-cd)]"
        />
        {value.trim().length > 0 && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--sa-mu)] hover:text-[var(--sa-ink)] cursor-pointer"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {onOpenFilters && (
        <AdminButton
          variant="secondary"
          onClick={onOpenFilters}
          className="shrink-0"
          aria-label={
            activeFilterCount > 0 ? `${filterLabel} (${activeFilterCount} active)` : filterLabel
          }
        >
          <Filter size={15} />
          <span>{filterLabel}</span>
          {activeFilterCount > 0 && (
            <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[var(--sa-pr1,#6c4dff)] text-white text-[10px] font-bold leading-none ag-tabular">
              {activeFilterCount}
            </span>
          )}
        </AdminButton>
      )}
      {rightSlot}
    </div>
  );
});

export const AdminErrorRetryCard = memo(function AdminErrorRetryCard({
  title = 'Failed to load data',
  message,
  onRetry,
  retrying = false,
}: {
  title?: string;
  message?: string | null;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <GlassCard padding="lg" className="text-center flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-2xl bg-[var(--sa-bdb)] text-[var(--sa-bd)] flex items-center justify-center">
        <AlertTriangle size={22} />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-[16px] font-bold text-[var(--sa-ink)]">{title}</h3>
        {message && (
          <p className="text-[13px] text-[var(--sa-mu)] leading-relaxed">{message}</p>
        )}
      </div>
      <AdminButton variant="primary" onClick={onRetry} disabled={retrying}>
        <RefreshCw size={15} className={retrying ? 'animate-spin' : ''} />
        <span>{retrying ? 'Retrying…' : 'Try again'}</span>
      </AdminButton>
    </GlassCard>
  );
});

export const AdminEmptyState = memo(function AdminEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <GlassCard padding="lg" className="text-center flex flex-col items-center gap-3">
      {icon && (
        <div className="w-12 h-12 rounded-2xl bg-[var(--sa-sf)] text-[var(--sa-mu)] flex items-center justify-center">
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-md">
        <h3 className="text-[16px] font-bold text-[var(--sa-ink)]">{title}</h3>
        {description && (
          <p className="text-[13px] text-[var(--sa-mu)] leading-relaxed">{description}</p>
        )}
      </div>
      {action && (
        <div className="pt-1 flex flex-wrap items-center justify-center gap-2">{action}</div>
      )}
    </GlassCard>
  );
});

/* ============================================================================
 * 8. OVERLAY MODAL (CENTERED DESKTOP / BOTTOM-SHEET MOBILE), POPOVER & CONFIRM
 * ========================================================================== */

export interface AdminOverlayProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  mode?: 'modal' | 'sheet' | 'popover';
  anchorEl?: HTMLElement | null;
  align?: 'left' | 'right';
  maxWidthClass?: string;
  ariaLabel?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function AdminOverlay({
  open,
  onClose,
  title,
  subtitle,
  mode = 'modal',
  anchorEl,
  align = 'right',
  maxWidthClass = 'max-w-[480px]',
  ariaLabel,
  footer,
  children,
}: AdminOverlayProps) {
  const { theme } = useAdminTheme();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    left: number;
    width?: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open || mode !== 'popover' || !anchorEl || typeof window === 'undefined') {
      setPopoverCoords(null);
      return;
    }

    const updatePosition = () => {
      const rect = anchorEl.getBoundingClientRect();
      const panelWidth = Math.max(220, Math.min(300, panelRef.current?.offsetWidth || 240));
      const panelHeight = panelRef.current?.offsetHeight || 240;
      const margin = 10;

      let left = align === 'right' ? rect.right - panelWidth : rect.left;
      left = Math.max(margin, Math.min(left, window.innerWidth - panelWidth - margin));

      let top = rect.bottom + 8;
      if (top + panelHeight > window.innerHeight - margin && rect.top - panelHeight - 8 > margin) {
        top = rect.top - panelHeight - 8;
      } else {
        top = Math.min(top, Math.max(margin, window.innerHeight - panelHeight - margin));
      }

      setPopoverCoords({
        top: Math.round(top),
        left: Math.round(left),
        width:
          align === 'left' && rect.width > 220
            ? Math.min(rect.width, window.innerWidth - 20)
            : undefined,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, mode, anchorEl, align]);

  if (!open || typeof document === 'undefined') return null;

  if (mode === 'popover') {
    return createPortal(
      <div
        data-admin-portal="true"
        data-admin-glass-portal="1"
        data-admin-theme={theme}
        data-admin-overlay="popover"
        className="fixed inset-0 z-[9998]"
      >
        <div
          aria-hidden="true"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }}
          className="fixed inset-0 bg-black/25"
        />
        <div
          ref={panelRef}
          role="menu"
          aria-label={ariaLabel || title || 'Actions menu'}
          onClick={(e) => e.stopPropagation()}
          className="ag-popover-panel fixed p-1.5 flex flex-col gap-0.5 max-h-[75dvh] overflow-y-auto"
          style={{
            zIndex: 9999,
            top: popoverCoords ? `${popoverCoords.top}px` : '80px',
            left: popoverCoords ? `${popoverCoords.left}px` : '16px',
            minWidth: popoverCoords?.width ? `${popoverCoords.width}px` : '228px',
            maxWidth: 'calc(100vw - 20px)',
          }}
        >
          {title && (
            <div className="px-3 py-2 border-b border-[var(--sa-ln)] mb-1">
              <div className="ag-mono-label text-[10px]">{title}</div>
              {subtitle && (
                <div className="text-[12px] text-[var(--sa-mu)] truncate mt-0.5">{subtitle}</div>
              )}
            </div>
          )}
          {children}
        </div>
      </div>,
      document.body
    );
  }

  const isSheet = mode === 'sheet';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || title || 'Admin dialog'}
      data-fullscreen-modal="true"
      data-admin-portal="true"
      data-admin-glass-portal="1"
      data-admin-theme={theme}
      data-admin-overlay={mode}
      className={`sa-modal-wrap fixed inset-0 z-[9999] flex ${
        isSheet ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
    >
      <div
        aria-hidden="true"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
        className="ag-overlay-backdrop"
      />
      <div
        onClick={(e) => e.stopPropagation()}
        className={`ag-overlay-panel w-full ${maxWidthClass} ${
          isSheet
            ? 'rounded-t-[28px] rounded-b-none border-b-0 max-h-[90dvh] pb-[calc(18px+env(safe-area-inset-bottom,0px))]'
            : 'max-h-[90dvh]'
        } flex flex-col overflow-hidden`}
      >
        {(title || subtitle) && (
          <div className="px-6 pt-5 pb-3 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              {title && (
                <h2 className="ag-dot-heading text-[22px] sm:text-[24px] leading-tight truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-[12.5px] text-[var(--sa-mu)] truncate mt-1">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="w-[34px] h-[34px] rounded-full border-0 bg-[var(--sa-sf)] hover:bg-[var(--sa-sf2)] text-[var(--sa-ink)] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X size={16} />
            </button>
          </div>
        )}

        <div className="px-6 py-3 overflow-y-auto overscroll-contain flex-1 min-h-0">
          {children}
        </div>

        {footer && (
          <div className="px-6 py-4 border-t border-[var(--sa-ln)] flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export interface AdminPopoverMenuItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  href?: string;
  download?: boolean;
  onSelect?: () => void;
}

export function AdminPopoverMenu({
  open,
  onClose,
  anchorEl,
  align = 'right',
  title,
  subtitle,
  items,
}: {
  open: boolean;
  onClose: () => void;
  anchorEl: HTMLElement | null;
  align?: 'left' | 'right';
  title?: string;
  subtitle?: string;
  items: AdminPopoverMenuItem[];
}) {
  return (
    <AdminOverlay
      open={open}
      onClose={onClose}
      mode="popover"
      anchorEl={anchorEl}
      align={align}
      title={title}
      subtitle={subtitle}
    >
      {items.map((item) => {
        const baseClasses = `w-full min-h-[40px] px-3 py-2 rounded-[12px] flex items-center gap-2.5 text-[13px] font-semibold text-left transition-colors cursor-pointer ${
          item.danger
            ? 'text-[var(--sa-bd)] hover:bg-[var(--sa-bdb)]'
            : 'text-[var(--sa-ink)] hover:bg-[var(--sa-sf)]'
        }`;
        if (item.href) {
          return (
            <a
              key={item.id}
              href={item.href}
              download={item.download}
              role="menuitem"
              onClick={() => {
                onClose();
                item.onSelect?.();
              }}
              className={`${baseClasses} no-underline`}
            >
              {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.label}</span>
                {item.description && (
                  <span className="block text-[11px] font-normal text-[var(--sa-mu)] truncate">
                    {item.description}
                  </span>
                )}
              </span>
            </a>
          );
        }
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect?.();
            }}
            className={`${baseClasses} disabled:opacity-45`}
          >
            {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{item.label}</span>
              {item.description && (
                <span className="block text-[11px] font-normal text-[var(--sa-mu)] truncate">
                  {item.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </AdminOverlay>
  );
}

export function AdminConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = true,
  busy = false,
  confirmDisabled = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <AdminOverlay
      open={open}
      onClose={busy ? () => {} : onClose}
      mode="modal"
      title={title}
      maxWidthClass="max-w-[460px]"
      footer={
        <>
          <AdminButton variant="ghost" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </AdminButton>
          <AdminButton
            variant={danger ? 'dangerSolid' : 'accent'}
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
          >
            {busy ? 'Working…' : confirmLabel}
          </AdminButton>
        </>
      }
    >
      <div className="space-y-3">
        {description && (
          <p className="text-[13.5px] text-[var(--sa-mu)] leading-relaxed">{description}</p>
        )}
        {children}
      </div>
    </AdminOverlay>
  );
}

/* ============================================================================
 * 9. FIELD & STICKY ACTION BAR
 * ========================================================================== */

export interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  rawKey?: string;
  error?: string | null;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const Field = memo(function Field({
  label,
  htmlFor,
  hint,
  rawKey,
  error,
  required,
  className = '',
  children,
}: FieldProps) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <label htmlFor={htmlFor} className="text-[12px] font-semibold text-[var(--sa-mu)]">
          {label}
          {required && <span className="text-[var(--sa-bd)] ml-0.5">*</span>}
        </label>
        {rawKey && (
          <span className="text-[10.5px] font-mono text-[var(--sa-mu)] opacity-75">{rawKey}</span>
        )}
      </div>
      {children}
      {error ? (
        <p className="text-[12px] text-[var(--sa-bd)] font-semibold">{error}</p>
      ) : hint ? (
        <p className="text-[11.5px] text-[var(--sa-mu)] leading-snug">{hint}</p>
      ) : null}
    </div>
  );
});

export interface StickyActionBarProps {
  visible: boolean;
  message?: string;
  saving?: boolean;
  saveLabel?: string;
  onSave: () => void;
  onDiscard?: () => void;
  discardLabel?: string;
  onResetDefaults?: () => void;
  resetLabel?: string;
  disabled?: boolean;
  extraActions?: React.ReactNode;
}

export const StickyActionBar = memo(function StickyActionBar({
  visible,
  message = 'You have unsaved changes',
  saving = false,
  saveLabel = 'Save changes',
  onSave,
  onDiscard,
  discardLabel = 'Discard',
  onResetDefaults,
  resetLabel = 'Reset to defaults',
  disabled = false,
  extraActions,
}: StickyActionBarProps) {
  const { theme } = useAdminTheme();

  if (!visible || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-admin-portal="true"
      data-admin-glass-portal="1"
      data-admin-theme={theme}
      role="region"
      aria-label="Unsaved changes bar"
      className="fixed left-1/2 -translate-x-1/2 bottom-[calc(16px+env(safe-area-inset-bottom,0px))] md:left-[calc(50%+124px)] z-[85] w-[calc(100%-24px)] max-w-[740px] pointer-events-auto"
    >
      <div className="ag-sticky-bar px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-[var(--sa-a1)] shrink-0" aria-hidden="true" />
          <span className="text-[13px] font-semibold text-[var(--sa-ink)]">{message}</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap ml-auto">
          {extraActions}
          {onResetDefaults && (
            <AdminButton variant="danger" onClick={onResetDefaults} disabled={saving}>
              {resetLabel}
            </AdminButton>
          )}
          {onDiscard && (
            <AdminButton variant="secondary" onClick={onDiscard} disabled={saving}>
              {discardLabel}
            </AdminButton>
          )}
          <AdminButton variant="accent" onClick={onSave} disabled={disabled || saving}>
            {saving ? 'Saving…' : saveLabel}
          </AdminButton>
        </div>
      </div>
    </div>,
    document.body
  );
});

/* ============================================================================
 * 10. COMPATIBILITY EXPORTS (BottomNav no-op + Skeletons)
 * ========================================================================== */

export interface BottomNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  end?: boolean;
  locked?: boolean;
  badgeCount?: number;
}

export interface BottomNavProps {
  items: BottomNavItem[];
  activeTabIndex: number;
  isMoreActive: boolean;
  onPrefetch: (to: string) => void;
  onOpenMore: () => void;
  glassEnabled: boolean;
  isScrolling?: boolean;
}

/**
 * Retained for import compatibility; mobile navigation now lives in the
 * collapsible top nav menu per the Super Admin reference design.
 */
export const BottomNav = memo(function BottomNav(_props: BottomNavProps) {
  return null;
});

export const Skeleton = memo(function Skeleton({ className = 'h-4 w-24' }: { className?: string }) {
  return <div className={`ag-skeleton ${className}`} aria-hidden="true" />;
});

export const SkeletonMetricCard = memo(function SkeletonMetricCard() {
  return (
    <div className="sa-sc flex flex-col gap-2 min-w-[128px]">
      <Skeleton className="h-7 w-16" />
      <Skeleton className="h-3 w-20" />
    </div>
  );
});

export const SkeletonListRows = memo(function SkeletonListRows({
  count,
  rows,
}: {
  count?: number;
  rows?: number;
}) {
  const total = rows ?? count ?? 4;
  return (
    <div className="flex flex-col gap-2" aria-label="Loading list">
      {Array.from({ length: total }).map((_, idx) => (
        <div
          key={idx}
          className="ag-list-row px-4 py-3.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Skeleton className="w-9 h-9 rounded-full shrink-0" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-3.5 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-8 w-20 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
});
