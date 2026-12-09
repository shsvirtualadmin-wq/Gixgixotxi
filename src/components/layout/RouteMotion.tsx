import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

const lastPlayedPath = new WeakMap<HTMLElement, string>();

/**
 * Play a short entrance on the existing route region, after its Suspense
 * boundary has committed. Keep the route tree, navigation and scroll state intact.
 */
export function RouteMotionMarker() {
  const { pathname } = useLocation();
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const region = marker.current?.closest<HTMLElement>('[data-boardly-motion-route]');
    if (!region || lastPlayedPath.get(region) === pathname) return;

    lastPlayedPath.set(region, pathname);
    if (document.hidden) return;

    // Alternate CSS animation names to restart without measuring layout or
    // introducing a timer. Search parameters and hash changes do not replay it.
    region.dataset.boardlyRouteEnter = region.dataset.boardlyRouteEnter === 'a' ? 'b' : 'a';
  }, [pathname]);

  return <span hidden ref={marker} />;
}

export function StandaloneRouteMotion() {
  return (
    <div className="flex flex-1 min-w-0 flex-col" data-boardly-motion-route>
      <Outlet />
      <RouteMotionMarker />
    </div>
  );
}
