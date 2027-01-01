import { useEffect } from "react";

const ease = "cubic-bezier(.25,.75,.25,1)";
const entranceMs = 680;
const hero = "[data-motion-hero]";
const card =
  ".glass-card,.glass-panel,.glass-card-highlight,[data-motion-card],.sa-card,.boardly-glass-card,.boardly-post-card,.boardly-card,.aqb-card,.cw-card,[data-card]";
const stat =
  '[data-count],.stat-value,[class*="stat-"],[class*="metric"],[class*="score"],strong,dd,.text-2xl,.text-3xl,.text-4xl,.text-5xl';
const reveal = [
  "main :is(ul,ol) > li",
  "main .grid > :is(article,section)",
  card,
  hero + " :is(h1,p,[data-actions],[data-preview])",
].join(",");
const skip =
  '[data-boardly-motion-static], [data-motion-edge], [role="dialog"], dialog, [contenteditable], [role="timer"], time, [aria-live], .katex, pre, [data-motion-skip]';
// One predictable entrance direction prevents adjacent elements from
// colliding visually as they reveal during scroll.
const effects = ["translateY(14px)"];
const numberPattern = /^([+]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(%|\+|k|K|M| XP)?$/;

export function useBoardlyMotion() {
  useEffect(() => {
    if (!window.matchMedia || !window.IntersectionObserver || !window.ResizeObserver ||
        typeof Element.prototype.animate !== "function") return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const lightweight = matchMedia("(pointer: coarse), (hover: none)");
    const root = document.documentElement;
    let lite = false;
    let stop: (() => void) | undefined;
    function sync() {
      const enabled = !media.matches &&
        !root.matches('.smooth-mode, [data-smooth-mode="true"], .low-fx, [data-low-fx="true"]');
      if (enabled === Boolean(stop) && lite === lightweight.matches) return;
      lite = lightweight.matches;
      if (enabled) {
        stop?.();
        // Touch users keep CSS feedback and the hero tour without DOM-wide scans,
        // count rewrites, pointer ripples or a second scroll listener.
        stop = lite ? installTouchMotion() : installMotion();
        root.setAttribute("data-bm-enabled", "");
      } else {
        stop?.();
        stop = undefined;
        root.removeAttribute("data-bm-enabled");
      }
    }
    const preferences = new MutationObserver(sync);
    preferences.observe(root, { attributes: true, attributeFilter: ["class", "data-smooth-mode", "data-low-fx"] });
    sync();
    media.addEventListener("change", sync);
    lightweight.addEventListener("change", sync);
    return () => {
      preferences.disconnect();
      media.removeEventListener("change", sync);
      lightweight.removeEventListener("change", sync);
      stop?.();
      root.removeAttribute("data-bm-enabled");
    };
  }, []);
}


/**
 * Lightweight scroll reveals for touch devices.
 * Keep controls stationary and never animate nested cards independently.
 */
function installTouchMotion() {
  const seen = new WeakSet<Element>();
  const pending = new Set<Element>();
  const active = new Set<Animation>();
  const maxTouchAnimations = 6;
  // Apply the same entrance to card surfaces across public, student and admin
  // routes. Keep the selector class-based so ordinary content and controls
  // are not animated accidentally.
  const selector = [
    card,
    "article[data-card]",
    "main .grid > article",
    "main .grid > a[data-card]",
  ].join(",");
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target as HTMLElement;
      pending.delete(el);
      observer.unobserve(el);
      if (!el.isConnected || el.hasAttribute('data-boardly-route-enter') || el.closest(
        '[data-boardly-motion-static], [data-motion-skip], [data-motion-edge], [aria-live], [role="timer"], [role="dialog"], dialog, time, .katex, pre'
      )) continue;
      seen.add(el);
      // Never shift a touch target under the user's finger on its first paint.
      // Bound concurrent animation work when a whole feed/list enters at once.
      if (active.size >= maxTouchAnimations) continue;
      const animation = el.animate([{ opacity: 0.82 }, { opacity: 1 }], {
        duration: 200,
        easing: ease,
      });
      active.add(animation);
      animation.onfinish = animation.oncancel = () => { active.delete(animation); };
    }
  }, { threshold: 0.08, rootMargin: "0px 0px -6% 0px" });

  function visit(el: HTMLElement) {
    if (!el.matches(selector) || seen.has(el) || pending.has(el)) return;
    if (el.closest('header,nav,footer,[role="navigation"],[role="dialog"],dialog,[data-boardly-motion-static], [data-motion-skip]')) return;
    // Animate the outer card surface once, not every nested card-like region.
    if (el.parentElement?.closest(selector)) return;
    pending.add(el);
    observer.observe(el);
  }
  function scan(node: Node) {
    if (!(node instanceof HTMLElement)) return;
    // visit() never animates a nested card. Do not rescan whole subtrees
    // whenever React updates an existing outer card (feed, test result,
    // dashboard widget). This also keeps the original touch reveal behaviour.
    if (node.parentElement?.closest(selector)) return;
    visit(node);
    if (node.matches(selector)) return;
    node.querySelectorAll<HTMLElement>(selector).forEach(visit);
  }
  scan(document.body);
  const changes = new MutationObserver((records) => {
    let removedElements = false;
    for (const record of records) {
      record.addedNodes.forEach(node => {
        if (node.isConnected) scan(node);
      });
      if (!removedElements && Array.from(record.removedNodes).some(node => node instanceof Element)) {
        removedElements = true;
      }
    }
    // A React list update can remove many siblings in the same batch.
    if (removedElements) {
      for (const el of pending) {
        if (!el.isConnected) {
          observer.unobserve(el);
          pending.delete(el);
        }
      }
    }
  });
  changes.observe(document.body, { childList: true, subtree: true });

  return () => {
    changes.disconnect();
    observer.disconnect();
    pending.clear();
    active.forEach(animation => animation.cancel());
    active.clear();
  };
}

function installMotion() {
  const root = document.documentElement;
  const events = new AbortController();
  const options = { signal: events.signal, passive: true };
  const active = new Set<Animation>();
  const seen = new WeakSet<Element>();
  const pending = new Set<Element>();
  const counts = new Map<Text, () => boolean>();
  let tick = 0;
  function play(el: Element, frames: Keyframe[], duration = 480, delay = 0) {
    const animation = el.animate(frames, {
      duration,
      delay,
      easing: ease,
      fill: "backwards",
    });
    active.add(animation);
    animation.onfinish = animation.oncancel = () => {
      active.delete(animation);
    };
    return animation;
  }
  function updateCounts() {
    counts.forEach((step, node) => {
      if (!step()) counts.delete(node);
    });
    tick = counts.size ? requestAnimationFrame(updateCounts) : 0;
  }
  function count(el: HTMLElement, delay: number) {
    const node = el.firstChild;
    if (
      !(node instanceof Text) ||
      el.childNodes.length !== 1 ||
      el.closest('button,a,label,[role="status"]')
    )
      return;
    const original = node.data;
    const parts = original.match(numberPattern);
    if (!parts || /^20\d\d$/.test(original)) return;
    const target = Number(parts[2].replaceAll(",", "") + (parts[3] || ""));
    if (!target || !Number.isFinite(target)) return;
    const format = new Intl.NumberFormat("en-US", {
      useGrouping: parts[2].includes(","),
      maximumFractionDigits: Math.min(10, (parts[3]?.length || 1) - 1),
    });
    const start = performance.now() + delay;
    let last = original;
    // Stop immediately if a live React update replaces the value.
    counts.set(node, () => {
      if (node.data !== last) return false;
      const t = Math.max(0, (performance.now() - start) / 700);
      if (t >= 1 || !node.isConnected || events.signal.aborted) {
        node.data = original;
        return false;
      }
      const next =
        parts[1] +
        format.format(target * (1 - (1 - t) ** 3)) +
        (parts[4] || "");
      if (next !== last) node.data = last = next;
      return true;
    });
    if (!tick) tick = requestAnimationFrame(updateCounts);
  }
  const observer = new IntersectionObserver((entries) => {
    const groups = new Map<Element, number>();
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target as HTMLElement;
      pending.delete(el);
      observer.unobserve(el);
      if (
        !el.isConnected ||
        el.closest(skip) ||
        el.style.transform ||
        (el.style.opacity === "0" &&
          !el.closest(".boardly-mobile-menu-panel-slot")) ||
        el.contains(document.activeElement)
      )
        continue;
      seen.add(el);
      const parent = el.parentElement!;
      const index = groups.get(parent) || 0;
      groups.set(parent, index + 1);
      const inHero = el.closest(hero);
      const delay = inHero
        ? el.matches("h1")
          ? 0
          : el.matches("p")
            ? 24
            : el.hasAttribute("data-actions")
              ? 48
              : 72
        : Math.min(index, 3) * 24;
      if (el.matches(stat)) count(el, delay);
      if (el.hasAttribute("data-boardly-route-enter") && !inHero) continue;
      if (el.matches("section") && el.querySelector(".grid,h1,h2")) continue;
      play(
        el,
        [
          { opacity: 0, transform: effects[0] },
          { opacity: 1, transform: "none" },
        ],
        entranceMs,
        delay,
      );
    }
  });
  const tabs = new WeakMap<Element, DOMRect>();
  function tab(el: HTMLElement) {
    const group = el.closest('[role="tablist"]') || el.parentElement;
    if (!group) return;
    const box = el.getBoundingClientRect();
    const last = tabs.get(group);
    tabs.set(group, box);
    if (!last || !box.width || Math.abs(last.y - box.y) > 4) return;
    const pill = document.createElement("span");
    pill.className = "bm-pill";
    el.append(pill);
    play(
      pill,
      [
        {
          transform:
            "translateX(" +
            (last.x - box.x) +
            "px) scaleX(" +
            last.width / box.width +
            ")",
        },
        { transform: "none" },
      ],
      360,
    )
      .finished.catch(() => {})
      .finally(() => pill.remove());
  }
  const selected =
    '[role="tab"][aria-selected="true"],.motion-preview-tab.preview-tab-active';
  function visit(el: HTMLElement) {
    if (el.matches(selected)) tab(el);
    if (el.closest("header,nav,.sdn-dock-wrap,[data-app-header],.nt-workspace")) return;
    if (!el.matches(reveal)) return;
    if (seen.has(el) || el.closest(skip)) return;
    if (pending.has(el)) return;
    if (el.closest(hero) && !el.matches("h1,p,[data-actions],[data-preview]"))
      return;
    if (
      el.matches(stat) &&
      !el.matches(card) &&
      !numberPattern.test(el.textContent || "") &&
      !el.matches("h1,h2,.grid > *")
    )
      return;
    pending.add(el);
    observer.observe(el);
  }
  function scan(node: Node) {
    if (!(node instanceof HTMLElement) || node.classList.contains("bm-pill"))
      return;
    const selector = reveal + "," + selected;
    if (node.matches(selector)) visit(node);
    node
      .querySelectorAll<HTMLElement>(selector)
      .forEach((el) => visit(el));
  }
  const changes = new MutationObserver((records) => {
    let detached = false;
    for (const record of records) {
      if (record.type === "attributes") {
        if (
          record.target instanceof HTMLElement &&
          record.target.matches(selected)
        )
          tab(record.target);
      } else {
        if (!detached && Array.from(record.removedNodes).some(node => node instanceof Element))
          detached = true;
        record.addedNodes.forEach(scan);
      }
    }
    // Detached nodes no longer match ancestor selectors like "main .grid > div".
    if (detached) for (const el of pending) {
      if (!el.isConnected) {
        observer.unobserve(el);
        pending.delete(el);
      }
    }
  });
  scan(document.body);
  changes.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-selected"],
  });

  let banner: HTMLElement | null = null;
  let pane: Element = document.scrollingElement || root;
  let frame = 0;
  function paint() {
    frame = 0;
    if (!pane.isConnected) pane = document.scrollingElement || root;
    const y = Math.max(0, pane.scrollTop);
    root.toggleAttribute("data-bm-scrolled", y > 28);
    if (!banner?.isConnected) banner = location.pathname === "/" ? document.querySelector<HTMLElement>(hero) : null;
    if (banner)
      banner.style.setProperty("--drift", Math.min(18, y * 0.04) + "px");
  }
  function refresh() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  window.addEventListener(
    "scroll",
    (e) => {
      if (e.target === document) pane = document.scrollingElement || root;
      else if (
        e.target instanceof HTMLElement &&
        e.target.matches(
          "main,.student-scroll-viewport,[data-student-scroll-container],[data-scroll-chrome-container]",
        )
      )
        pane = e.target;
      else return;
      refresh();
    },
    { ...options, capture: true },
  );
  window.addEventListener("resize", refresh, options);
  const size = new ResizeObserver(refresh);
  size.observe(document.body);
  paint();

  document.addEventListener(
    "click",
    (e) => {
      const btn =
        e.target instanceof Element &&
        e.target.closest<HTMLElement>(
          "button:not(:disabled),a.rounded-full,.btn-primary",
        );
      if (!btn || !e.detail || btn.closest(skip)) return;
      const box = btn.getBoundingClientRect();
      const wave = document.createElement("span");
      wave.className = "bm-wave";
      wave.setAttribute("aria-hidden", "true");
      Object.assign(wave.style, {
        left: box.left + "px",
        top: box.top + "px",
        width: box.width + "px",
        height: box.height + "px",
        borderRadius: getComputedStyle(btn).borderRadius,
      });
      const dot = document.createElement("span");
      const radius = Math.hypot(box.width, box.height);
      Object.assign(dot.style, {
        left: e.clientX - box.left - radius + "px",
        top: e.clientY - box.top - radius + "px",
        width: radius * 2 + "px",
        height: radius * 2 + "px",
        background: getComputedStyle(btn).color,
      });
      wave.append(dot);
      document.body.append(wave);
      play(
        dot,
        [
          { transform: "scale(0)", opacity: 0.22 },
          { transform: "scale(1)", opacity: 0 },
        ],
        510,
      )
        .finished.catch(() => {})
        .finally(() => wave.remove());
    },
    options,
  );
  document.addEventListener(
    "invalid",
    (e) => {
      if (e.target instanceof HTMLElement)
        play(
          e.target,
          [0, -5, 4, -3, 0].map((x) => ({ translate: x + "px" })),
          380,
        );
    },
    { ...options, capture: true },
  );
  const cta = "[data-actions] a:first-child,[data-magnetic]";
  let magnet: HTMLElement | null = null;
  function reset() {
    magnet?.style.removeProperty("translate");
    magnet = null;
  }
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" || !(e.target instanceof Element)) return;
      const el = e.target.closest<HTMLElement>(cta);
      if (magnet !== el) reset();
      if (!el) return;
      magnet = el;
      const box = el.getBoundingClientRect();
      el.style.translate =
        (e.clientX - box.left - box.width / 2) * 0.06 +
        "px " +
        (e.clientY - box.top - box.height / 2) * 0.12 +
        "px";
    },
    options,
  );
  window.addEventListener("blur", reset, options);
  return () => {
    events.abort();
    reset();
    active.forEach((a) => a.cancel());
    changes.disconnect();
    observer.disconnect();
    pending.clear();
    size.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(tick);
    updateCounts();
    root.removeAttribute("data-bm-scrolled");
  };
}
