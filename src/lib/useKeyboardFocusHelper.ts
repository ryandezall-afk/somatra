import { useEffect } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { scheduleAppViewportSync } from './viewportSync';

const FOCUS_SCROLL_DELAYS_MS = [0, 120, 320] as const;

const NON_KEYBOARD_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isFocusableField(el: EventTarget | null): el is HTMLElement {
  if (!el || typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) {
    return false;
  }
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_KEYBOARD_INPUT_TYPES.has(type);
  }
  return false;
}

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = el.parentElement;
  while (current && current !== document.body && current !== document.documentElement) {
    if (current.dataset.somatraScrollRoot === 'true') {
      return current;
    }
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      current.scrollHeight > current.clientHeight + 1
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return document.querySelector<HTMLElement>('[data-somatra-scroll-root="true"]');
}

function readCssKeyboardHeightPx(): number {
  const raw = document.documentElement.style.getPropertyValue('--keyboard-height').trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function scrollFieldAboveKeyboard(target: HTMLElement): void {
  if (!target.isConnected) return;

  try {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch {
    try {
      target.scrollIntoView(true);
    } catch {
      // Ignore scroll errors on detached or unsupported elements
    }
  }

  const scrollParent = findScrollableAncestor(target);
  if (!scrollParent) return;

  const cssKbHeight = readCssKeyboardHeightPx();
  const vvHeight =
    typeof window.visualViewport?.height === 'number' &&
    Number.isFinite(window.visualViewport.height) &&
    window.visualViewport.height > 0
      ? window.visualViewport.height
      : window.innerHeight;
  const keyboardAdjustedHeight =
    cssKbHeight > 0 ? Math.max(120, window.innerHeight - cssKbHeight) : window.innerHeight;
  const visibleHeight = Math.min(vvHeight, keyboardAdjustedHeight);

  const rect = target.getBoundingClientRect();
  const parentRect = scrollParent.getBoundingClientRect();
  const visibleTop = Math.max(parentRect.top + 16, 16);
  const visibleBottom = Math.min(parentRect.bottom, visibleHeight) - 24;

  if (rect.bottom > visibleBottom || rect.top < visibleTop) {
    const desiredCenterY = visibleTop + Math.max(0, visibleBottom - visibleTop) * 0.45;
    const currentCenterY = rect.top + rect.height / 2;
    const deltaY = currentCenterY - desiredCenterY;
    if (Math.abs(deltaY) > 4) {
      const maxScroll = Math.max(0, scrollParent.scrollHeight - scrollParent.clientHeight);
      const nextTop = Math.max(0, Math.min(maxScroll, scrollParent.scrollTop + deltaY));
      try {
        scrollParent.scrollTo({ top: nextTop, behavior: 'smooth' });
      } catch {
        scrollParent.scrollTop = nextTop;
      }
    }
  }
}

/**
 * Global keyboard and input-focus helper for iOS / Android native (Capacitor) and Web:
 * - Strictly gates `@capacitor/keyboard` calls behind `Capacitor.isNativePlatform()`.
 * - Enables the native iOS keyboard accessory bar ("Done" button) on iOS native.
 * - Tracks `--keyboard-height` on `document.documentElement` and toggles `body.keyboard-open`
 *   via both native Capacitor Keyboard events and `window.visualViewport` fallback.
 * - Scrolls focused inputs/textareas/selects into the visible area above the keyboard on
 *   `focusin` (immediately + 120ms + 320ms) and on `keyboardWillShow` / `keyboardDidShow`.
 */
export function useKeyboardFocusHelper(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const docEl = document.documentElement;
    const body = document.body;

    let cancelled = false;
    let scrollTimers: Array<ReturnType<typeof globalThis.setTimeout>> = [];
    let nativeKeyboardHeight = 0;
    const listenerHandles: PluginListenerHandle[] = [];

    const clearScrollTimers = () => {
      for (const id of scrollTimers) {
        globalThis.clearTimeout(id);
      }
      scrollTimers = [];
    };

    const scheduleScrollIntoView = (target: HTMLElement | null) => {
      if (!target) return;
      clearScrollTimers();
      scrollTimers = FOCUS_SCROLL_DELAYS_MS.map((delayMs) =>
        globalThis.setTimeout(() => {
          if (cancelled || !target.isConnected) return;
          scrollFieldAboveKeyboard(target);
        }, delayMs)
      );
    };

    const setKeyboardOpenState = (heightPx: number) => {
      const normalized = Number.isFinite(heightPx) && heightPx > 0 ? Math.round(heightPx) : 0;
      docEl.style.setProperty('--keyboard-height', `${normalized}px`);
      if (normalized > 0) {
        body?.classList.add('keyboard-open');
      } else {
        body?.classList.remove('keyboard-open');
      }
      scheduleAppViewportSync();
    };

    const syncFromVisualViewport = () => {
      const vv = window.visualViewport;
      if (!vv || nativeKeyboardHeight > 0) return;
      const diff = Math.round(window.innerHeight - vv.height);
      if (isFocusableField(document.activeElement) && diff > 120) {
        setKeyboardOpenState(diff);
        scrollFieldAboveKeyboard(document.activeElement);
      } else if (diff <= 40 && !isFocusableField(document.activeElement)) {
        setKeyboardOpenState(0);
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (isFocusableField(event.target)) {
        scheduleScrollIntoView(event.target);
        syncFromVisualViewport();
      }
    };

    const handleFocusOut = () => {
      globalThis.setTimeout(() => {
        if (cancelled) return;
        if (!isFocusableField(document.activeElement) && nativeKeyboardHeight === 0) {
          syncFromVisualViewport();
        }
      }, 80);
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    window.visualViewport?.addEventListener('resize', syncFromVisualViewport);
    window.visualViewport?.addEventListener('scroll', syncFromVisualViewport);

    let isNative = false;
    try {
      isNative = Capacitor.isNativePlatform();
    } catch {
      isNative = false;
    }

    if (isNative) {
      void (async () => {
        try {
          const { Keyboard } = await import('@capacitor/keyboard');
          if (cancelled) return;

          if (Capacitor.getPlatform() === 'ios') {
            void Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => {});
          }

          const register = async (handlePromise: Promise<PluginListenerHandle>) => {
            const handle = await handlePromise;
            if (cancelled) {
              await handle.remove().catch(() => {});
              return;
            }
            listenerHandles.push(handle);
          };

          await Promise.all([
            register(
              Keyboard.addListener('keyboardWillShow', (info) => {
                nativeKeyboardHeight = info.keyboardHeight;
                setKeyboardOpenState(info.keyboardHeight);
                if (isFocusableField(document.activeElement)) {
                  scheduleScrollIntoView(document.activeElement);
                }
              })
            ),
            register(
              Keyboard.addListener('keyboardDidShow', (info) => {
                nativeKeyboardHeight = info.keyboardHeight;
                setKeyboardOpenState(info.keyboardHeight);
                if (isFocusableField(document.activeElement)) {
                  scheduleScrollIntoView(document.activeElement);
                }
              })
            ),
            register(
              Keyboard.addListener('keyboardWillHide', () => {
                nativeKeyboardHeight = 0;
                setKeyboardOpenState(0);
              })
            ),
            register(
              Keyboard.addListener('keyboardDidHide', () => {
                nativeKeyboardHeight = 0;
                setKeyboardOpenState(0);
              })
            ),
          ]);
        } catch {
          // Ignore if Keyboard plugin is unavailable in the current environment
        }
      })();
    }

    return () => {
      cancelled = true;
      clearScrollTimers();
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      window.visualViewport?.removeEventListener('resize', syncFromVisualViewport);
      window.visualViewport?.removeEventListener('scroll', syncFromVisualViewport);
      docEl.style.setProperty('--keyboard-height', '0px');
      body?.classList.remove('keyboard-open');
      for (const handle of listenerHandles) {
        void handle.remove().catch(() => {});
      }
    };
  }, []);
}
