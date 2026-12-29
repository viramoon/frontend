import { useCallback, useState, useSyncExternalStore } from 'react';

function viewportTier(width: number) {
  if (!Number.isFinite(width) || width <= 0) return 'unmeasured';
  if (width < 768) return 'compact';
  if (width < 1440) return 'standard';
  if (width < 2440) return 'wide';
  return width < 3200 ? 'ultrawide' : '4k';
}

function deviceRatio() {
  const value = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function dprTier() {
  const ratio = deviceRatio();
  if (ratio < 1) return 'reduced';
  if (ratio === 1) return 'standard';
  if (ratio < 2) return 'scaled';
  return ratio < 3 ? 'high' : 'ultra';
}

// All panels belong to one window. Re-arm the exact resolution query even
// when the new ratio stays in the same tier, e.g. 1.25 → 1.5 → 2.
const subscribers = new Set<() => void>();
let unwatch: (() => void) | undefined;
let watchedRatio: number;

function watchResolution() {
  watchedRatio = deviceRatio();
  const media = window.matchMedia?.(`(resolution: ${watchedRatio}dppx)`);
  if (media?.addEventListener) {
    media.addEventListener('change', resolutionChanged);
    return () => media.removeEventListener('change', resolutionChanged);
  }
  if (media?.addListener) {
    media.addListener(resolutionChanged);
    return () => media.removeListener(resolutionChanged);
  }
}

function resolutionChanged() {
  if (!subscribers.size || deviceRatio() === watchedRatio) return;
  unwatch?.();
  unwatch = watchResolution();
  subscribers.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  if (typeof window === 'undefined') return () => {};
  subscribers.add(notify);
  if (subscribers.size === 1) {
    unwatch = watchResolution();
    window.addEventListener('resize', resolutionChanged);
  }
  return () => {
    subscribers.delete(notify);
    if (!subscribers.size) {
      unwatch?.();
      window.removeEventListener('resize', resolutionChanged);
      unwatch = undefined;
    }
  };
}

/** Spread onto the actual container. Each container measures its own CSS width. */
export function useViewportTiers() {
  const [tier, setTier] = useState(() => viewportTier(0));
  const dpr = useSyncExternalStore(subscribe, dprTier, () => 'standard');
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node || typeof window === 'undefined') return;
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(([entry]) => {
            if (entry) setTier(viewportTier(entry.contentRect.width));
          })
        : undefined;
    if (observer?.observe) {
      observer.observe(node);
      return () => observer.disconnect();
    }
    const measure = () => setTier(viewportTier(node.clientWidth));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return { ref, 'data-viewport-tier': tier, 'data-dpr-tier': dpr } as const;
}
