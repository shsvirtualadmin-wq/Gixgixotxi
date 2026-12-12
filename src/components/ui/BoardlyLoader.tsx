import React from 'react';
import {
  LineLoader,
  inferLoaderContextFromMessages,
  LINE_LOADER_POOLS,
  type LineLoaderContext,
} from './LineLoader';
export const APP_LOADER_MESSAGES = [...LINE_LOADER_POOLS.generic];

export interface BoardlyLoaderProps {
  loading?: boolean;
  progress?: number;
  messages?: string[];
  message?: string;
  context?: LineLoaderContext;
  variant?: 'page' | 'overlay' | 'inline' | 'section';
  onRetry?: () => void;
  className?: string;
}

export const BoardlyLoader: React.FC<BoardlyLoaderProps> = ({
  loading = true,
  messages,
  message,
  context,
  variant = 'section',
  onRetry,
  className = '',
}) => {
  const resolvedContext =
    context || inferLoaderContextFromMessages(message, messages);

  return (
    <LineLoader
      loading={loading}
      context={resolvedContext}
      message={message}
      messages={messages}
      variant={variant}
      onRetry={onRetry}
      className={className}
    />
  );
};

export interface BoardlySuspenseBoundaryProps {
  children: React.ReactNode;
  variant?: 'page' | 'overlay' | 'inline' | 'section' | 'boot';
  context?: LineLoaderContext;
  message?: string;
  messages?: string[];
}

// A single persistent boundary lets React keep the committed route during navigation.
export const BoardlySuspenseBoundary: React.FC<BoardlySuspenseBoundaryProps> = ({
  children, variant,
}) => variant === 'boot'
  ? <React.Suspense fallback={null}>{children}</React.Suspense>
  : <>{children}</>;

export default BoardlyLoader;
