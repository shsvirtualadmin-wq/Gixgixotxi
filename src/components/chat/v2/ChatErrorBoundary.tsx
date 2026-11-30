import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { isSuperAdminEmailOrRole } from '@/hooks/useEffectivePlan';

export interface ChatErrorBoundaryProps {
  children: ReactNode;
  chatLabel?: string;
  backLabel?: string;
  onBack: () => void;
  resetKey?: string | number | null;
}

interface ChatErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string;
  isAdminUser: boolean;
}

function checkIsAdminFast(): boolean {
  const email = auth.currentUser?.email || '';
  const uid = auth.currentUser?.uid || '';
  if (
    isSuperAdminEmailOrRole(email, null, uid) ||
    email.toLowerCase() === 'support@scholario.me' ||
    email.toLowerCase() === 'support@boardly.cfd' ||
    email.toLowerCase() === 'shsvirtualadmin@gmail.com' ||
    uid === 'A5YMRimdHRcmeDWutxtUGt2e4hf2'
  ) {
    return true;
  }
  try {
    if (
      typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).get('debug') === '1' ||
        sessionStorage.getItem('boardly_debug') === '1')
    ) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Isolated error boundary for a single DM or Crew chat room.
 * Prevents a bad message or missing profile from crashing the messages/crew page.
 */
export class ChatErrorBoundary extends Component<ChatErrorBoundaryProps, ChatErrorBoundaryState> {
  constructor(props: ChatErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: '',
      isAdminUser: checkIsAdminFast(),
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ChatErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: ChatErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, componentStack: '' });
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ChatErrorBoundary] Chat render error:', error?.message || error);
    if (errorInfo?.componentStack) {
      console.error('[ChatErrorBoundary] Component stack:', errorInfo.componentStack);
    }

    this.setState({
      componentStack: errorInfo?.componentStack || '',
      isAdminUser: checkIsAdminFast(),
    });

    // Also resolve Firebase custom claims asynchronously so non-super admins see Details too
    const currentUser = auth.currentUser;
    if (currentUser && typeof currentUser.getIdTokenResult === 'function') {
      void currentUser
        .getIdTokenResult()
        .then((res) => {
          const claims = (res?.claims || {}) as Record<string, unknown>;
          const isAdminClaim = Boolean(
            claims.admin === true ||
              claims.superAdmin === true ||
              claims.role === 'admin' ||
              claims.role === 'super_admin'
          );
          if (isAdminClaim) {
            this.setState({ isAdminUser: true });
          }
        })
        .catch(() => {});
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, componentStack: '' });
  };

  handleBack = () => {
    this.setState({ hasError: false, error: null, componentStack: '' });
    this.props.onBack();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const backLabel = this.props.backLabel || 'Back to chats';
    const chatLabel = this.props.chatLabel || 'this chat';
    const errorMessage = this.state.error?.message || 'Unexpected render error';

    const content = (
      <div
        className="fixed inset-0 z-[9600] flex items-center justify-center p-4 bg-[var(--bg)] text-[var(--text)]"
        role="dialog"
        aria-modal="true"
        aria-label="Chat unavailable"
      >
        <div className="w-full max-w-[440px] rounded-[24px] bg-[var(--surface)] border border-[var(--border)] p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[rgba(215,25,33,0.1)] border border-[#D71921] text-[#D71921] flex items-center justify-center mx-auto">
            <AlertCircle size={22} />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold font-heading text-[var(--text)]">
              Couldn&apos;t open {chatLabel}
            </h2>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Something went wrong while loading this conversation. Your other chats are safe.
            </p>
          </div>

          {this.state.isAdminUser && (
            <div className="text-left p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <p className="text-[11px] font-mono text-[#D71921] break-words">
                Details: {errorMessage}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleBack}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--card)] border border-[var(--border)] text-[var(--text)] text-xs font-heading font-semibold cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{backLabel}</span>
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#D71921] hover:bg-[#b0141a] text-white text-xs font-heading font-semibold cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        </div>
      </div>
    );

    return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
  }
}

export default ChatErrorBoundary;
