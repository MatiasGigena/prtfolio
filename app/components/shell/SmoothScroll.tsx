'use client';

import Lenis, { type VirtualScrollData } from 'lenis';
import { useEffect } from 'react';
import { ensureScrollTrigger } from '@/app/animations/gsap';
import { REDUCED_MOTION_QUERY } from '@/app/animations/motion';

/** Interactions after which any remaining glide is dropped, so the browser acts from where it is. */
const INTERRUPTING_EVENTS = ['pointerdown', 'keydown', 'click', 'popstate', 'hashchange'] as const;

/**
 * Sends clicks on same-page links (#work, #about...) through Lenis. Lenis's own `anchors` option
 * lets the browser jump first and then animates back from the old position, so the default is
 * prevented here and the hash is recorded by hand.
 */
function glideToAnchors(lenis: Lenis): () => void {
  const handleClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    const section = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    if (!section) return;

    event.preventDefault();
    lenis.scrollTo(section);
    window.history.pushState(null, '', link.hash);
  };
  document.addEventListener('click', handleClick);
  return () => document.removeEventListener('click', handleClick);
}

/**
 * Decides which touch gestures Lenis may smooth. Pinch-zoom, panning a zoomed-in page, gestures a
 * component has already claimed and native video controls stay with the browser; wheel input
 * always goes to Lenis.
 */
function createTouchFilter(): (data: VirtualScrollData) => boolean {
  let pinching = false;
  return ({ event }) => {
    if (!('touches' in event)) return true;
    if (event.type === 'touchstart') pinching = event.touches.length > 1;
    return (
      !pinching &&
      (window.visualViewport?.scale ?? 1) <= 1 &&
      !event.defaultPrevented &&
      !(event.target instanceof HTMLVideoElement && event.target.controls)
    );
  };
}

/** Starts Lenis for wheel and touch, and wires it to ScrollTrigger and section links. */
function startLenis(): () => void {
  const ScrollTrigger = ensureScrollTrigger();
  const lenis = new Lenis({
    autoRaf: true,
    lerp: 0.1,
    smoothWheel: true,
    // On touch, Lenis follows the finger and then eases the release instead of the native fling.
    syncTouch: true,
    syncTouchLerp: 0.13,
    touchInertiaExponent: 1.5,
    virtualScroll: createTouchFilter(),
  });
  // ScrollTrigger reads the native scroll position, so it has to hear about Lenis's.
  lenis.on('scroll', ScrollTrigger.update);
  ScrollTrigger.refresh();
  const stopGliding = glideToAnchors(lenis);

  // Drop leftover momentum before the browser handles a tap, focus, an anchor or history.
  const interrupt = (): void => {
    if (lenis.isScrolling === 'smooth') lenis.reset();
  };
  const listeners = new AbortController();
  for (const type of INTERRUPTING_EVENTS) {
    window.addEventListener(type, interrupt, { capture: true, signal: listeners.signal });
  }

  return () => {
    listeners.abort();
    stopGliding();
    lenis.destroy();
  };
}

/** Runs Lenis unless the reader has asked for reduced motion, starting and stopping it as that changes. */
function syncSmoothScrolling(): () => void {
  const reducedMotion = window.matchMedia(REDUCED_MOTION_QUERY);
  let stopLenis: (() => void) | null = null;

  const update = (): void => {
    const enabled = !reducedMotion.matches;
    if (enabled && !stopLenis) stopLenis = startLenis();
    if (!enabled && stopLenis) {
      stopLenis();
      stopLenis = null;
    }
  };

  update();
  reducedMotion.addEventListener('change', update);
  return () => {
    reducedMotion.removeEventListener('change', update);
    stopLenis?.();
  };
}

/** Smooths wheel and touch scrolling on every device, unless the reader prefers reduced motion. */
export default function SmoothScroll(): null {
  useEffect(syncSmoothScrolling, []);
  return null;
}
