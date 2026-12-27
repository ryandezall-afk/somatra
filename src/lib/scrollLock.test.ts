import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAppScrollLockCount,
  lockAppScroll,
  resetAppScrollLockForTests,
  unlockAppScroll,
} from './scrollLock.ts';

function createMockScrollRoot() {
  const attrs = new Map<string, string>();
  const style: Record<string, string> = {
    overflow: '',
    pointerEvents: '',
    touchAction: '',
  };
  return {
    isConnected: true,
    style,
    setAttribute(key: string, value: string) {
      attrs.set(key, value);
    },
    getAttribute(key: string) {
      return attrs.get(key) ?? null;
    },
    removeAttribute(key: string) {
      attrs.delete(key);
    },
  };
}

describe('scrollLock', () => {
  const originalDocument = (globalThis as { document?: unknown }).document;

  beforeEach(() => {
    resetAppScrollLockForTests();
  });

  afterEach(() => {
    resetAppScrollLockForTests();
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });

  it('ref-counts nested locks and restores styles only when count reaches 0', () => {
    const scrollRoot = createMockScrollRoot();
    const bodyStyle: Record<string, string> = { overflow: 'auto' };

    (globalThis as { document?: unknown }).document = {
      querySelector: (selector: string) =>
        selector === '[data-somatra-scroll-root="true"]' ? scrollRoot : null,
      body: { style: bodyStyle },
    };

    lockAppScroll();
    assert.equal(getAppScrollLockCount(), 1);
    assert.equal(scrollRoot.style.overflow, 'hidden');
    assert.equal(scrollRoot.style.pointerEvents, 'none');
    assert.equal(scrollRoot.style.touchAction, 'none');
    assert.equal(scrollRoot.getAttribute('data-somatra-scroll-locked'), 'true');
    assert.equal(bodyStyle.overflow, 'hidden');

    // Nested modal opens
    lockAppScroll();
    assert.equal(getAppScrollLockCount(), 2);

    // First modal closes — must remain locked
    unlockAppScroll();
    assert.equal(getAppScrollLockCount(), 1);
    assert.equal(scrollRoot.style.overflow, 'hidden');
    assert.equal(scrollRoot.style.pointerEvents, 'none');
    assert.equal(scrollRoot.getAttribute('data-somatra-scroll-locked'), 'true');

    // Last modal closes — must restore cleanly
    unlockAppScroll();
    assert.equal(getAppScrollLockCount(), 0);
    assert.equal(scrollRoot.style.overflow, '');
    assert.equal(scrollRoot.style.pointerEvents, '');
    assert.equal(scrollRoot.style.touchAction, '');
    assert.equal(scrollRoot.getAttribute('data-somatra-scroll-locked'), null);
    assert.equal(bodyStyle.overflow, 'auto');

    // Extra unlock is a safe no-op
    unlockAppScroll();
    assert.equal(getAppScrollLockCount(), 0);
  });
});
