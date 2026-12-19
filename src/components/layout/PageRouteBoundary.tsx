import { Suspense, type ReactNode } from 'react';
import { DelayedRoutePlaceholder } from './DelayedRoutePlaceholder';

/** Keep the revealed page during an in-app transition. Cold visits use a quiet placeholder. */
export function PageRouteBoundary({ children }: { children: ReactNode }) {
  return <Suspense fallback={<DelayedRoutePlaceholder />}>{children}</Suspense>;
}
