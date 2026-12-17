// Keep the live offset on the header itself so scrolling does not render React
// or invalidate styles for the entire document on every frame.
export function createScrollHeader(direct = false) {
  let node: HTMLElement | null = null;
  let offset = 0;
  let height = 0;
  let frame = 0;
  let timer = 0;
  let observer: ResizeObserver | undefined;

  function stop() {
    if (timer) window.clearTimeout(timer);
    if (frame) window.cancelAnimationFrame(frame);
    frame = timer = 0;
  }

  function paint(value: number) {
    if (!node) return;
    offset = Math.max(0, Math.min(height, value));
    node.style.setProperty('transform', `translate3d(0,${-offset}px,0)`, 'important');
    node.toggleAttribute('data-offscreen', offset === height);
  }

  function reset() {
    stop();
    observer?.disconnect();
    node?.style.removeProperty('transform');
    node?.removeAttribute('data-follow-scroll');
    node?.removeAttribute('data-offscreen');
    node?.removeAttribute('data-commons-scroll');
    node = null;
    offset = height = 0;
  }

  function attach() {
    if (node?.isConnected) return true;
    reset();
    node = document.querySelector<HTMLElement>('header.bah-bar[data-app-header="true"]');
    if (!node) return false;
    if (direct) node.setAttribute('data-commons-scroll', '');
    height = node.offsetHeight + 2;
    node.setAttribute('data-follow-scroll', '');
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (!node) return;
        const hidden = offset === height;
        height = node.offsetHeight + 2;
        paint(hidden ? height : offset);
      });
      observer.observe(node);
    }
    return true;
  }

  function move(delta: number, atTop: boolean) {
    if (!attach()) return false;
    if (!delta && !atTop) return true;
    stop();
    if (atTop) {
      paint(0);
      return true;
    }
    // Follow the very first delta, even on a slow drag. Only the remainder
    // settles after scrolling pauses. Reversals resume from the rendered pixel.
    const destination = delta > 0 ? height : 0;
    if (destination === offset) return true;
    // A wheel notch or a fast fling can exceed the whole bar in one event.
    const step = direct ? Math.abs(delta) : Math.min(height / 4, Math.abs(delta));
    paint(offset + Math.sign(delta) * step);
    if (offset !== destination) {
      timer = window.setTimeout(() => {
        timer = 0;
        const from = offset;
        const start = performance.now();
        const settle = (now: number) => {
          const t = Math.min(1, Math.max(0, (now - start) / (direct ? 120 : 230)));
          paint(from + (destination - from) * (1 - (1 - t) ** 3));
          if (t < 1) frame = window.requestAnimationFrame(settle);
          else frame = 0;
        };
        frame = window.requestAnimationFrame(settle);
      }, direct ? 48 : step < Math.abs(delta) ? 0 : 80);
    }
    return true;
  }
  return { move, reset };
}
