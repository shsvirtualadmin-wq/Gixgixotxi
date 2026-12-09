import { useState } from 'react';
import { AlertTriangle, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { isQuotaExhaustedError } from '@/utils/quota';
import { AdminButton, Pill } from '@/components/admin/AdminGlassPrimitives';

export interface AdminDiagnosticError {
  code?: string;
  message: string;
  collection?: string;
  operation?: string;
  details?: unknown;
}

interface AdminDiagnosticBannerProps {
  error: AdminDiagnosticError | Error | null;
  collectionName?: string;
  onRetry?: () => void;
  retrying?: boolean;
}

export function AdminDiagnosticBanner({
  error,
  collectionName,
  onRetry,
  retrying = false,
}: AdminDiagnosticBannerProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (!error) return null;

  if (isQuotaExhaustedError(error)) {
    return (
      <div
        role="alert"
        className="sa-cd !p-4 flex-row items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Pill tone="warning">Quota</Pill>
          <span className="text-[13.5px] font-medium text-[var(--sa-ink)]">
            Daily database limit reached, try again later
          </span>
        </div>
      </div>
    );
  }

  const currentUser = auth.currentUser;
  const diagError = error as AdminDiagnosticError;
  const errorCode = diagError.code || 'FIRESTORE_ERROR';
  const rawMessage = error.message || 'An unexpected database error occurred.';
  const errorMessage =
    rawMessage.includes('projects/') ||
    rawMessage.includes('databases/') ||
    rawMessage.includes('gen-lang') ||
    rawMessage.includes('ai-studio')
      ? 'A database error occurred. Please verify your connection or permissions.'
      : rawMessage;
  const targetCollection = diagError.collection || collectionName || 'questions';

  return (
    <div
      role="alert"
      className="sa-cd border-[var(--danger-border)]"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-full bg-[var(--sa-bdb)] text-[var(--sa-bd)] flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="ag-dot-heading text-[16px]">Diagnostic Alert</span>
              <Pill tone="danger">{errorCode}</Pill>
            </div>
            <p className="text-[13px] text-[var(--sa-mu)] mt-1 leading-relaxed break-words m-0">
              {errorMessage}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <AdminButton
            variant="secondary"
            onClick={() => setDetailsOpen((prev) => !prev)}
            aria-expanded={detailsOpen}
          >
            <span>{detailsOpen ? 'Hide details' : 'Details'}</span>
            {detailsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </AdminButton>

          {onRetry && (
            <AdminButton
              variant="primary"
              onClick={onRetry}
              disabled={retrying}
            >
              <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
              <span>{retrying ? 'Retrying…' : 'Retry'}</span>
            </AdminButton>
          )}
        </div>
      </div>

      {detailsOpen && (
        <div className="pt-3 border-t border-[var(--sa-ln)] space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="ag-flat-card p-3">
              <span className="ag-mono-label text-[10px] block">Collection / Endpoint</span>
              <span className="font-mono text-[var(--sa-ink)] text-xs truncate block mt-0.5">
                {targetCollection}
              </span>
            </div>

            <div className="ag-flat-card p-3">
              <span className="ag-mono-label text-[10px] block">Current Auth Email</span>
              <span className="font-mono text-[var(--sa-ink)] text-xs truncate block mt-0.5">
                {currentUser?.email || '(None - Logged Out)'}
              </span>
            </div>

            <div className="ag-flat-card p-3">
              <span className="ag-mono-label text-[10px] block">Current Auth UID</span>
              <span className="font-mono text-[var(--sa-ink)] text-xs truncate block mt-0.5">
                {currentUser?.uid || '(None)'}
              </span>
            </div>
          </div>

          {(errorCode.includes('permission-denied') ||
            errorCode === 'role_not_found' ||
            errorCode === 'email_not_verified') && (
            <div className="ag-flat-card p-3 text-xs text-[var(--sa-mu)]">
              <strong className="text-[var(--sa-ink)]">Authorization Notice:</strong> Account{' '}
              <code className="font-mono text-[var(--sa-ink)]">
                {currentUser?.email || 'unauthenticated'}
              </code>{' '}
              returned reason <code className="font-mono text-[var(--sa-bd)]">{errorCode}</code> on{' '}
              <code className="font-mono text-[var(--sa-ink)]">/{targetCollection}</code>.
            </div>
          )}

          {errorCode.includes('deadline-exceeded') && (
            <div className="ag-flat-card p-3 text-xs text-[var(--sa-mu)]">
              <strong className="text-[var(--sa-ink)]">Timeout:</strong> Query exceeded the client
              timeout. Try refreshing or checking network connectivity.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default AdminDiagnosticBanner;
