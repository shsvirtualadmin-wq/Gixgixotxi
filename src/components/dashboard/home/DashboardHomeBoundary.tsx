import { Suspense, type ReactNode } from 'react';

export function DashboardHomeLoading() {
  return (
    <div className="db-root" data-boardly-motion-static aria-busy="true">
      <div className="db-wrap">
        <section className="db-c grid min-h-32 content-center gap-1 text-sm text-[var(--text-muted)]" role="status">
          <span className="font-semibold text-[var(--text)]">Loading your dashboard…</span>
          <span>Getting your study tools ready</span>
        </section>
      </div>
    </div>
  );
}

export function DashboardHomeBoundary({ children }: { children: ReactNode }) {
  return <Suspense fallback={<DashboardHomeLoading />}>{children}</Suspense>;
}
