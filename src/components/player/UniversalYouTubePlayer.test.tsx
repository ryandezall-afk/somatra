import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createYouTubePlayerController,
  DEFAULT_IOS_YOUTUBE_EMBED_PROXY_URL,
  FULL_BLEED_IFRAME_STYLES,
  getUniversalPlayerContainerClassName,
  IOS_YOUTUBE_EMBED_REV,
  resolveIosYouTubeProxyUrl,
  UniversalYouTubePlayer,
} from './UniversalYouTubePlayer';
import type { YTPlayerInstance, YTPlayerOptions } from './youtubeIframeApi';

class MockStyleDeclaration {
  private map = new Map<string, { value: string; priority: string }>();
  writeCount = 0;

  setProperty(prop: string, value: string, priority = ''): void {
    this.writeCount += 1;
    this.map.set(prop, { value, priority });
  }

  getPropertyValue(prop: string): string {
    return this.map.get(prop)?.value ?? '';
  }

  getPropertyPriority(prop: string): string {
    return this.map.get(prop)?.priority ?? '';
  }
}

class MockElement {
  tagName: string;
  className = '';
  children: MockElement[] = [];
  parentNode: MockElement | null = null;
  attributes = new Map<string, string>();
  style = new MockStyleDeclaration();
  clientWidth = 0;
  clientHeight = 0;
  private rectWidth = 0;
  private rectHeight = 0;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  setRect(width: number, height: number): void {
    this.rectWidth = width;
    this.rectHeight = height;
    this.clientWidth = width;
    this.clientHeight = height;
  }

  getBoundingClientRect(): { width: number; height: number } {
    return { width: this.rectWidth, height: this.rectHeight };
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: MockElement): MockElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChild(nextChild: MockElement, oldChild: MockElement): MockElement {
    const idx = this.children.indexOf(oldChild);
    if (idx >= 0) {
      nextChild.parentNode = this;
      oldChild.parentNode = null;
      this.children[idx] = nextChild;
    }
    return oldChild;
  }

  querySelector(selector: string): MockElement | null {
    const targetTag = selector.toUpperCase();
    for (const child of this.children) {
      if (child.tagName === targetTag) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  set innerHTML(val: string) {
    if (val === '') {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
    }
  }

  get innerHTML(): string {
    return '';
  }
}

function assertFullBleedIframe(iframe: MockElement, contextLabel: string): void {
  assert.equal(iframe.getAttribute('width'), '100%', `${contextLabel}: width attribute must be 100%`);
  assert.equal(iframe.getAttribute('height'), '100%', `${contextLabel}: height attribute must be 100%`);

  for (const [prop, expectedValue] of FULL_BLEED_IFRAME_STYLES) {
    assert.equal(
      iframe.style.getPropertyValue(prop),
      expectedValue,
      `${contextLabel}: style.${prop} must be ${expectedValue}`
    );
    assert.equal(
      iframe.style.getPropertyPriority(prop),
      'important',
      `${contextLabel}: style.${prop} must be !important`
    );
  }
}

interface FakeEnvHandles {
  windowListeners: Map<string, Set<() => void>>;
  docListeners: Map<string, Set<() => void>>;
  resizeCallbacks: Array<() => void>;
  mutationCallbacks: Array<() => void>;
  restore: () => void;
}

function installFakeDomGlobals(): FakeEnvHandles {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevResizeObserver = globalThis.ResizeObserver;
  const prevMutationObserver = globalThis.MutationObserver;

  const windowListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  const resizeCallbacks: Array<() => void> = [];
  const mutationCallbacks: Array<() => void> = [];

  const addToMap = (map: Map<string, Set<() => void>>, event: string, cb: () => void) => {
    let set = map.get(event);
    if (!set) {
      set = new Set();
      map.set(event, set);
    }
    set.add(cb);
  };

  const removeFromMap = (map: Map<string, Set<() => void>>, event: string, cb: () => void) => {
    map.get(event)?.delete(cb);
  };

  (globalThis as unknown as Record<string, unknown>).window = {
    location: { origin: 'https://somatra.app' },
    requestAnimationFrame: (cb: () => void) => {
      cb();
      return 1;
    },
    cancelAnimationFrame: () => {},
    addEventListener: (event: string, cb: () => void) => addToMap(windowListeners, event, cb),
    removeEventListener: (event: string, cb: () => void) => removeFromMap(windowListeners, event, cb),
    visualViewport: {
      addEventListener: (event: string, cb: () => void) =>
        addToMap(windowListeners, `visualViewport:${event}`, cb),
      removeEventListener: (event: string, cb: () => void) =>
        removeFromMap(windowListeners, `visualViewport:${event}`, cb),
    },
  };

  (globalThis as unknown as Record<string, unknown>).document = {
    createElement: (tag: string) => new MockElement(tag),
    addEventListener: (event: string, cb: () => void) => addToMap(docListeners, event, cb),
    removeEventListener: (event: string, cb: () => void) => removeFromMap(docListeners, event, cb),
  };

  (globalThis as unknown as Record<string, unknown>).ResizeObserver = class {
    constructor(cb: () => void) {
      resizeCallbacks.push(cb);
    }
    observe(): void {}
    disconnect(): void {}
  };

  (globalThis as unknown as Record<string, unknown>).MutationObserver = class {
    constructor(cb: () => void) {
      mutationCallbacks.push(cb);
    }
    observe(): void {}
    disconnect(): void {}
    takeRecords(): MutationRecord[] {
      return [];
    }
  };

  return {
    windowListeners,
    docListeners,
    resizeCallbacks,
    mutationCallbacks,
    restore: () => {
      (globalThis as unknown as Record<string, unknown>).window = prevWindow;
      (globalThis as unknown as Record<string, unknown>).document = prevDocument;
      (globalThis as unknown as Record<string, unknown>).ResizeObserver = prevResizeObserver;
      (globalThis as unknown as Record<string, unknown>).MutationObserver = prevMutationObserver;
    },
  };
}

function createHostileFakeYTApi() {
  const createdOptions: YTPlayerOptions[] = [];
  const loadVideoCalls: Array<{ videoId: string; startSeconds?: number }> = [];
  const setSizeCalls: Array<{ width: number; height: number }> = [];
  let createdIframe: MockElement | null = null;
  let capturedEvents: YTPlayerOptions['events'] | undefined;
  let playerInstance: YTPlayerInstance | null = null;
  let destroyCount = 0;

  class FakeYTPlayer implements YTPlayerInstance {
    constructor(element: HTMLElement | string, options: YTPlayerOptions) {
      createdOptions.push(options);
      capturedEvents = options.events;

      // Simulate YouTube replacing the target <div> with an <iframe> that initially
      // gets polluted with legacy 300x150 pixel sizing (the exact bug we guard against)
      const targetEl = element as unknown as MockElement;
      const iframe = new MockElement('iframe');
      iframe.setAttribute('width', '300');
      iframe.setAttribute('height', '150');
      iframe.style.setProperty('width', '300px');
      iframe.style.setProperty('height', '150px');
      targetEl.parentNode?.replaceChild(iframe, targetEl);
      createdIframe = iframe;
      playerInstance = this;
    }

    playVideo(): void {}
    pauseVideo(): void {}
    stopVideo(): void {}
    seekTo(): void {}
    getCurrentTime(): number {
      return 12;
    }
    getDuration(): number {
      return 600;
    }
    getPlayerState(): number {
      return 1;
    }
    setVolume(): void {}
    getVolume(): number {
      return 100;
    }
    mute(): void {}
    unMute(): void {}
    isMuted(): boolean {
      return false;
    }

    loadVideoById(videoId: string, startSeconds?: number): void {
      loadVideoCalls.push({ videoId, startSeconds });
      // Simulate YouTube mutating iframe dimensions during session video transition
      if (createdIframe) {
        createdIframe.setAttribute('width', '300');
        createdIframe.setAttribute('height', '150');
        createdIframe.style.setProperty('width', '300px');
        createdIframe.style.setProperty('height', '150px');
      }
    }

    setSize(width: number, height: number): void {
      setSizeCalls.push({ width, height });
      // YT.Player.setSize writes fixed pixel attributes onto the iframe
      if (createdIframe) {
        createdIframe.setAttribute('width', String(width));
        createdIframe.setAttribute('height', String(height));
      }
    }

    getIframe(): HTMLIFrameElement {
      return createdIframe as unknown as HTMLIFrameElement;
    }

    destroy(): void {
      destroyCount += 1;
    }
  }

  return {
    loadApi: async () => ({
      Player: FakeYTPlayer as unknown as NonNullable<Window['YT']>['Player'],
      PlayerState: {
        UNSTARTED: -1 as const,
        ENDED: 0 as const,
        PLAYING: 1 as const,
        PAUSED: 2 as const,
        BUFFERING: 3 as const,
        CUED: 5 as const,
      },
    }),
    getIframe: () => createdIframe,
    getPlayer: () => playerInstance,
    triggerReady: () => {
      if (playerInstance) {
        capturedEvents?.onReady?.({ target: playerInstance });
      }
    },
    triggerStateChange: (state: number) => {
      if (playerInstance) {
        // Simulate YouTube mutating iframe dimensions on state change
        if (createdIframe) {
          createdIframe.style.setProperty('width', '300px');
          createdIframe.style.setProperty('height', '150px');
        }
        capturedEvents?.onStateChange?.({ data: state, target: playerInstance });
      }
    },
    createdOptions,
    loadVideoCalls,
    setSizeCalls,
    getDestroyCount: () => destroyCount,
  };
}

test('UniversalYouTubePlayer renders explicit inline aspect-video and fullscreen h-full containers with isolated mount host and HUD layering', () => {
  const inlineHtml = renderToStaticMarkup(
    React.createElement(
      UniversalYouTubePlayer,
      {
        videoId: 'ml6cT4AZdqI',
        title: 'HIIT Cardio Burn',
        isPlaying: true,
        isFullscreen: false,
      },
      React.createElement('div', { className: 'pointer-events-none absolute inset-x-3 top-3 z-20' }, 'HUD')
    )
  );

  assert.ok(inlineHtml.includes('data-player-mode="inline"'));
  assert.ok(inlineHtml.includes('aspect-video'));
  assert.ok(inlineHtml.includes('w-full'));
  assert.ok(inlineHtml.includes('overflow-hidden'));
  assert.ok(inlineHtml.includes('bg-black'));
  assert.ok(inlineHtml.includes('somatra-yt-mount-wrap pointer-events-none absolute inset-0 z-0 h-full w-full'));
  // Dedicated non-React-mutated mount host has zero inner React children
  assert.ok(inlineHtml.includes('<div class="somatra-yt-stage pointer-events-none"></div>'));
  assert.ok(inlineHtml.includes('HUD'));

  const fullscreenHtml = renderToStaticMarkup(
    React.createElement(UniversalYouTubePlayer, {
      videoId: 'ml6cT4AZdqI',
      title: 'HIIT Cardio Burn',
      isPlaying: true,
      isFullscreen: true,
    })
  );

  assert.ok(fullscreenHtml.includes('data-player-mode="fullscreen"'));
  assert.ok(fullscreenHtml.includes('h-full'));
  assert.ok(fullscreenHtml.includes('min-h-0'));
  assert.ok(fullscreenHtml.includes('w-full'));
  assert.ok(fullscreenHtml.includes('flex-1'));
  assert.ok(!fullscreenHtml.includes('aspect-video'));

  assert.ok(getUniversalPlayerContainerClassName(false).includes('aspect-video'));
  assert.ok(getUniversalPlayerContainerClassName(true).includes('h-full'));
});

test('1. Initial mount (single workout & multi-video session) locks YT.Player iframe to 100% full-bleed even when YT injects 300x150', async () => {
  const env = installFakeDomGlobals();
  try {
    const fakeYt = createHostileFakeYTApi();
    const container = new MockElement('div');
    container.setRect(390, 219);
    const mountHost = new MockElement('div');
    let readyFlag = false;

    const controller = createYouTubePlayerController({
      containerEl: container as unknown as HTMLElement,
      mountHostEl: mountHost as unknown as HTMLElement,
      initialVideoId: 'ml6cT4AZdqI',
      initialIsPlaying: true,
      origin: 'https://somatra.app',
      loadApi: fakeYt.loadApi,
      callbacks: {
        onReadyChange: (r) => {
          readyFlag = r;
        },
      },
    });

    await controller.mount();

    assert.equal(fakeYt.createdOptions.length, 1);
    assert.equal(fakeYt.createdOptions[0].width, '100%');
    assert.equal(fakeYt.createdOptions[0].height, '100%');
    assert.equal(fakeYt.createdOptions[0].videoId, 'ml6cT4AZdqI');

    const iframe = fakeYt.getIframe();
    assert.ok(iframe, 'YT.Player must create an iframe inside the isolated mount host');
    assertFullBleedIframe(iframe, 'Immediately after mount');

    fakeYt.triggerReady();
    assert.equal(readyFlag, true);
    assertFullBleedIframe(iframe, 'After onReady');
    assert.ok(
      fakeYt.setSizeCalls.some((c) => c.width === 390 && c.height === 219),
      'setSize must sync with live container dimensions'
    );

    controller.destroy();
    assert.equal(fakeYt.getDestroyCount(), 1);
  } finally {
    env.restore();
  }
});

test('2. Multi-video session switch (Video 1 -> Video 2) preserves full-bleed iframe sizing via loadVideoById and onStateChange', async () => {
  const env = installFakeDomGlobals();
  try {
    const fakeYt = createHostileFakeYTApi();
    const container = new MockElement('div');
    container.setRect(390, 219);
    const mountHost = new MockElement('div');

    const controller = createYouTubePlayerController({
      containerEl: container as unknown as HTMLElement,
      mountHostEl: mountHost as unknown as HTMLElement,
      initialVideoId: 'video_one_id',
      initialIsPlaying: true,
      loadApi: fakeYt.loadApi,
    });

    await controller.mount();
    fakeYt.triggerReady();

    const iframe = fakeYt.getIframe();
    assert.ok(iframe);
    assertFullBleedIframe(iframe, 'Video 1 mounted');

    // Switch to Video 2 in session — hostile fake YT resets iframe to 300x150 inside loadVideoById
    controller.setVideoId('video_two_id');

    assert.equal(fakeYt.createdOptions.length, 1, 'Must reuse single YT.Player instance without remounting');
    assert.equal(fakeYt.loadVideoCalls.length, 1);
    assert.equal(fakeYt.loadVideoCalls[0].videoId, 'video_two_id');
    assertFullBleedIframe(iframe, 'Immediately after Video 1 -> Video 2 loadVideoById');

    // Simulate YouTube buffering -> playing state transitions mutating iframe inline styles
    fakeYt.triggerStateChange(3);
    assertFullBleedIframe(iframe, 'After Video 2 BUFFERING state change');

    fakeYt.triggerStateChange(1);
    assertFullBleedIframe(iframe, 'After Video 2 PLAYING state change');

    // Simulate asynchronous DOM attribute mutation caught by MutationObserver
    iframe.style.setProperty('width', '300px');
    iframe.style.setProperty('height', '150px');
    for (const cb of env.mutationCallbacks) cb();
    assertFullBleedIframe(iframe, 'After MutationObserver re-lock');

    // Verify idempotency: firing MutationObserver again when already full-bleed performs ZERO DOM writes
    const writesBefore = iframe.style.writeCount;
    const setSizeCountBefore = fakeYt.setSizeCalls.length;
    for (const cb of env.mutationCallbacks) cb();
    assert.equal(iframe.style.writeCount, writesBefore, 'Already full-bleed iframe must not trigger redundant style writes');
    assert.equal(fakeYt.setSizeCalls.length, setSizeCountBefore, 'MutationObserver must never re-invoke player.setSize()');

    controller.destroy();
  } finally {
    env.restore();
  }
});

test('3. Toggling fullscreen / landscape / portrait re-syncs dimensions and keeps iframe unconditionally full-bleed', async () => {
  const env = installFakeDomGlobals();
  try {
    const fakeYt = createHostileFakeYTApi();
    const container = new MockElement('div');
    container.setRect(390, 219); // Mobile portrait inline 16:9
    const mountHost = new MockElement('div');

    const controller = createYouTubePlayerController({
      containerEl: container as unknown as HTMLElement,
      mountHostEl: mountHost as unknown as HTMLElement,
      initialVideoId: 'ml6cT4AZdqI',
      initialIsPlaying: true,
      loadApi: fakeYt.loadApi,
    });

    await controller.mount();
    fakeYt.triggerReady();

    const iframe = fakeYt.getIframe();
    assert.ok(iframe);

    // Enter fullscreen portrait (390x844)
    container.setRect(390, 844);
    controller.setFullscreen(true);
    for (const cb of env.docListeners.get('fullscreenchange') ?? []) cb();
    assert.ok(
      fakeYt.setSizeCalls.some((c) => c.width === 390 && c.height === 844),
      'Fullscreen portrait must sync setSize(390, 844)'
    );
    assertFullBleedIframe(iframe, 'Fullscreen portrait');

    // Rotate to mobile landscape (844x390)
    container.setRect(844, 390);
    for (const cb of env.windowListeners.get('orientationchange') ?? []) cb();
    for (const cb of env.resizeCallbacks) cb();
    assert.ok(
      fakeYt.setSizeCalls.some((c) => c.width === 844 && c.height === 390),
      'Landscape orientation must sync setSize(844, 390)'
    );
    assertFullBleedIframe(iframe, 'Fullscreen landscape');

    // Exit fullscreen back to mobile portrait inline (390x219)
    container.setRect(390, 219);
    controller.setFullscreen(false);
    for (const cb of env.windowListeners.get('resize') ?? []) cb();
    const lastSize = fakeYt.setSizeCalls[fakeYt.setSizeCalls.length - 1];
    assert.deepEqual(lastSize, { width: 390, height: 219 });
    assertFullBleedIframe(iframe, 'Inline portrait after exiting fullscreen');

    controller.destroy();
  } finally {
    env.restore();
  }
});

test('index.css defines unconditional full-bleed !important CSS lock for UniversalYouTubePlayer iframes', () => {
  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  assert.ok(css.includes('.somatra-video-stage-16x9'));
  assert.ok(css.includes('position: absolute;'));
  assert.ok(css.includes('top: 50%;'));
  assert.ok(css.includes('left: 50%;'));
  assert.ok(css.includes('transform: translate(-50%, -50%);'));
  assert.ok(css.includes('width: min(var(--vw, 100vw), calc(var(--vh, 100vh) * 16 / 9));'));
  assert.ok(css.includes('height: min(var(--vh, 100vh), calc(var(--vw, 100vw) * 9 / 16));'));
  assert.ok(css.includes('transform: none !important;'));
  assert.ok(css.includes('.somatra-yt-mount-wrap iframe'));
  assert.ok(css.includes('.somatra-yt-stage iframe'));
  assert.ok(css.includes('position: absolute !important;'));
  assert.ok(css.includes('inset: 0 !important;'));
  assert.ok(css.includes('width: 100% !important;'));
  assert.ok(css.includes('height: 100% !important;'));
  assert.ok(css.includes('max-width: none !important;'));
  assert.ok(css.includes('max-height: none !important;'));
  assert.ok(css.includes('border: 0 !important;'));
  assert.ok(css.includes('display: block !important;'));
});

test('resolveIosYouTubeProxyUrl routes native iOS embeds through VITE_YOUTUBE_EMBED_PROXY_URL or built-in default while leaving Android/Web unchanged', () => {
  assert.equal(
    resolveIosYouTubeProxyUrl('ml6cT4AZdqI', {
      isIosNative: false,
      proxyBaseUrl: 'https://somatra.example.com/youtube-embed.html',
    }),
    null
  );

  assert.equal(
    resolveIosYouTubeProxyUrl('ml6cT4AZdqI', {
      isIosNative: true,
      proxyBaseUrl: '',
    }),
    `${DEFAULT_IOS_YOUTUBE_EMBED_PROXY_URL}?v=ml6cT4AZdqI&embedRev=${IOS_YOUTUBE_EMBED_REV}`
  );

  assert.equal(
    resolveIosYouTubeProxyUrl('ml6cT4AZdqI', {
      isIosNative: true,
      proxyBaseUrl: 'https://somatra.example.com/youtube-embed.html',
      autoplay: true,
      startSec: 45,
      mute: true,
    }),
    `https://somatra.example.com/youtube-embed.html?v=ml6cT4AZdqI&autoplay=1&start=45&mute=1&embedRev=${IOS_YOUTUBE_EMBED_REV}`
  );
});

test('public/youtube-embed.html sets strict-origin-when-cross-origin referrer and full-bleed nocookie iframe params', () => {
  const proxyHtmlPath = path.resolve(process.cwd(), 'public/youtube-embed.html');
  const html = fs.readFileSync(proxyHtmlPath, 'utf8');

  assert.ok(html.includes('<meta name="referrer" content="strict-origin-when-cross-origin" />'));
  assert.ok(html.includes('https://www.youtube-nocookie.com/embed/'));
  assert.ok(html.includes("embedUrl.searchParams.set('playsinline', '1')"));
  assert.ok(html.includes("embedUrl.searchParams.set('rel', '0')"));
  assert.ok(html.includes("embedUrl.searchParams.set('modestbranding', '1')"));
  assert.ok(html.includes("embedUrl.searchParams.set('enablejsapi', '1')"));
  assert.ok(html.includes("embedUrl.searchParams.set('cc_load_policy', '0')"));
  assert.ok(html.includes("embedUrl.searchParams.set('iv_load_policy', '3')"));
  assert.ok(html.includes("embedUrl.searchParams.set('fs', '0')"));
  assert.ok(html.includes("embedUrl.searchParams.set('disablekb', '1')"));
  assert.ok(html.includes("func: 'unloadModule', args: ['captions']"));
  assert.ok(html.includes("func: 'unloadModule', args: ['cc']"));
  assert.ok(html.includes("embedUrl.searchParams.set('mute', muteParam)"));
  assert.ok(html.includes("iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin')"));
  assert.ok(
    html.includes(
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen'
    )
  );
});
