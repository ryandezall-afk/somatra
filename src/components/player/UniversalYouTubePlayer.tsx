import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isIosNativePlatform } from '../../lib/platform';
import { buildOfficialYouTubeEmbedUrl } from '../../services/youtubeCatalog';
import { loadYouTubeIframeApi, type YTPlayerInstance } from './youtubeIframeApi';

export const DEFAULT_IOS_YOUTUBE_EMBED_PROXY_URL =
  'https://ryandezall-afk.github.io/somatra-site/youtube-embed.html';

export const IOS_YOUTUBE_EMBED_REV = '4';

/**
 * Resolves the HTTPS static embed proxy URL for native iOS WKWebView (avoids YouTube
 * Error 153 under `capacitor://localhost`). Uses `VITE_YOUTUBE_EMBED_PROXY_URL` when set
 * and falls back to the hosted GitHub Pages proxy. Returns `null` on Android and Web.
 */
export function resolveIosYouTubeProxyUrl(
  videoId: string,
  options?: {
    isIosNative?: boolean;
    proxyBaseUrl?: string;
    autoplay?: boolean;
    startSec?: number;
    mute?: boolean;
  }
): string | null {
  const isIos = options?.isIosNative ?? isIosNativePlatform();
  if (!isIos) return null;

  const configuredBase = (
    options?.proxyBaseUrl ??
    ((import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_YOUTUBE_EMBED_PROXY_URL ?? '')
  ).trim();
  const rawBase = configuredBase || DEFAULT_IOS_YOUTUBE_EMBED_PROXY_URL;
  if (!/^https?:\/\//i.test(rawBase)) return null;

  const cleanId = videoId.trim();
  if (!cleanId) return null;

  try {
    const url = new URL(rawBase);
    url.searchParams.set('v', cleanId);
    if (options?.autoplay !== undefined) {
      url.searchParams.set('autoplay', options.autoplay ? '1' : '0');
    }
    if (typeof options?.startSec === 'number' && options.startSec > 0) {
      url.searchParams.set('start', String(Math.floor(options.startSec)));
    }
    if (options?.mute !== undefined) {
      url.searchParams.set('mute', options.mute ? '1' : '0');
    }
    url.searchParams.set('embedRev', IOS_YOUTUBE_EMBED_REV);
    return url.toString();
  } catch {
    const sep = rawBase.includes('?') ? '&' : '?';
    return `${rawBase}${sep}v=${encodeURIComponent(cleanId)}&embedRev=${IOS_YOUTUBE_EMBED_REV}`;
  }
}

/**
 * Full-bleed inline style declarations unconditionally locked onto every YouTube <iframe>.
 * Exported so automated regression tests verify the exact same contract.
 */
export const FULL_BLEED_IFRAME_STYLES: ReadonlyArray<readonly [string, string]> = [
  ['position', 'absolute'],
  ['inset', '0'],
  ['top', '0'],
  ['right', '0'],
  ['bottom', '0'],
  ['left', '0'],
  ['width', '100%'],
  ['height', '100%'],
  ['min-width', '100%'],
  ['min-height', '100%'],
  ['max-width', 'none'],
  ['max-height', 'none'],
  ['border', '0'],
  ['margin', '0'],
  ['padding', '0'],
  ['display', 'block'],
  ['pointer-events', 'none'],
  ['transform', 'none'],
];

/**
 * Returns the explicit container class list for the unified player wrapper.
 * - Inline / portrait mode: explicit `aspect-video` 16:9 box with full width.
 * - Fullscreen / landscape mode: full-bleed `h-full min-h-0 flex-1` inside the viewport stage.
 */
export function getUniversalPlayerContainerClassName(
  isFullscreen: boolean,
  extraClassName?: string
): string {
  const base = isFullscreen
    ? 'somatra-yt-player relative h-full min-h-0 w-full flex-1 overflow-hidden bg-black'
    : 'somatra-yt-player relative aspect-video w-full overflow-hidden bg-black';
  return extraClassName ? `${base} ${extraClassName}` : base;
}

/**
 * Unconditionally locks an <iframe> element to fill 100% of its positioned container.
 * Idempotent: skips DOM writes when attributes/styles already match so observers never loop.
 */
export function enforceIframeFullBleed(
  iframe: HTMLIFrameElement | null | undefined
): boolean {
  if (!iframe) return false;

  if (iframe.getAttribute('width') !== '100%') {
    iframe.setAttribute('width', '100%');
  }
  if (iframe.getAttribute('height') !== '100%') {
    iframe.setAttribute('height', '100%');
  }
  if (iframe.getAttribute('referrerpolicy') !== 'strict-origin-when-cross-origin') {
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  }
  if (iframe.getAttribute('playsinline') !== '1') {
    iframe.setAttribute('playsinline', '1');
  }
  if (!iframe.getAttribute('allow')) {
    iframe.setAttribute(
      'allow',
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
    );
  }

  for (const [prop, value] of FULL_BLEED_IFRAME_STYLES) {
    if (typeof iframe.style.setProperty === 'function') {
      const currentVal =
        typeof iframe.style.getPropertyValue === 'function'
          ? iframe.style.getPropertyValue(prop)
          : '';
      const currentPrio =
        typeof iframe.style.getPropertyPriority === 'function'
          ? iframe.style.getPropertyPriority(prop)
          : '';
      if (currentVal !== value || currentPrio !== 'important') {
        iframe.style.setProperty(prop, value, 'important');
      }
    } else {
      (iframe.style as unknown as Record<string, string>)[prop] = value;
    }
  }

  return true;
}

/**
 * Synchronizes YT.Player internal dimensions with the active container box, then
 * immediately re-locks the underlying <iframe> to 100% full-bleed CSS/attributes so
 * stale pixel dimensions can never shrink the video to a corner box.
 */
export function syncYouTubePlayerGeometry(params: {
  containerEl: HTMLElement | null;
  mountHostEl: HTMLElement | null;
  player: YTPlayerInstance | null;
  fallbackIframeEl?: HTMLIFrameElement | null;
  lastAppliedSize?: { width: number; height: number } | null;
  skipPlayerSetSize?: boolean;
}): { width: number; height: number; iframeLocked: boolean } {
  const {
    containerEl,
    mountHostEl,
    player,
    fallbackIframeEl,
    lastAppliedSize,
    skipPlayerSetSize = false,
  } = params;

  let width = 0;
  let height = 0;

  if (containerEl) {
    const rect =
      typeof containerEl.getBoundingClientRect === 'function'
        ? containerEl.getBoundingClientRect()
        : { width: 0, height: 0 };
    width = Math.round(rect.width || containerEl.clientWidth || 0);
    height = Math.round(rect.height || containerEl.clientHeight || 0);
  }

  const sizeChanged =
    !lastAppliedSize || lastAppliedSize.width !== width || lastAppliedSize.height !== height;

  // Inform YouTube's internal canvas only when pixel dimensions are valid and actually changed
  if (
    !skipPlayerSetSize &&
    sizeChanged &&
    width > 0 &&
    height > 0 &&
    player &&
    typeof player.setSize === 'function'
  ) {
    try {
      player.setSize(width, height);
    } catch {
      // Ignore transient YT API errors before iframe handshake completes
    }
  }

  // Resolve the active iframe via YT API or mount host and immediately lock full-bleed geometry
  let iframe: HTMLIFrameElement | null = null;
  if (player && typeof player.getIframe === 'function') {
    try {
      iframe = player.getIframe() ?? null;
    } catch {
      iframe = null;
    }
  }
  if (!iframe && mountHostEl && typeof mountHostEl.querySelector === 'function') {
    iframe = mountHostEl.querySelector('iframe');
  }

  let iframeLocked = enforceIframeFullBleed(iframe);
  if (fallbackIframeEl) {
    iframeLocked = enforceIframeFullBleed(fallbackIframeEl) || iframeLocked;
  }
  return { width, height, iframeLocked };
}

export interface YouTubePlayerControllerCallbacks {
  onReadyChange?: (ready: boolean) => void;
  onApiFailed?: (failed: boolean) => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onStateChange?: (playerState: number) => void;
  onError?: (errorCode: number) => void;
}

export interface YouTubePlayerControllerOptions {
  containerEl: HTMLElement;
  mountHostEl: HTMLElement;
  initialVideoId: string;
  initialIsPlaying: boolean;
  initialVolume?: number;
  initialIsMuted?: boolean;
  origin?: string;
  getFallbackIframe?: () => HTMLIFrameElement | null;
  loadApi?: typeof loadYouTubeIframeApi;
  callbacks?: YouTubePlayerControllerCallbacks;
}

export interface YouTubePlayerController {
  mount: () => Promise<void>;
  setVideoId: (videoId: string) => void;
  setPlaying: (isPlaying: boolean) => void;
  setVolumeState: (volume: number, isMuted: boolean) => void;
  setFullscreen: (isFullscreen: boolean) => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  play: () => void;
  pause: () => void;
  mute: () => void;
  unMute: () => void;
  setVolume: (volume: number) => void;
  syncGeometry: (includeSettleDelay?: boolean) => void;
  getIframe: () => HTMLIFrameElement | null;
  getPlayer: () => YTPlayerInstance | null;
  isReady: () => boolean;
  destroy: () => void;
}

/**
 * Framework-agnostic imperative lifecycle controller for `UniversalYouTubePlayer`.
 * Owns YT.Player mount isolation, race-free `loadVideoById` transitions, and full-bleed
 * geometry locking across `onReady`, `onStateChange`, `ResizeObserver`, `MutationObserver`,
 * orientation changes, and fullscreen toggles.
 */
export function createYouTubePlayerController(
  options: YouTubePlayerControllerOptions
): YouTubePlayerController {
  const {
    containerEl,
    mountHostEl,
    origin,
    getFallbackIframe,
    loadApi = loadYouTubeIframeApi,
    callbacks,
  } = options;

  let disposed = false;
  let player: YTPlayerInstance | null = null;
  let ready = false;
  let isEnforcing = false;
  let loadedVideoId: string | null = null;
  let pendingVideoId = options.initialVideoId;
  let desiredPlaying = options.initialIsPlaying;
  let desiredVolume = options.initialVolume ?? 100;
  let desiredMuted = options.initialIsMuted ?? false;
  let rafId: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let mutationObserver: MutationObserver | null = null;
  let lastAppliedSize: { width: number; height: number } | null = null;

  const syncNow = (skipPlayerSetSize = false) => {
    if (disposed || isEnforcing) return;
    isEnforcing = true;
    try {
      const result = syncYouTubePlayerGeometry({
        containerEl,
        mountHostEl,
        player,
        fallbackIframeEl: getFallbackIframe?.() ?? null,
        lastAppliedSize,
        skipPlayerSetSize,
      });
      if (!skipPlayerSetSize && result.width > 0 && result.height > 0) {
        lastAppliedSize = { width: result.width, height: result.height };
      }
      // Drain any MutationRecords caused by our own enforcement so MutationObserver never loops
      if (mutationObserver && typeof mutationObserver.takeRecords === 'function') {
        mutationObserver.takeRecords();
      }
    } finally {
      isEnforcing = false;
    }
  };

  const syncGeometry = (includeSettleDelay = false) => {
    if (disposed) return;
    syncNow();

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncNow();
      });
    }

    if (includeSettleDelay) {
      if (settleTimer !== null) {
        globalThis.clearTimeout(settleTimer);
      }
      settleTimer = globalThis.setTimeout(() => {
        settleTimer = null;
        syncNow();
      }, 120);
    }
  };

  const handleViewportResize = () => {
    syncGeometry(true);
  };

  const attachObservers = () => {
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncGeometry(false);
      });
      resizeObserver.observe(containerEl);
    }

    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        if (!isEnforcing) {
          // Only re-lock iframe styles/attributes; never invoke player.setSize() from a mutation callback
          syncNow(true);
        }
      });
      mutationObserver.observe(mountHostEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['width', 'height', 'style'],
      });
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', handleViewportResize, { passive: true });
      window.addEventListener('orientationchange', handleViewportResize, { passive: true });
      window.visualViewport?.addEventListener('resize', handleViewportResize);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('fullscreenchange', handleViewportResize);
      document.addEventListener('webkitfullscreenchange', handleViewportResize);
    }
  };

  const detachObservers = () => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    mutationObserver?.disconnect();
    mutationObserver = null;

    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('orientationchange', handleViewportResize);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('fullscreenchange', handleViewportResize);
      document.removeEventListener('webkitfullscreenchange', handleViewportResize);
    }
  };

  const applyVolumeState = () => {
    if (!player || !ready) return;
    try {
      if (desiredMuted || desiredVolume <= 0) {
        player.mute();
      } else {
        player.unMute();
        player.setVolume(Math.max(0, Math.min(100, Math.round(desiredVolume))));
      }
    } catch {
      // ignore
    }
  };

  const applyPlaybackState = () => {
    if (!player || !ready) return;
    try {
      if (desiredPlaying) {
        player.playVideo();
      } else {
        player.pauseVideo();
      }
    } catch {
      // ignore
    }
  };

  const mount = async () => {
    attachObservers();
    try {
      const YT = await loadApi();
      if (disposed) return;

      if (player) {
        try {
          player.destroy();
        } catch {
          // ignore
        }
        player = null;
      }

      // Create a dedicated non-React-managed inner target node for YT.Player replacement
      mountHostEl.innerHTML = '';
      const targetEl = document.createElement('div');
      targetEl.className = 'somatra-yt-target';
      mountHostEl.appendChild(targetEl);

      loadedVideoId = pendingVideoId;

      player = new YT.Player(targetEl, {
        videoId: pendingVideoId,
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: desiredPlaying ? 1 : 0,
          controls: 0,
          cc_load_policy: 0,
          iv_load_policy: 3,
          disablekb: 1,
          fs: 0,
          rel: 0,
          modestbranding: 1,
          enablejsapi: 1,
          playsinline: 1,
          ...(origin ? { origin } : {}),
        },
        events: {
          onReady: (ev) => {
            if (disposed) return;
            ready = true;
            callbacks?.onApiFailed?.(false);
            callbacks?.onReadyChange?.(true);

            try {
              ev.target.unloadModule?.('captions');
              ev.target.unloadModule?.('cc');
              const dur = ev.target.getDuration();
              if (Number.isFinite(dur) && dur > 0) {
                callbacks?.onTimeUpdate?.(0, dur);
              }
              applyVolumeState();

              if (pendingVideoId && pendingVideoId !== loadedVideoId) {
                loadedVideoId = pendingVideoId;
                ev.target.loadVideoById(pendingVideoId, 0);
                if (!desiredPlaying) {
                  ev.target.pauseVideo();
                }
              } else {
                applyPlaybackState();
              }
            } catch {
              // ignore
            }

            syncGeometry(true);
          },
          onStateChange: (ev) => {
            if (disposed) return;
            if (ev.data === 1 || ev.data === 3) {
              try {
                ev.target.unloadModule?.('captions');
                ev.target.unloadModule?.('cc');
              } catch {
                // ignore
              }
            }
            syncGeometry(false);
            callbacks?.onStateChange?.(ev.data);
            if (ev.data === 0) {
              callbacks?.onEnded?.();
            }
          },
          onError: (ev) => {
            if (disposed) return;
            callbacks?.onError?.(ev.data);
          },
        },
      });

      syncGeometry(true);
    } catch {
      if (!disposed) {
        ready = false;
        callbacks?.onApiFailed?.(true);
        callbacks?.onReadyChange?.(false);
        syncGeometry(false);
      }
    }
  };

  const setVideoId = (nextVideoId: string) => {
    pendingVideoId = nextVideoId;
    if (disposed) return;

    if (!player || !ready) {
      syncGeometry(false);
      return;
    }

    if (loadedVideoId !== nextVideoId) {
      loadedVideoId = nextVideoId;
      try {
        player.loadVideoById(nextVideoId, 0);
        if (!desiredPlaying) {
          player.pauseVideo();
        }
      } catch {
        // ignore
      }
      syncGeometry(true);
    }
  };

  const setPlaying = (nextPlaying: boolean) => {
    desiredPlaying = nextPlaying;
    applyPlaybackState();
  };

  const setVolumeState = (nextVolume: number, nextMuted: boolean) => {
    desiredVolume = nextVolume;
    desiredMuted = nextMuted;
    applyVolumeState();
  };

  const setFullscreen = (_isFullscreen: boolean) => {
    syncGeometry(true);
  };

  const getIframe = (): HTMLIFrameElement | null => {
    try {
      return (
        player?.getIframe?.() ??
        (typeof mountHostEl.querySelector === 'function'
          ? mountHostEl.querySelector('iframe')
          : null) ??
        getFallbackIframe?.() ??
        null
      );
    } catch {
      return (
        (typeof mountHostEl.querySelector === 'function'
          ? mountHostEl.querySelector('iframe')
          : null) ??
        getFallbackIframe?.() ??
        null
      );
    }
  };

  const destroy = () => {
    disposed = true;
    ready = false;
    callbacks?.onReadyChange?.(false);
    detachObservers();

    if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (settleTimer !== null) {
      globalThis.clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (player) {
      try {
        player.destroy();
      } catch {
        // ignore
      }
      player = null;
    }
    loadedVideoId = null;
    mountHostEl.innerHTML = '';
  };

  return {
    mount,
    setVideoId,
    setPlaying,
    setVolumeState,
    setFullscreen,
    seekTo: (seconds: number, allowSeekAhead = true) => {
      try {
        player?.seekTo(seconds, allowSeekAhead);
      } catch {
        // ignore
      }
    },
    play: () => {
      desiredPlaying = true;
      try {
        player?.playVideo();
      } catch {
        // ignore
      }
    },
    pause: () => {
      desiredPlaying = false;
      try {
        player?.pauseVideo();
      } catch {
        // ignore
      }
    },
    mute: () => {
      desiredMuted = true;
      try {
        player?.mute();
      } catch {
        // ignore
      }
    },
    unMute: () => {
      desiredMuted = false;
      try {
        player?.unMute();
      } catch {
        // ignore
      }
    },
    setVolume: (nextVol: number) => {
      desiredVolume = nextVol;
      try {
        player?.setVolume(nextVol);
      } catch {
        // ignore
      }
    },
    syncGeometry,
    getIframe,
    getPlayer: () => player,
    isReady: () => ready,
    destroy,
  };
}

export interface UniversalYouTubePlayerHandle {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  forceSyncSize: () => void;
  getIframe: () => HTMLIFrameElement | null;
}

export interface UniversalYouTubePlayerProps {
  videoId: string;
  title: string;
  isPlaying: boolean;
  isFullscreen?: boolean;
  volume?: number;
  isMuted?: boolean;
  isScrubbing?: boolean;
  className?: string;
  onReadyChange?: (ready: boolean) => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onStateChange?: (playerState: number) => void;
  onError?: (errorCode: number) => void;
  /** Optional HUD / tap overlay layers rendered above the video without altering its layout box */
  children?: React.ReactNode;
}

/**
 * Single source-of-truth YouTube IFrame Player for Somatra.
 *
 * Guarantees full-bleed 100% iframe rendering across single workouts, multi-video
 * sessions, portrait/landscape orientation changes, and fullscreen transitions via:
 * 1. Explicit container sizing (`aspect-video` inline, `h-full w-full flex-1` fullscreen).
 * 2. Dedicated non-React-mutated mount host inside an `absolute inset-0` isolation wrapper.
 * 3. Hard CSS lock (`.somatra-yt-mount-wrap` / `.somatra-yt-stage iframe`) + JS `!important`
 *    re-assertion on `onReady`, `onStateChange`, `loadVideoById`, `ResizeObserver`,
 *    `orientationchange`, `fullscreenchange`, `visualViewport` resize, and `MutationObserver`.
 */
export const UniversalYouTubePlayer = forwardRef<
  UniversalYouTubePlayerHandle,
  UniversalYouTubePlayerProps
>(function UniversalYouTubePlayer(
  {
    videoId,
    title,
    isPlaying,
    isFullscreen = false,
    volume = 100,
    isMuted = false,
    isScrubbing = false,
    className,
    onReadyChange,
    onTimeUpdate,
    onEnded,
    onStateChange,
    onError,
    children,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountHostRef = useRef<HTMLDivElement | null>(null);
  const fallbackIframeRef = useRef<HTMLIFrameElement | null>(null);
  const iosProxyIframeRef = useRef<HTMLIFrameElement | null>(null);
  const controllerRef = useRef<YouTubePlayerController | null>(null);

  const initialVideoIdRef = useRef(videoId);
  const initialIsPlayingRef = useRef(isPlaying);
  const initialVolumeRef = useRef(volume);
  const initialIsMutedRef = useRef(isMuted);

  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const [ytReady, setYtReady] = useState(false);
  const [ytApiFailed, setYtApiFailed] = useState(false);

  // On native iOS WKWebView (`capacitor://localhost`), route through the static HTTPS
  // embed proxy (`VITE_YOUTUBE_EMBED_PROXY_URL` or default GitHub Pages proxy) to prevent
  // YouTube Error 153. Memoized by `videoId` so pause/play/mute toggles use postMessage
  // instead of reloading the iframe. Android and Web keep the direct YT IFrame API.
  const iosProxyUrl = useMemo(
    () =>
      resolveIosYouTubeProxyUrl(videoId, {
        autoplay: initialIsPlayingRef.current,
        mute: initialIsMutedRef.current ? true : undefined,
      }),
    [videoId]
  );
  const useIosProxy = iosProxyUrl !== null;

  const postIosProxyCommand = (func: string, args: unknown[] = []) => {
    const targetWindow = iosProxyIframeRef.current?.contentWindow;
    if (!targetWindow) return;
    try {
      targetWindow.postMessage({ type: 'somatra-yt-cmd', func, args }, '*');
    } catch {
      // ignore transient cross-origin postMessage errors
    }
  };

  // Omit `origin` under non-HTTP Capacitor schemes (`capacitor://localhost` on iOS)
  // because YouTube's IFrame postMessage check rejects custom URL schemes.
  const origin =
    typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)
      ? window.location.origin
      : undefined;

  useImperativeHandle(
    ref,
    () => ({
      play: () => {
        if (useIosProxy) {
          postIosProxyCommand('playVideo');
          return;
        }
        controllerRef.current?.play();
      },
      pause: () => {
        if (useIosProxy) {
          postIosProxyCommand('pauseVideo');
          return;
        }
        controllerRef.current?.pause();
      },
      seekTo: (seconds: number, allowSeekAhead = true) => {
        if (useIosProxy) {
          postIosProxyCommand('seekTo', [seconds, allowSeekAhead]);
          return;
        }
        controllerRef.current?.seekTo(seconds, allowSeekAhead);
      },
      setVolume: (nextVol: number) => {
        if (useIosProxy) {
          postIosProxyCommand('setVolume', [Math.max(0, Math.min(100, Math.round(nextVol)))]);
          return;
        }
        controllerRef.current?.setVolume(nextVol);
      },
      mute: () => {
        if (useIosProxy) {
          postIosProxyCommand('mute');
          return;
        }
        controllerRef.current?.mute();
      },
      unMute: () => {
        if (useIosProxy) {
          postIosProxyCommand('unMute');
          return;
        }
        controllerRef.current?.unMute();
      },
      forceSyncSize: () => {
        if (useIosProxy) {
          enforceIframeFullBleed(iosProxyIframeRef.current);
          return;
        }
        controllerRef.current?.syncGeometry(true);
      },
      getIframe: () =>
        (useIosProxy ? iosProxyIframeRef.current : null) ??
        controllerRef.current?.getIframe() ??
        fallbackIframeRef.current ??
        null,
    }),
    [useIosProxy]
  );

  // 1a. Native iOS HTTPS proxy bridge (prevents YouTube Error 153 on capacitor://localhost)
  useEffect(() => {
    if (!useIosProxy || typeof window === 'undefined') return;

    enforceIframeFullBleed(iosProxyIframeRef.current);

    const handleProxyMessage = (ev: MessageEvent) => {
      if (iosProxyIframeRef.current && ev.source !== iosProxyIframeRef.current.contentWindow) {
        return;
      }
      const data = ev.data as
        | {
            type?: string;
            event?: string;
            currentTime?: number;
            duration?: number;
            state?: number;
            code?: number;
          }
        | undefined;
      if (!data || data.type !== 'somatra-yt-event') return;

      if (data.event === 'ready') {
        setYtReady(true);
        onReadyChangeRef.current?.(true);
        if (initialIsMutedRef.current || initialVolumeRef.current <= 0) {
          postIosProxyCommand('mute');
        } else {
          postIosProxyCommand('unMute');
          postIosProxyCommand('setVolume', [
            Math.max(0, Math.min(100, Math.round(initialVolumeRef.current))),
          ]);
        }
        if (initialIsPlayingRef.current) {
          postIosProxyCommand('playVideo');
        } else {
          postIosProxyCommand('pauseVideo');
        }
      } else if (data.event === 'timeUpdate') {
        if (typeof data.currentTime === 'number' && Number.isFinite(data.currentTime)) {
          onTimeUpdateRef.current?.(
            data.currentTime,
            typeof data.duration === 'number' && Number.isFinite(data.duration) ? data.duration : 0
          );
        }
      } else if (data.event === 'stateChange' && typeof data.state === 'number') {
        onStateChangeRef.current?.(data.state);
        if (data.state === 0) {
          onEndedRef.current?.();
        }
      } else if (data.event === 'error' && typeof data.code === 'number') {
        onErrorRef.current?.(data.code);
      }
    };

    const handleViewportChange = () => {
      enforceIframeFullBleed(iosProxyIframeRef.current);
    };

    window.addEventListener('message', handleProxyMessage);
    window.addEventListener('resize', handleViewportChange, { passive: true });
    window.addEventListener('orientationchange', handleViewportChange, { passive: true });
    return () => {
      window.removeEventListener('message', handleProxyMessage);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, [useIosProxy, videoId]);

  // 1b. Mount unified YT.Player controller ONCE into the isolated mount host (Android / Web / iOS fallback)
  useEffect(() => {
    if (useIosProxy) return;
    const containerEl = containerRef.current;
    const mountHostEl = mountHostRef.current;
    if (!containerEl || !mountHostEl) return;

    const controller = createYouTubePlayerController({
      containerEl,
      mountHostEl,
      initialVideoId: initialVideoIdRef.current,
      initialIsPlaying: initialIsPlayingRef.current,
      initialVolume: initialVolumeRef.current,
      initialIsMuted: initialIsMutedRef.current,
      origin,
      getFallbackIframe: () => fallbackIframeRef.current,
      callbacks: {
        onReadyChange: (ready) => {
          setYtReady(ready);
          onReadyChangeRef.current?.(ready);
        },
        onApiFailed: (failed) => {
          setYtApiFailed(failed);
        },
        onTimeUpdate: (cur, dur) => {
          onTimeUpdateRef.current?.(cur, dur);
        },
        onEnded: () => {
          onEndedRef.current?.();
        },
        onStateChange: (state) => {
          onStateChangeRef.current?.(state);
        },
        onError: (code) => {
          onErrorRef.current?.(code);
        },
      },
    });

    controllerRef.current = controller;
    void controller.mount();

    return () => {
      controller.destroy();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [origin, useIosProxy]);

  // 2. Seamless multi-video session switching
  useEffect(() => {
    initialIsPlayingRef.current = isPlaying;
    if (useIosProxy) {
      setYtReady(false);
      enforceIframeFullBleed(iosProxyIframeRef.current);
      return;
    }
    controllerRef.current?.setVideoId(videoId);
  }, [videoId, useIosProxy]);

  // 3. Re-sync geometry on fullscreen / fallback state changes
  useEffect(() => {
    if (useIosProxy) {
      enforceIframeFullBleed(iosProxyIframeRef.current);
      return;
    }
    controllerRef.current?.setFullscreen(isFullscreen);
  }, [isFullscreen, ytReady, ytApiFailed, useIosProxy]);

  // 4. Sync play / pause state
  useEffect(() => {
    initialIsPlayingRef.current = isPlaying;
    if (useIosProxy) {
      postIosProxyCommand(isPlaying ? 'playVideo' : 'pauseVideo');
      return;
    }
    controllerRef.current?.setPlaying(isPlaying);
  }, [isPlaying, useIosProxy]);

  // 5. Sync volume & mute state
  useEffect(() => {
    initialVolumeRef.current = volume;
    initialIsMutedRef.current = isMuted;
    if (useIosProxy) {
      if (isMuted || volume <= 0) {
        postIosProxyCommand('mute');
      } else {
        postIosProxyCommand('unMute');
        postIosProxyCommand('setVolume', [Math.max(0, Math.min(100, Math.round(volume)))]);
      }
      return;
    }
    controllerRef.current?.setVolumeState(volume, isMuted);
  }, [volume, isMuted, useIosProxy]);

  // 6. Poll playback timeline cleanly while active & not scrubbing
  useEffect(() => {
    if (useIosProxy || !ytReady || isScrubbing) return;
    const poll = globalThis.setInterval(() => {
      const player = controllerRef.current?.getPlayer();
      if (!player) return;
      try {
        const cur = player.getCurrentTime();
        const dur = player.getDuration();
        if (Number.isFinite(cur) && cur >= 0) {
          onTimeUpdateRef.current?.(cur, Number.isFinite(dur) && dur > 0 ? dur : 0);
        }
      } catch {
        // ignore
      }
    }, 300);
    return () => globalThis.clearInterval(poll);
  }, [useIosProxy, ytReady, isScrubbing]);

  const fallbackEmbedUrl = buildOfficialYouTubeEmbedUrl(videoId, {
    autoplay: isPlaying,
    origin,
  });

  return (
    <div
      ref={containerRef}
      data-testid="universal-youtube-player"
      data-player-mode={isFullscreen ? 'fullscreen' : 'inline'}
      className={getUniversalPlayerContainerClassName(isFullscreen, className)}
    >
      {/* Absolute-anchored mount isolation wrapper (never squeezed by HUD or aspect-ratio collapse) */}
      <div className="somatra-yt-mount-wrap pointer-events-none absolute inset-0 z-0 h-full w-full">
        {useIosProxy && iosProxyUrl ? (
          <iframe
            ref={iosProxyIframeRef}
            key={videoId}
            src={iosProxyUrl}
            title={title}
            width="100%"
            height="100%"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="pointer-events-none absolute inset-0 block h-full w-full border-0"
          />
        ) : (
          <>
            {/* Dedicated non-React-mutated mount host for YT.Player */}
            <div
              ref={mountHostRef}
              aria-hidden={ytApiFailed || undefined}
              className="somatra-yt-stage pointer-events-none"
            />

            {/* Official fallback embed iframe if youtube.com/iframe_api fails to load */}
            {ytApiFailed && (
              <iframe
                ref={fallbackIframeRef}
                key={videoId}
                src={fallbackEmbedUrl}
                title={title}
                width="100%"
                height="100%"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                className="pointer-events-none absolute inset-0 block h-full w-full border-0"
              />
            )}
          </>
        )}
      </div>

      {/* Pointer-events-safe HUD & tap layers (never alter video layout box) */}
      {children}
    </div>
  );
});
