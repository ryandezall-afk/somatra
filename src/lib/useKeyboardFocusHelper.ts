import { useEffect } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { scheduleAppViewportSync } from './viewportSync';

const FOCUS_SCROLL_DELAY_MS = 120;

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

/**
 * Global keyboard and input-focus helper for iOS / Android native (Capacitor) and Web:
 * - Strictly gates `@capacitor/keyboard` calls behind `Capacitor.isNativePlatform()`.
 * - Enables the native iOS keyboard accessory bar ("Done" button) on iOS native.
 * - Tracks `--keyboard-height` on `document.documentElement` and toggles `body.keyboard-open`
 *   so fixed bottom navigation hides while typing.
 * - Scrolls focused inputs/textareas/selects into the center of the visible viewport on
 *   `focusin` and again on `keyboardDidShow`.
 */
export function useKeyboardFocusHelper(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const docEl = document.documentElement;
    const body = document.body;

    let cancelled = false;
    let scrollTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
    const listenerHandles: PluginListenerHandle[] = [];

    const clearScrollTimer = () => {
      if (scrollTimer !== null) {
        globalThis.clearTimeout(scrollTimer);
        scrollTimer = null;
      }
    };

    const scheduleScrollIntoView = (target: HTMLElement | null) => {
      if (!target) return;
      clearScrollTimer();
      scrollTimer = globalThis.setTimeout(() => {
        scrollTimer = null;
        if (cancelled || !target.isConnected) return;
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          try {
            target.scrollIntoView(true);
          } catch {
            // Ignore scroll errors on detached or unsupported elements
          }
        }
      }, FOCUS_SCROLL_DELAY_MS);
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (isFocusableField(event.target)) {
        scheduleScrollIntoView(event.target);
      }
    };

    document.addEventListener('focusin', handleFocusIn, true);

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
                setKeyboardOpenState(info.keyboardHeight);
              })
            ),
            register(
              Keyboard.addListener('keyboardDidShow', (info) => {
                setKeyboardOpenState(info.keyboardHeight);
                if (isFocusableField(document.activeElement)) {
                  scheduleScrollIntoView(document.activeElement);
                }
              })
            ),
            register(
              Keyboard.addListener('keyboardWillHide', () => {
                setKeyboardOpenState(0);
              })
            ),
            register(
              Keyboard.addListener('keyboardDidHide', () => {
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
      clearScrollTimer();
      document.removeEventListener('focusin', handleFocusIn, true);
      docEl.style.setProperty('--keyboard-height', '0px');
      body?.classList.remove('keyboard-open');
      for (const handle of listenerHandles) {
        void handle.remove().catch(() => {});
      }
    };
  }, []);
}
