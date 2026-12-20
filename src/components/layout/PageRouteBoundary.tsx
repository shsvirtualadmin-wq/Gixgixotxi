import { Suspense, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

export function PageRouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const route = pathname.replace(/\/commons\/(trending|following|saved)$/, '/commons')
    .replace(/\/settings\/[^/]+$/, '/settings');
  return (
    <Suspense key={route} fallback={
      <div role="status" aria-label="Opening page" className="mx-auto w-full max-w-2xl p-4 space-y-4 motion-safe:animate-pulse">
        <div className="h-8 w-2/5 rounded-xl bg-[var(--surface-2)]" />
        <div className="h-32 rounded-3xl bg-[var(--surface-2)]" />
        <div className="h-16 rounded-2xl bg-[var(--surface-2)]" />
      </div>
    }>{children}</Suspense>
  );
}
