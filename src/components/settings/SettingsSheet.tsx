import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, X } from 'lucide-react';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { useLanguage } from '@/contexts/LanguageContext';

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  alignTitle?: 'center' | 'left';
  showCloseButton?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  onClose,
  title,
  alignTitle = 'left',
  showCloseButton = false,
  footer,
  children,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [retained, setRetained] = useState(open);
  useEffect(() => {
    if (open) setRetained(true);
    else if (retained) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setRetained(false);
        return;
      }
      const timer = window.setTimeout(() => setRetained(false), 260);
      return () => window.clearTimeout(timer);
    }
  }, [open, retained]);
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    if (!open) { layer.dataset.sheetMotion = 'closing'; return; }
    if (layer.dataset.sheetMotion === 'closing' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      layer.dataset.sheetMotion = 'open';
      return;
    }
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => { layer.dataset.sheetMotion = 'open'; });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dragRef = useRef<{ pointerId: number; startY: number; offset: number; frame: number } | null>(null);

  // Lock background scroll safely via ref-counted lock, open at scrollTop = 0, trap focus, return focus on close
  useBodyScrollLock(open, 'settings-sheet');

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const resetScroll = () => {
      if (contentRef.current) {
        contentRef.current.scrollTop = 0;
      }
    };
    resetScroll();
    const rafId = window.requestAnimationFrame(resetScroll);

    const focusTimer = window.setTimeout(() => {
      const sheetEl = sheetRef.current;
      if (!sheetEl) return;
      if (document.activeElement && sheetEl.contains(document.activeElement)) {
        return;
      }
      sheetEl.focus({ preventScroll: true });
      resetScroll();
    }, 20);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusable = Array.from(
          sheetRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          e.preventDefault();
          sheetRef.current.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!focusable.includes(document.activeElement as HTMLElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      if (dragRef.current?.frame) window.cancelAnimationFrame(dragRef.current.frame);
      dragRef.current = null;
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [open]);

  if ((!open && !retained) || typeof document === 'undefined') return null;

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    dragRef.current = { pointerId: e.pointerId, startY: e.clientY, offset: 0, frame: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    sheetRef.current?.setAttribute('data-dragging', 'true');
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    drag.offset = Math.max(0, e.clientY - drag.startY);
    if (drag.frame) return;
    drag.frame = window.requestAnimationFrame(() => {
      drag.frame = 0;
      sheetRef.current?.style.setProperty('--boardly-sheet-drag', `${drag.offset}px`);
    });
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (drag.frame) window.cancelAnimationFrame(drag.frame);
    sheetRef.current?.removeAttribute('data-dragging');
    sheetRef.current?.style.removeProperty('--boardly-sheet-drag');
    if (!cancelled && e.clientY - drag.startY > 80) onClose();
  };

  return createPortal(
    <div
      ref={(element) => {
        layerRef.current = element;
        if (element) element.inert = !open;
      }}
      className="boardly-settings-layer fixed inset-0 z-[9990] flex items-end justify-center"
      role={open ? 'dialog' : undefined}
      aria-modal={open ? 'true' : undefined}
      aria-hidden={!open || undefined}
      aria-label={title || 'Dialog'}
    >
      {/* Dimmed Scrim */}
      <div
        className="boardly-settings-scrim fixed inset-0 bg-[var(--overlay-scrim)]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Bottom Sheet Panel */}
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="boardly-settings-sheet relative z-10 flex w-full max-w-[640px] flex-col rounded-t-[24px] outline-none"
        style={{
          backgroundColor: 'var(--card)',
          color: 'var(--text)',
          maxHeight: '90dvh',
          borderTop: '1px solid var(--border)',
          borderLeft: '1px solid var(--border)',
          borderRight: '1px solid var(--border)',
        }}
      >
        {/* 36x4px centered drag handle */}
        <div
          aria-hidden="true"
          className="flex shrink-0 touch-none select-none justify-center pt-3 pb-2"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={finishDrag}
          onPointerCancel={(e) => finishDrag(e, true)}
          onLostPointerCapture={(e) => finishDrag(e, true)}
        >
          <div
            className="h-[4px] w-[36px] rounded-full"
            style={{ backgroundColor: 'var(--border-strong)' }}
            aria-hidden="true"
          />
        </div>

        {(title || showCloseButton) && (
          <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-1 pb-3">
            {showCloseButton && alignTitle === 'center' && (
              <div className="h-9 w-9 shrink-0" aria-hidden="true" />
            )}
            {title ? (
              <h3
                className={`min-w-0 flex-1 text-[18px] font-semibold leading-snug ${
                  alignTitle === 'center' ? 'text-center' : 'text-start'
                }`}
                style={{
                  color: 'var(--text)',
                  fontFamily: 'var(--font-sans, var(--font-heading), system-ui, sans-serif)',
                }}
              >
                {title}
              </h3>
            ) : (
              <div className="flex-1" />
            )}
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full boardly-motion-control boardly-motion-press hover:bg-[var(--settings-row-hover)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)',
                }}
              >
                <X className="h-4 w-4" strokeWidth={2} />
              </button>
            )}
          </div>
        )}

        <div
          ref={contentRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5"
          style={{
            paddingBottom: footer
              ? '20px'
              : 'calc(24px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {children}
        </div>

        {footer && (
          <div
            className="shrink-0 px-5 pt-3"
            style={{
              backgroundColor: 'var(--card)',
              borderTop: '1px solid var(--border)',
              paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  subtitle?: string;
  /** Optional BCP 47 lang attribute for displaying native language names cleanly */
  lang?: string;
  /** Optional text direction for native language names */
  dir?: 'ltr' | 'rtl';
}

export function SettingsChoiceSheet<T extends string>({
  open,
  onClose,
  title,
  subtitle,
  value,
  options,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  value: T;
  options: ChoiceOption<T>[];
  onSelect: (val: T) => void;
}) {
  return (
    <SettingsSheet open={open} onClose={onClose} title={title} alignTitle="left">
      {subtitle && (
        <p className="mb-3 text-[13px] text-start leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {subtitle}
        </p>
      )}
      <div className="flex flex-col divide-y divide-[var(--border)]">
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              onClick={() => {
                onSelect(opt.value);
                onClose();
              }}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3 text-start transition-opacity active:opacity-75 cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div
                  lang={opt.lang}
                  dir={opt.dir}
                  className="text-[16px] font-medium text-start"
                  style={{ color: selected ? 'var(--accent)' : 'var(--text)' }}
                >
                  {opt.label}
                </div>
                {opt.subtitle && (
                  <div className="mt-0.5 text-[13px] text-start" style={{ color: 'var(--text-muted)' }}>
                    {opt.subtitle}
                  </div>
                )}
              </div>
              {selected && (
                <Check
                  className="h-5 w-5 shrink-0"
                  style={{ color: 'var(--accent)' }}
                  strokeWidth={2.25}
                />
              )}
            </button>
          );
        })}
      </div>
    </SettingsSheet>
  );
}

export interface SettingsConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

export const SettingsConfirmSheet: React.FC<SettingsConfirmSheetProps> = ({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  loading = false,
  onConfirm,
}) => {
  const { t } = useLanguage();
  return (
    <SettingsSheet open={open} onClose={onClose} title={title} alignTitle="left">
      <p className="mb-5 text-[15px] text-start leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        {description}
      </p>

      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          disabled={loading}
          onClick={() => void onConfirm()}
          className="flex min-h-[52px] w-full items-center justify-center rounded-full px-5 text-[16px] font-semibold text-white transition-opacity active:opacity-80 disabled:opacity-60 cursor-pointer"
          style={{
            backgroundColor: tone === 'danger' ? 'var(--danger)' : 'var(--accent)',
          }}
        >
          {loading ? t('common.loading') : confirmLabel}
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={onClose}
          className="flex min-h-[52px] w-full items-center justify-center rounded-full px-5 text-[16px] font-medium transition-opacity active:opacity-75 cursor-pointer"
          style={{
            backgroundColor: 'var(--bg)',
            border: '1px solid var(--border)',
            color: 'var(--text)',
          }}
        >
          {cancelLabel || t('common.cancel')}
        </button>
      </div>
    </SettingsSheet>
  );
};

export const AboutBoardlySheet: React.FC<{
  open: boolean;
  onClose: () => void;
  version: string;
  onOpenHelp: () => void;
  onOpenTerms: () => void;
}> = ({ open, onClose, version, onOpenHelp, onOpenTerms }) => {
  const { t } = useLanguage();
  return (
    <SettingsSheet open={open} onClose={onClose} title={t('settings.aboutBoardly')} alignTitle="left">
      <div className="flex flex-col divide-y divide-[var(--border)]">
        <div className="flex min-h-[52px] items-center justify-between py-3">
          <span className="text-[16px]" style={{ color: 'var(--text)' }}>
            Boardly
          </span>
          <span className="text-[15px] ltr-nums" style={{ color: 'var(--text-muted)' }}>
            {version}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenHelp();
          }}
          className="flex min-h-[52px] w-full items-center justify-between py-3 text-start text-[16px] cursor-pointer"
          style={{ color: 'var(--text)' }}
        >
          <span>{t('settings.contactSupport')}</span>
          <span className="text-[14px]" style={{ color: 'var(--accent)' }}>
            {t('common.open')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenTerms();
          }}
          className="flex min-h-[52px] w-full items-center justify-between py-3 text-start text-[16px] cursor-pointer"
          style={{ color: 'var(--text)' }}
        >
          <span>{t('settings.termsOfService')}</span>
          <span className="text-[14px]" style={{ color: 'var(--accent)' }}>
            {t('common.open')}
          </span>
        </button>
      </div>
    </SettingsSheet>
  );
};
