import { AppHeader } from './AppHeader';
import { PageRouteBoundary } from './PageRouteBoundary';
import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

type RouteEntrance = { pathname: string; phase: 'a' | 'b'; targets: HTMLElement[] };
const entrances = new WeakMap<HTMLElement, RouteEntrance>();

function firstMotionTarget(region: HTMLElement, selector: string): HTMLElement | undefined {
  return Array.from(region.querySelectorAll<HTMLElement>(selector)).find(
    (element) => !element.closest('[hidden], [inert], [aria-hidden="true"], [role="dialog"], [data-boardly-motion-static]')
  );
}

/**
 * Animate at most a heading and one opted-in supporting element, after the
 * route's Suspense boundary commits. Never move or fade the route container.
 */
export function RouteMotionMarker() {
  const { pathname } = useLocation();
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const region = marker.current?.closest<HTMLElement>('[data-boardly-motion-route]');
    if (!region) return;
    const previous = entrances.get(region);
    if (previous?.pathname === pathname) return;
    previous?.targets.forEach((element) => delete element.dataset.boardlyRouteEnter);

    const phase = previous?.phase === 'a' ? 'b' : 'a';
    const targets: HTMLElement[] = [];
    entrances.set(region, { pathname, phase, targets });
    if (document.hidden) return;

    const heading = firstMotionTarget(region, '[data-boardly-motion-title]') ??
      firstMotionTarget(region, 'h1') ?? firstMotionTarget(region, 'h2');
    const lead = firstMotionTarget(region, '[data-boardly-motion-lead]');
    if (heading) targets.push(heading);
    if (lead && lead !== heading && !lead.contains(heading ?? null) && !heading?.contains(lead)) {
      targets.push(lead);
    }
    for (const target of targets) target.dataset.boardlyRouteEnter = phase;
  }, [pathname]);

  return <span hidden ref={marker} />;
}

export function StandaloneRouteMotion({ pageHeader = false }: { pageHeader?: boolean }) {
  return (
    <div className="bah-standalone flex flex-1 min-w-0 flex-col" data-boardly-motion-route>
      {!pageHeader && <AppHeader />}
      <PageRouteBoundary>
        <Outlet />
        <RouteMotionMarker />
      </PageRouteBoundary>
    </div>
  );
}
