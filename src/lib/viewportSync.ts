import { useEffect } from 'react';

const RECALC_DELAYS_MS = [100, 350] as const;

let pendingTimers: Array<ReturnType<typeof globalThis.setTimeout>> = [];

function clearPendingSyncTimers(): void {
  for (const id of pendingTimers) {
    globalThis.clearTimeout(id);
  }
  pendingTimers = [];
}

function isEditableElementFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(active.isContentEditable);
}

/**
 * Computes the active viewport height in CSS pixels.
 * Uses `Math.round(window.visualViewport?.height ?? window.innerHeight)` when no software
 * keyboard is open, falling back to `window.innerHeight` while typing so the shell does not
 * collapse behind the iOS keyboard.
 */
export function resolveAppViewportHeight(): number {
  if (typeof window === 'undefined') return 0;

  const innerHeight = Number.isFinite(window.innerHeight) ? Math.round(window.innerHeight) : 0;
  const vvHeightRaw = window.visualViewport?.height;
  const vvHeight =
    typeof vvHeightRaw === 'number' && Number.isFinite(vvHeightRaw) && vvHeightRaw > 0
      ? Math.round(vvHeightRaw)
      : 0;

  const keyboardLikelyOpen =
    isEditableElementFocused() && vvHeight > 0 && innerHeight > 0 && innerHeight - vvHeight > 120;

  if (keyboardLikelyOpen) {
    return innerHeight;
  }

  return vvHeight > 0 ? vvHeight : innerHeight;
}

/**
 * Synchronizes `--app-height` on `<html>`, resets outer document scroll offsets to (0, 0),
 * and triggers a synchronous zero-flicker reflow on `#root` and fixed bars so iOS WKWebView
 * immediately recalculates `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`
 * after landscape <-> portrait rotations or fullscreen exits.
 */
export function syncAppViewport(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const docEl = document.documentElement;
  const height = resolveAppViewportHeight();
  const fullVw = Number.isFinite(window.innerWidth) ? Math.round(window.innerWidth) : 0;
  const fullVh = Number.isFinite(window.innerHeight) ? Math.round(window.innerHeight) : 0;

  if (fullVw > 0) {
    docEl.style.setProperty('--vw', `${fullVw}px`);
  }
  if (fullVh > 0) {
    docEl.style.setProperty('--vh', `${fullVh}px`);
  }

  if (height > 0) {
    // Synchronous micro-invalidation before paint forces iOS WebKit to recompute
    // `var(--app-height)` and `env(safe-area-inset-*)` even when pixel height repeats.
    docEl.style.setProperty('--app-height', `${height + 0.01}px`);
    const rootEl = document.getElementById('root');
    if (rootEl) {
      void rootEl.offsetHeight;
    }
    docEl.style.setProperty('--app-height', `${height}px`);
  }

  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    window.scrollTo(0, 0);
  }
  docEl.scrollTop = 0;
  docEl.scrollLeft = 0;
  if (document.body) {
    document.body.scrollTop = 0;
    document.body.scrollLeft = 0;
  }

  const rootEl = document.getElementById('root');
  if (rootEl) {
    void rootEl.offsetHeight;
  }

  const fixedBars = document.querySelectorAll<HTMLElement>('[data-somatra-fixed-bar="true"]');
  fixedBars.forEach((bar) => {
    void bar.offsetHeight;
  });
}

/**
 * Runs an immediate viewport/safe-area sync followed by staggered passes at 100ms and 350ms
 * so layout settles cleanly after iOS WKWebView completes its rotation animation.
 */
export function scheduleAppViewportSync(): void {
  if (typeof window === 'undefined') return;

  clearPendingSyncTimers();
  syncAppViewport();

  pendingTimers = RECALC_DELAYS_MS.map((delayMs) =>
    globalThis.setTimeout(() => {
      syncAppViewport();
    }, delayMs)
  );
}

/**
 * App-root hook that keeps `--app-height`, document scroll offsets, and iOS safe-area insets
 * synchronized across resize, orientationchange, visualViewport resize, pageshow, and
 * visibilitychange events.
 */
export function useIosViewportSync(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const handleViewportEvent = () => {
      scheduleAppViewportSync();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleAppViewportSync();
      }
    };

    scheduleAppViewportSync();

    window.addEventListener('resize', handleViewportEvent, { passive: true });
    window.addEventListener('orientationchange', handleViewportEvent, { passive: true });
    window.addEventListener('pageshow', handleViewportEvent, { passive: true });
    window.visualViewport?.addEventListener('resize', handleViewportEvent);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearPendingSyncTimers();
      window.removeEventListener('resize', handleViewportEvent);
      window.removeEventListener('orientationchange', handleViewportEvent);
      window.removeEventListener('pageshow', handleViewportEvent);
      window.visualViewport?.removeEventListener('resize', handleViewportEvent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);
}
