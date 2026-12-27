import { useEffect } from 'react';

const SCROLL_ROOT_SELECTOR = '[data-somatra-scroll-root="true"]';
const SCROLL_LOCKED_ATTR = 'data-somatra-scroll-locked';

interface SavedScrollRootStyles {
  element: HTMLElement;
  overflow: string;
  pointerEvents: string;
  touchAction: string;
}

let lockCount = 0;
let savedRootStyles: SavedScrollRootStyles | null = null;
let savedBodyOverflow: string | null = null;

function findScrollRoot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>(SCROLL_ROOT_SELECTOR);
}

/**
 * Ref-counted scroll lock for the underlying AppShell scroll container.
 * Keeps the background page inert (`overflow: hidden`, `pointer-events: none`,
 * `touch-action: none`) while one or more portaled modals/sheets are open,
 * preventing iOS WKWebView from hijacking touch scrolls into `<main>`.
 */
export function lockAppScroll(): void {
  lockCount += 1;
  if (lockCount !== 1 || typeof document === 'undefined') return;

  const scrollRoot = findScrollRoot();
  if (scrollRoot) {
    savedRootStyles = {
      element: scrollRoot,
      overflow: scrollRoot.style.overflow,
      pointerEvents: scrollRoot.style.pointerEvents,
      touchAction: scrollRoot.style.touchAction,
    };
    scrollRoot.style.overflow = 'hidden';
    scrollRoot.style.pointerEvents = 'none';
    scrollRoot.style.touchAction = 'none';
    scrollRoot.setAttribute(SCROLL_LOCKED_ATTR, 'true');
  } else {
    savedRootStyles = null;
  }

  if (document.body) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
}

/**
 * Decrements the active modal lock count and restores scroll root interactivity
 * only when the last open modal/sheet closes.
 */
export function unlockAppScroll(): void {
  if (lockCount <= 0) {
    lockCount = 0;
    return;
  }

  lockCount -= 1;
  if (lockCount !== 0 || typeof document === 'undefined') return;

  const targetRoot =
    savedRootStyles && savedRootStyles.element.isConnected
      ? savedRootStyles.element
      : findScrollRoot();

  if (targetRoot) {
    targetRoot.style.overflow = savedRootStyles?.overflow ?? '';
    targetRoot.style.pointerEvents = savedRootStyles?.pointerEvents ?? '';
    targetRoot.style.touchAction = savedRootStyles?.touchAction ?? '';
    targetRoot.removeAttribute(SCROLL_LOCKED_ATTR);
  }
  savedRootStyles = null;

  if (document.body && savedBodyOverflow !== null) {
    document.body.style.overflow = savedBodyOverflow;
  }
  savedBodyOverflow = null;
}

/**
 * React hook that locks the underlying app scroll container whenever `active` is true
 * and cleanly unlocks on close or unmount.
 */
export function useAppScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    lockAppScroll();
    return () => {
      unlockAppScroll();
    };
  }, [active]);
}

export function getAppScrollLockCount(): number {
  return lockCount;
}

export function resetAppScrollLockForTests(): void {
  while (lockCount > 0) {
    unlockAppScroll();
  }
  savedRootStyles = null;
  savedBodyOverflow = null;
}
