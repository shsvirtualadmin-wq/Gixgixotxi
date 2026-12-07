import React, { Component, type ErrorInfo, type ReactNode } from 'react';

export interface SafeComponentBoundaryProps {
  children: ReactNode;
  /** Optional fallback UI rendered when a child throws (defaults to null so the rest of the page stays intact). */
  fallback?: ReactNode;
  /** Optional label for dev-only diagnostics. */
  name?: string;
  /** When this key changes, the boundary resets automatically so navigation or user switches recover cleanly. */
  resetKey?: string | number | null;
}

interface SafeComponentBoundaryState {
  hasError: boolean;
}

/**
 * Lightweight component-level React ErrorBoundary so one failing widget
 * (e.g. navbar badge, sidebar, avatar, banner, right rail) never takes down the whole page.
 */
export class SafeComponentBoundary extends Component<
  SafeComponentBoundaryProps,
  SafeComponentBoundaryState
> {
  public state: SafeComponentBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): SafeComponentBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.warn(
        `[SafeComponentBoundary${this.props.name ? `:${this.props.name}` : ''}] Isolated render error:`,
        error?.message || error,
        info?.componentStack
      );
    }
  }

  public componentDidUpdate(prevProps: SafeComponentBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  public render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}

export default SafeComponentBoundary;
