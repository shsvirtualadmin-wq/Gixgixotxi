import { type ReactNode } from 'react';
import { PageRouteBoundary } from '../layout/PageRouteBoundary';

/** One persistent boundary for overview, menu, Commons, streaks and other dashboard routes. */
export function DashboardRouteBoundary({ children }: { children: ReactNode }) {
  return <PageRouteBoundary>{children}</PageRouteBoundary>;
}
