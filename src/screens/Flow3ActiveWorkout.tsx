import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bluetooth,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  Dumbbell,
  Eye,
  EyeOff,
  Flame,
  Gauge,
  Heart,
  ListVideo,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Star,
  Timer,
  Tv,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  Watch,
  X,
  Youtube,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import { getNativeHealthPlatformCopy } from '../lib/platform';
import { scheduleAppViewportSync } from '../lib/viewportSync';
import {
  formatClockTimer,
  formatDurationLabel,
  getLocalDateKey,
} from '../services/youtubeCatalog';
import {
  computeEstimatedSleepScore,
  formatMinutesToHm,
  SLEEP_QUICK_TAGS,
} from '../services/sleepAnalytics';
import {
  computeTrainingLoad,
  computeWorkoutTimeMetrics,
  EFFORT_LEVEL_LIST,
  EFFORT_LEVEL_META,
} from '../services/workoutMetrics';
import type { SleepTag, WorkoutCategory } from '../types/somatra';
import {
  UniversalYouTubePlayer,
  type UniversalYouTubePlayerHandle,
} from '../components/player/UniversalYouTubePlayer';
import {
  AnimatedNumber,
  AnimatedTelemetryChart,
  GlassBottomSheet,
  GlowingRing,
  SOMATRA_SPRING,
  TactileButton,
} from '../components/motion/MotionPrimitives';

const PLAY_AUTO_HIDE_MS = 2000;
const INTERACTION_AUTO_HIDE_MS = 2500;

const ZONE_META: Record<1 | 2 | 3 | 4 | 5, { short: string; name: string; color: string; bg: string }> = {
  1: { short: 'Zone 1', name: 'Warmup', color: '#94A3B8', bg: 'rgba(148,163,184,0.22)' },
  2: { short: 'Zone 2', name: 'Fat Burn', color: '#00D9F5', bg: 'rgba(0,217,245,0.22)' },
  3: { short: 'Zone 3', name: 'Aerobic', color: '#00F5A0', bg: 'rgba(0,245,160,0.22)' },
  4: { short: 'Zone 4', name: 'Threshold', color: '#F59E0B', bg: 'rgba(245,158,11,0.24)' },
  5: { short: 'Zone 5', name: 'Peak', color: '#F43F5E', bg: 'rgba(244,63,94,0.26)' },
};

interface FullscreenCapableElement extends HTMLDivElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface FullscreenCapableDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

function isBrowserFullscreenAllowed(): boolean {
  try {
    return !Capacitor.isNativePlatform();
  } catch {
    return true;
  }
}

function getNativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined' || !isBrowserFullscreenAllowed()) return null;
  const doc = document as FullscreenCapableDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

async function requestNativeFullscreen(el: HTMLDivElement | null): Promise<boolean> {
  // Never invoke browser Fullscreen API on native iOS/Android Capacitor apps:
  // use pure CSS fullscreen (`fixed inset-0 z-[60] bg-black`) so Apple's native
  // `"capacitor://localhost"` banner / X button never appear and safe-area insets stay intact.
  if (!el || !isBrowserFullscreenAllowed()) return false;
  const target = el as FullscreenCapableElement;
  try {
    if (typeof target.requestFullscreen === 'function') {
      await target.requestFullscreen();
      return true;
    }
    if (typeof target.webkitRequestFullscreen === 'function') {
      await target.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Gracefully fall back to CSS `fixed inset-0 z-[60]` immersive mode
  }
  return false;
}

async function exitNativeFullscreen(): Promise<void> {
  if (typeof document === 'undefined' || !isBrowserFullscreenAllowed()) return;
  const doc = document as FullscreenCapableDocument;
  if (!getNativeFullscreenElement()) return;
  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore if already exited
  }
}

/**
 * SCREEN 09: Official YouTube IFrame Player JS API + Custom Somatra Controls + Permanent Frosted Stats HUD
 * SCREEN 10: Frosted Pause / Rest & Quick-Swap Overlay
 */
export const Screen09ActivePlayer: React.FC = () => {
  const {
    activeWorkout,
    selectedVideo,
    hasTelemetry,
    bleHrState,
    connectBleHrSensor,
    disconnectBleHrSensor,
    isPro,
    openProPaywall,
    videos,
    startWorkout,
    advanceToNextInQueue,
    previousInQueue,
    jumpToQueueIndex,
    toggleWorkoutPlay,
    closePauseOverlay,
    minimizeWorkout,
    setWorkoutFullscreen,
    setWorkoutEffortLevel,
    setWorkoutRpe,
    restartActiveWorkout,
    finishActiveWorkout,
    openCreatorProfile,
    isFollowingCreator,
    toggleFollowCreator,
    navigateTo,
  } = useSomatra();

  const playerRef = useRef<UniversalYouTubePlayerHandle | null>(null);
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);
  const wasNativeFullscreenRef = useRef(false);
  const lastAutoFsSessionRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [ytReady, setYtReady] = useState(false);
  const [playerCurrentTime, setPlayerCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [volume, setVolume] = useState(100);
  const [isMuted, setIsMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [statsVisible, setStatsVisible] = useState(true);
  const [isHoveringControls, setIsHoveringControls] = useState(false);
  const [rpePickerOpen, setRpePickerOpen] = useState(false);

  const [localFallbackFullscreen, setLocalFallbackFullscreen] = useState<boolean>(false);
  const [isTvMode, setIsTvMode] = useState<boolean>(false);
  const [justSwitchedVideo, setJustSwitchedVideo] = useState<boolean>(false);
  const [hasPlaybackBegun, setHasPlaybackBegun] = useState<boolean>(false);

  const session = activeWorkout ?? {
    video: selectedVideo,
    queue: [selectedVideo],
    queueIndex: 0,
    startedAtMs: 0,
    elapsedSec: 0,
    videoElapsedSec: 0,
    isPlaying: true,
    isMinimized: false,
    isFullscreen: localFallbackFullscreen,
    isPauseOverlayOpen: false,
    liveHrBpm: null,
    liveZone: null,
    liveCalories: 0,
    accumulatedCalories: 0,
    hrHistory: [],
    effortLevel: 'Moderate' as const,
    selectedRpe: 6,
    hasUserSelectedEffort: false,
  };

  const isFullscreen = activeWorkout ? activeWorkout.isFullscreen : localFallbackFullscreen;
  const hasPrevInQueue = session.queue.length > 1 && session.queueIndex > 0;
  const hasNextInQueue = session.queue.length > 1 && session.queueIndex < session.queue.length - 1;
  const nextQueueVideo = hasNextInQueue ? session.queue[session.queueIndex + 1] : null;
  const isFollowing = isFollowingCreator(session.video.channelId);

  const setFullscreenState = useCallback(
    (next: boolean) => {
      if (activeWorkout) {
        setWorkoutFullscreen(next);
      } else {
        setLocalFallbackFullscreen(next);
      }
    },
    [activeWorkout, setWorkoutFullscreen]
  );

  const enterImmersiveFullscreen = useCallback(
    (tvHud = false) => {
      setIsTvMode(tvHud);
      setFullscreenState(true);
      void requestNativeFullscreen(playerWrapperRef.current).then((entered) => {
        if (entered) {
          wasNativeFullscreenRef.current = true;
        }
      });
    },
    [setFullscreenState]
  );

  const exitImmersiveFullscreen = useCallback(() => {
    wasNativeFullscreenRef.current = false;
    setIsTvMode(false);
    void exitNativeFullscreen();
    setFullscreenState(false);
    scheduleAppViewportSync();
  }, [setFullscreenState]);

  const handleMinimizeWorkout = useCallback(() => {
    wasNativeFullscreenRef.current = false;
    setIsTvMode(false);
    void exitNativeFullscreen();
    minimizeWorkout();
    scheduleAppViewportSync();
  }, [minimizeWorkout]);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      exitImmersiveFullscreen();
    } else {
      enterImmersiveFullscreen(false);
    }
  }, [isFullscreen, exitImmersiveFullscreen, enterImmersiveFullscreen]);

  const toggleTvMode = useCallback(() => {
    if (isFullscreen && isTvMode) {
      exitImmersiveFullscreen();
    } else {
      enterImmersiveFullscreen(true);
    }
  }, [isFullscreen, isTvMode, exitImmersiveFullscreen, enterImmersiveFullscreen]);

  const handleFinishWorkout = useCallback(() => {
    wasNativeFullscreenRef.current = false;
    setIsTvMode(false);
    void exitNativeFullscreen();
    setFullscreenState(false);
    finishActiveWorkout(session.selectedRpe);
    scheduleAppViewportSync();
  }, [finishActiveWorkout, session.selectedRpe, setFullscreenState]);

  // Keep latest handlers in refs for YT.Player event callbacks
  const hasNextRef = useRef(hasNextInQueue);
  hasNextRef.current = hasNextInQueue;
  const advanceRef = useRef(advanceToNextInQueue);
  advanceRef.current = advanceToNextInQueue;
  const finishRef = useRef(handleFinishWorkout);
  finishRef.current = handleFinishWorkout;

  // Reveal custom bottom controls & schedule snappy auto-hide timers:
  // - 2.0s immediately upon entering PLAYING (start, resume, or video transition)
  // - 2.5s on any tap or interaction
  // - Always visible while PAUSED or editing RPE
  const clearFadeTimer = useCallback(() => {
    if (fadeTimerRef.current) {
      globalThis.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(
    (delayMs: number) => {
      clearFadeTimer();
      if (
        session.isPlaying &&
        !session.isPauseOverlayOpen &&
        !isHoveringControls &&
        !isScrubbing &&
        !rpePickerOpen
      ) {
        fadeTimerRef.current = globalThis.setTimeout(() => {
          setControlsVisible(false);
        }, delayMs);
      }
    },
    [
      session.isPlaying,
      session.isPauseOverlayOpen,
      isHoveringControls,
      isScrubbing,
      rpePickerOpen,
      clearFadeTimer,
    ]
  );

  const hideControls = useCallback(() => {
    clearFadeTimer();
    setControlsVisible(false);
  }, [clearFadeTimer]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide(INTERACTION_AUTO_HIDE_MS);
  }, [scheduleAutoHide]);

  const handleStageTap = useCallback(() => {
    if (rpePickerOpen) {
      setRpePickerOpen(false);
      return;
    }
    if (!session.isPlaying) {
      revealControls();
      return;
    }
    if (controlsVisible) {
      hideControls();
    } else {
      revealControls();
    }
  }, [rpePickerOpen, session.isPlaying, controlsVisible, revealControls, hideControls]);

  const handlePlayerStateChange = useCallback(
    (playerState: number) => {
      // YT.PlayerState.PLAYING === 1
      if (playerState === 1) {
        setHasPlaybackBegun(true);
        scheduleAutoHide(PLAY_AUTO_HIDE_MS);
      } else if (playerState === 2) {
        // YT.PlayerState.PAUSED === 2
        setHasPlaybackBegun(true);
        clearFadeTimer();
        setControlsVisible(true);
      }
    },
    [scheduleAutoHide, clearFadeTimer]
  );

  useEffect(() => {
    if (
      !session.isPlaying ||
      session.isPauseOverlayOpen ||
      isHoveringControls ||
      isScrubbing ||
      rpePickerOpen
    ) {
      setControlsVisible(true);
      clearFadeTimer();
      return;
    }
    scheduleAutoHide(PLAY_AUTO_HIDE_MS);
    return clearFadeTimer;
  }, [
    session.isPlaying,
    session.isPauseOverlayOpen,
    session.video.youtubeVideoId,
    isHoveringControls,
    isScrubbing,
    rpePickerOpen,
    scheduleAutoHide,
    clearFadeTimer,
  ]);

  // Reset timeline counters cleanly whenever the active video changes in a session
  useEffect(() => {
    setPlayerCurrentTime(0);
    setPlayerDuration(session.video.durationSec);
  }, [session.video.youtubeVideoId, session.video.durationSec]);

  // Track when playback has started so the pause veil covers YouTube's pause clutter once paused
  useEffect(() => {
    setHasPlaybackBegun(session.elapsedSec > 0 || session.isPlaying);
  }, [session.startedAtMs]);

  useEffect(() => {
    if (session.elapsedSec > 0 || playerCurrentTime > 0 || session.isPlaying) {
      setHasPlaybackBegun(true);
    }
  }, [session.elapsedSec, playerCurrentTime, session.isPlaying]);

  const zoneInfo = session.liveZone ? ZONE_META[session.liveZone] : null;
  const effortMeta = EFFORT_LEVEL_META[session.effortLevel];

  const totalSessionDurationSec = session.queue.reduce((acc, v) => acc + v.durationSec, 0);
  const timeMetrics = computeWorkoutTimeMetrics(session.elapsedSec, totalSessionDurationSec);
  const effectiveVideoDuration =
    playerDuration > 0 ? playerDuration : Math.max(60, session.video.durationSec);
  const effectiveVideoCurrentTime = Math.min(
    effectiveVideoDuration,
    ytReady ? playerCurrentTime : session.videoElapsedSec
  );

  // Auto-launch fullscreen whenever a new workout session starts
  useEffect(() => {
    const sessionKey = session.startedAtMs;
    if (lastAutoFsSessionRef.current === sessionKey) return;
    lastAutoFsSessionRef.current = sessionKey;
    if (isFullscreen) {
      void requestNativeFullscreen(playerWrapperRef.current).then((entered) => {
        if (entered) {
          wasNativeFullscreenRef.current = true;
        }
      });
    }
  }, [session.startedAtMs, isFullscreen]);

  // Show a subtle transition banner for 5s when switching videos in a multi-video session
  useEffect(() => {
    if (session.queue.length <= 1 || session.queueIndex === 0) return;
    setJustSwitchedVideo(true);
    const id = globalThis.setTimeout(() => setJustSwitchedVideo(false), 5000);
    return () => globalThis.clearTimeout(id);
  }, [session.queue.length, session.queueIndex]);

  // Sync browser native fullscreen exit (e.g., ESC key in native fullscreen) back to inline view
  useEffect(() => {
    const handleFsChange = () => {
      const fsEl = getNativeFullscreenElement();
      if (fsEl) {
        wasNativeFullscreenRef.current = true;
      } else if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        setFullscreenState(false);
        scheduleAppViewportSync();
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, [setFullscreenState]);

  // Allow ESC to exit CSS fallback fullscreen cleanly
  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !getNativeFullscreenElement()) {
        exitImmersiveFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, exitImmersiveFullscreen]);

  // Lock background page scroll & sync viewport vars while in immersive fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    scheduleAppViewportSync();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Ensure native fullscreen is cleanly exited & viewport resyncs if the player screen unmounts
  useEffect(() => {
    return () => {
      if (getNativeFullscreenElement()) {
        void exitNativeFullscreen();
      }
      scheduleAppViewportSync();
    };
  }, []);

  const handleTimeUpdate = useCallback((currentTime: number, duration: number) => {
    if (Number.isFinite(currentTime) && currentTime >= 0) {
      setPlayerCurrentTime(currentTime);
    }
    if (Number.isFinite(duration) && duration > 0) {
      setPlayerDuration(duration);
    }
  }, []);

  const handleVideoEnded = useCallback(() => {
    if (hasNextRef.current) {
      advanceRef.current();
    } else {
      finishRef.current();
    }
  }, []);

  const handleSeekTo = useCallback(
    (seconds: number) => {
      const clamped = Math.max(0, Math.min(effectiveVideoDuration, seconds));
      setPlayerCurrentTime(clamped);
      playerRef.current?.seekTo(clamped, true);
      revealControls();
    },
    [effectiveVideoDuration, revealControls]
  );

  const handleSkipDelta = useCallback(
    (deltaSec: number) => {
      handleSeekTo(effectiveVideoCurrentTime + deltaSec);
    },
    [effectiveVideoCurrentTime, handleSeekTo]
  );

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (next) {
        playerRef.current?.mute();
      } else {
        playerRef.current?.unMute();
        playerRef.current?.setVolume(volume > 0 ? volume : 80);
      }
      return next;
    });
    revealControls();
  }, [volume, revealControls]);

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clean = Math.max(0, Math.min(100, Math.round(nextVol)));
      setVolume(clean);
      setIsMuted(clean === 0);
      if (clean === 0) {
        playerRef.current?.mute();
      } else {
        playerRef.current?.unMute();
        playerRef.current?.setVolume(clean);
      }
      revealControls();
    },
    [revealControls]
  );

  const recoverySwapVideos = videos
    .filter((v) => v.id !== session.video.id)
    .slice(0, 3);

  const hasLiveBleHr = session.liveHrBpm !== null;
  const burnBarFilled = hasLiveBleHr && session.liveZone
    ? session.liveZone
    : effortMeta.segments;
  const burnBarTotal = hasLiveBleHr && session.liveZone ? 5 : 4;
  const burnBarColor = hasLiveBleHr && zoneInfo ? zoneInfo.color : effortMeta.color;

  const scrubProgressPct =
    effectiveVideoDuration > 0
      ? Math.min(100, Math.max(0, (effectiveVideoCurrentTime / effectiveVideoDuration) * 100))
      : 0;

  const showPauseVeil = !session.isPlaying && !session.isPauseOverlayOpen && hasPlaybackBegun;

  const playerSurface = (
    <div
      ref={playerWrapperRef}
      onMouseMove={revealControls}
      style={
        isFullscreen
          ? {
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              padding: 0,
              margin: 0,
            }
          : undefined
      }
      className={
        isFullscreen
          ? 'z-[60] flex items-center justify-center overflow-hidden bg-black'
          : 'relative w-full overflow-hidden rounded-3xl border border-white/10 bg-black shadow-2xl'
      }
    >
      {/* Fullscreen letterbox tap backdrop outside the 16:9 stage */}
      {isFullscreen && !session.isPauseOverlayOpen && (
        <div
          onClick={handleStageTap}
          onDoubleClick={toggleFullscreen}
          aria-label="Toggle playback controls"
          className="absolute inset-0 z-[5] cursor-pointer bg-transparent"
        />
      )}

      {/* Symmetrical 16:9 video stage (dead-center with zero safe-area offset in portrait & landscape) */}
      <div
        className={
          isFullscreen
            ? 'somatra-video-stage-16x9 z-10 bg-black [&_iframe]:!pointer-events-none'
            : 'relative z-10 w-full overflow-hidden bg-black [&_iframe]:!pointer-events-none [&_iframe]:!absolute [&_iframe]:!inset-0 [&_iframe]:!h-full [&_iframe]:!w-full'
        }
      >
        <UniversalYouTubePlayer
          ref={playerRef}
          videoId={session.video.youtubeVideoId}
          title={session.video.title}
          isPlaying={session.isPlaying && !session.isPauseOverlayOpen}
          isFullscreen={isFullscreen}
          volume={volume}
          isMuted={isMuted}
          isScrubbing={isScrubbing}
          onReadyChange={setYtReady}
          onTimeUpdate={handleTimeUpdate}
          onStateChange={handlePlayerStateChange}
          onEnded={handleVideoEnded}
        />

        {/* Transparent Tap Layer directly above YouTube iframe inside 16:9 stage */}
        {!session.isPauseOverlayOpen && !showPauseVeil && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              handleStageTap();
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            aria-label="Toggle playback controls"
            className="absolute inset-0 z-10 cursor-pointer bg-transparent"
          />
        )}

        {/* Dark blurred Somatra pause veil covering YouTube's forced pause title & More Videos shelf */}
        {showPauseVeil && (
          <div
            role="button"
            tabIndex={0}
            aria-label="Paused — tap to resume workout"
            onClick={(e) => {
              e.stopPropagation();
              toggleWorkoutPlay();
              scheduleAutoHide(PLAY_AUTO_HIDE_MS);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleWorkoutPlay();
                scheduleAutoHide(PLAY_AUTO_HIDE_MS);
              }
            }}
            className="absolute inset-0 z-20 flex cursor-pointer items-center justify-center bg-black/65 backdrop-blur-sm transition-opacity"
          >
            <div className="inline-flex items-center gap-3 rounded-full border border-white/15 bg-[#0A0C10]/85 px-5 py-2.5 shadow-2xl backdrop-blur-md transition hover:border-white/25 hover:bg-[#0A0C10]/95 active:scale-95">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EF233C] text-white shadow-lg shadow-[#EF233C]/40">
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              </span>
              <div className="text-left">
                <span className="block text-xs font-extrabold uppercase tracking-wider text-white">
                  Paused
                </span>
                <span className="block text-[11px] font-medium text-slate-300">
                  Tap to resume
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

            {/* UNIFIED TOP HUD FLEX ROW (Auto-hiding Close + Timer/RPE box left; HR/Calories box + Auto-hiding Eye right) */}
            {!session.isPauseOverlayOpen && (
              <div
                className={`pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-nowrap items-center justify-between gap-2 ${
                  isFullscreen
                    ? 'pt-[calc(env(safe-area-inset-top,0px)+8px)] pl-[max(12px,var(--safe-left))] pr-[max(12px,var(--safe-right))]'
                    : 'px-3 pt-3'
                }`}
              >
                {/* Left Cluster: Auto-hiding Minimize/Close button + Compact 2-line Timer/RPE box */}
                <div className="flex min-w-0 flex-nowrap items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isFullscreen) {
                        exitImmersiveFullscreen();
                      } else {
                        handleMinimizeWorkout();
                      }
                    }}
                    aria-label={isFullscreen ? 'Exit fullscreen player' : 'Minimize workout player'}
                    aria-hidden={!controlsVisible}
                    tabIndex={controlsVisible ? 0 : -1}
                    title={isFullscreen ? 'Exit fullscreen' : 'Minimize player'}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-[#0A0C10]/70 text-white backdrop-blur-md transition-all duration-300 hover:border-white/25 hover:bg-[#0A0C10]/85 active:scale-95 ${
                      controlsVisible
                        ? 'pointer-events-auto opacity-100'
                        : 'pointer-events-none opacity-0'
                    }`}
                  >
                    <X className="h-4 w-4" />
                  </button>

                  {statsVisible && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRpePickerOpen((open) => !open);
                      }}
                      aria-label={`Adjust Effort and RPE (currently ${session.effortLevel}, RPE ${session.selectedRpe})`}
                      className="pointer-events-auto flex min-w-0 flex-col gap-0.5 rounded-xl border border-white/12 bg-[#0A0C10]/70 px-2.5 py-1.5 text-left backdrop-blur-md transition hover:border-white/25 hover:bg-[#0A0C10]/85 active:scale-[0.98] sm:px-3"
                    >
                      <div className="flex shrink-0 items-center gap-1 font-mono-telemetry sm:gap-1.5">
                        <Timer
                          className={`${isTvMode ? 'h-4 w-4 sm:h-5 sm:w-5' : 'h-3.5 w-3.5'} shrink-0 text-[#EF233C]`}
                        />
                        <span
                          className={`whitespace-nowrap font-black leading-none text-white ${
                            isTvMode ? 'text-sm sm:text-xl' : 'text-xs sm:text-sm'
                          }`}
                        >
                          {formatClockTimer(timeMetrics.elapsedSec)}
                        </span>
                        <span
                          className={`whitespace-nowrap font-semibold leading-none text-white/60 ${
                            isTvMode ? 'text-xs sm:text-sm' : 'text-[10px] sm:text-xs'
                          }`}
                        >
                          / {formatClockTimer(timeMetrics.totalSec)}
                        </span>
                      </div>

                      <div className="flex min-w-0 items-center gap-1 text-[10px] leading-tight sm:gap-1.5 sm:text-[11px]">
                        <div className="flex shrink-0 items-center gap-0.5" aria-label="Effort Intensity">
                          {Array.from({ length: burnBarTotal }).map((_, idx) => (
                            <span
                              key={idx}
                              className="h-2 w-1 rounded-full transition-colors"
                              style={{
                                backgroundColor:
                                  idx < burnBarFilled ? burnBarColor : 'rgba(255,255,255,0.2)',
                              }}
                            />
                          ))}
                        </div>
                        <span className="truncate font-bold text-white/95">
                          {session.effortLevel}
                        </span>
                        <span className="text-white/40">·</span>
                        <span className="shrink-0 whitespace-nowrap font-mono-telemetry font-bold text-white/80">
                          RPE {session.selectedRpe}
                        </span>
                        <span className="ml-0.5 hidden rounded bg-white/10 px-1 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-white/70 sm:inline">
                          Edit
                        </span>
                      </div>
                    </button>
                  )}
                </div>

                {/* Right Cluster: Compact 2-line HR/Status box + Auto-hiding Hide/Show Stats eye button */}
                <div className="flex shrink-0 flex-nowrap items-center gap-2">
                  {statsVisible && (
                    <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-0.5 rounded-xl border border-white/10 bg-[#0A0C10]/65 px-2.5 py-1.5 text-right backdrop-blur-md sm:px-3">
                      <div className="flex items-center gap-1.5">
                        <span className="relative flex h-2 w-2 shrink-0">
                          {hasLiveBleHr && (
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF233C] opacity-75" />
                          )}
                          <span
                            className={`relative inline-flex h-2 w-2 rounded-full ${
                              hasLiveBleHr ? 'bg-[#EF233C]' : 'bg-slate-500'
                            }`}
                          />
                        </span>
                        <span
                          className={`whitespace-nowrap font-mono-telemetry font-black leading-none text-white ${
                            isTvMode ? 'text-sm sm:text-xl' : 'text-xs sm:text-sm'
                          }`}
                        >
                          {hasLiveBleHr && session.liveHrBpm !== null ? (
                            <AnimatedNumber value={session.liveHrBpm} suffix=" BPM" />
                          ) : (
                            <span className="text-white/75">-- BPM</span>
                          )}
                        </span>
                      </div>

                      {hasLiveBleHr ? (
                        <div className="flex items-center gap-1 whitespace-nowrap font-mono-telemetry text-[10px] font-bold leading-tight text-amber-300 sm:gap-1.5 sm:text-[11px]">
                          {bleHrState.source === 'apple_watch' && (
                            <span className="text-[9px] font-semibold text-[#00F5A0]">
                              Apple Watch
                            </span>
                          )}
                          <Flame className="h-3 w-3 shrink-0 text-amber-400" />
                          <AnimatedNumber value={session.liveCalories} suffix=" kcal" />
                          {zoneInfo && (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[9px] font-extrabold leading-none"
                              style={{
                                backgroundColor: zoneInfo.bg,
                                color: zoneInfo.color,
                              }}
                            >
                              {zoneInfo.short}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="whitespace-nowrap text-[10px] font-medium leading-tight text-slate-400">
                          <span className="sm:hidden">No HR</span>
                          <span className="hidden sm:inline">No live HR sensor</span>
                        </span>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStatsVisible((prev) => {
                        const next = !prev;
                        if (!next) {
                          setRpePickerOpen(false);
                        }
                        return next;
                      });
                      revealControls();
                    }}
                    aria-label={statsVisible ? 'Hide workout stats' : 'Show workout stats'}
                    aria-pressed={statsVisible}
                    aria-hidden={!controlsVisible}
                    tabIndex={controlsVisible ? 0 : -1}
                    title={statsVisible ? 'Hide stats' : 'Show stats'}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border backdrop-blur-md transition-all duration-300 active:scale-95 ${
                      statsVisible
                        ? 'border-white/12 bg-[#0A0C10]/70 text-white/90 hover:border-white/25 hover:bg-[#0A0C10]/85'
                        : 'border-white/15 bg-[#0A0C10]/55 text-white/55 hover:border-white/25 hover:text-white'
                    } ${
                      controlsVisible
                        ? 'pointer-events-auto opacity-100'
                        : 'pointer-events-none opacity-0'
                    }`}
                  >
                    {statsVisible ? (
                      <Eye className="h-4 w-4" />
                    ) : (
                      <EyeOff className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Subtle Transition Pill for Multi-Video Queue Switches */}
            <AnimatePresence>
              {justSwitchedVideo && session.queue.length > 1 && !session.isPauseOverlayOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 ${
                    isFullscreen
                      ? 'top-[calc(env(safe-area-inset-top,0px)+58px)]'
                      : 'top-16'
                  }`}
                >
                  <div className="flex max-w-xs items-center gap-1.5 rounded-full border border-[#EF233C]/35 bg-[#0A0C10]/80 px-3 py-1 text-[10px] font-bold text-[#EF233C] backdrop-blur-md">
                    <ListVideo className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {session.queueIndex + 1}/{session.queue.length}: {session.video.title}
                    </span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* AUTO-HIDING BOTTOM PLAYBACK CONTROLS DOCK (Pinned to bottom edge; fades after 2s of playback) */}
            {!session.isPauseOverlayOpen && (
              <div
                onMouseEnter={() => setIsHoveringControls(true)}
                onMouseLeave={() => setIsHoveringControls(false)}
                onClick={(e) => {
                  e.stopPropagation();
                  revealControls();
                }}
                className={`absolute inset-x-0 bottom-0 z-30 transition-all duration-300 ${
                  isFullscreen
                    ? 'pb-[calc(env(safe-area-inset-bottom,0px)+10px)] px-[max(12px,var(--safe-left),var(--safe-right))] [@media(orientation:landscape)]:pb-[max(8px,env(safe-area-inset-bottom,0px))] [@media(orientation:landscape)]:px-[max(16px,var(--safe-left),var(--safe-right))]'
                    : 'px-2.5 pb-2.5'
                } ${
                  controlsVisible
                    ? 'pointer-events-auto translate-y-0 opacity-100'
                    : 'pointer-events-none translate-y-2 opacity-0'
                }`}
              >
                <div
                  className={
                    isFullscreen
                      ? 'mx-auto max-w-3xl space-y-2.5 rounded-2xl border border-white/10 bg-[#11141B]/90 px-4 py-3 shadow-2xl backdrop-blur-xl sm:px-5 sm:py-4 [@media(orientation:landscape)]:max-w-2xl [@media(orientation:landscape)]:space-y-1.5 [@media(orientation:landscape)]:px-4 [@media(orientation:landscape)]:py-2'
                      : 'mx-auto w-full space-y-2 rounded-2xl border border-white/10 bg-[#11141B]/90 px-4 py-3 shadow-2xl backdrop-blur-xl'
                  }
                >
                  {/* Workout Title / Up-Next & Progress Strip */}
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex shrink-0 items-center rounded-full bg-[#EF233C]/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#EF233C] ring-1 ring-[#EF233C]/35">
                        {nextQueueVideo ? 'Next Move' : 'Active'}
                      </span>
                      <p className="truncate font-bold text-white">
                        {nextQueueVideo
                          ? `${nextQueueVideo.title} (${formatDurationLabel(nextQueueVideo.durationSec)})`
                          : session.video.title}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono-telemetry text-[11px] font-bold text-white/60">
                      {session.queue.length > 1
                        ? `${session.queueIndex + 1}/${session.queue.length} · ${Math.round(scrubProgressPct)}%`
                        : `${Math.round(scrubProgressPct)}%`}
                    </span>
                  </div>

                  {/* Scrubbable Progress Timeline */}
                  <div className="flex items-center gap-3">
                    <span className="w-11 shrink-0 font-mono-telemetry text-[11px] font-bold text-white">
                      {formatClockTimer(effectiveVideoCurrentTime)}
                    </span>
                    <div className="relative flex min-h-[28px] flex-1 items-center [@media(orientation:landscape)]:min-h-[22px]">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-[#EF233C] shadow-[0_0_10px_rgba(239,35,60,0.55)]"
                          style={{ width: `${scrubProgressPct}%` }}
                        />
                      </div>
                      <input
                        type="range"
                        aria-label="Seek video timeline"
                        min={0}
                        max={Math.max(1, Math.floor(effectiveVideoDuration))}
                        value={Math.floor(effectiveVideoCurrentTime)}
                        onMouseDown={() => {
                          setIsScrubbing(true);
                          revealControls();
                        }}
                        onTouchStart={() => {
                          setIsScrubbing(true);
                          revealControls();
                        }}
                        onChange={(e) => {
                          setPlayerCurrentTime(Number(e.target.value));
                          revealControls();
                        }}
                        onMouseUp={(e) => {
                          setIsScrubbing(false);
                          handleSeekTo(Number((e.target as HTMLInputElement).value));
                        }}
                        onTouchEnd={(e) => {
                          setIsScrubbing(false);
                          handleSeekTo(Number((e.target as HTMLInputElement).value));
                        }}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      />
                    </div>
                    <span className="w-11 shrink-0 text-right font-mono-telemetry text-[11px] font-semibold text-white/55">
                      {formatClockTimer(effectiveVideoDuration)}
                    </span>
                  </div>

                  {/* Transport Controls Row */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {/* Left: Mute / Volume */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/8 text-white ring-1 ring-white/10 transition hover:bg-white/15 [@media(orientation:landscape)]:h-9 [@media(orientation:landscape)]:w-9"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="h-4 w-4 text-[#EF233C]" />
                        ) : (
                          <Volume2 className="h-4 w-4 text-white" />
                        )}
                      </button>
                      <input
                        type="range"
                        aria-label="Volume"
                        min={0}
                        max={100}
                        value={isMuted ? 0 : volume}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        className="hidden h-1 w-20 cursor-pointer accent-[#EF233C] sm:block"
                      />
                    </div>

                    {/* Center: Prev, -10s, Play/Pause, +10s, Next */}
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        disabled={!hasPrevInQueue}
                        onClick={() => {
                          previousInQueue();
                          revealControls();
                        }}
                        aria-label="Previous video in session"
                        title="Previous video"
                        className="hidden h-11 w-11 items-center justify-center rounded-xl bg-white/8 text-white ring-1 ring-white/10 transition hover:bg-white/15 disabled:opacity-30 sm:flex [@media(orientation:landscape)]:h-9 [@media(orientation:landscape)]:w-9"
                      >
                        <SkipBack className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSkipDelta(-10)}
                        aria-label="Rewind 10 seconds"
                        title="-10s"
                        className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1 rounded-xl bg-white/8 px-2.5 text-[11px] font-extrabold text-white ring-1 ring-white/10 transition hover:bg-white/15 [@media(orientation:landscape)]:h-9"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="hidden xs:inline sm:inline">10s</span>
                      </button>

                      <TactileButton
                        type="button"
                        onClick={() => {
                          const willResume = !session.isPlaying;
                          toggleWorkoutPlay();
                          if (willResume) {
                            scheduleAutoHide(PLAY_AUTO_HIDE_MS);
                          } else {
                            clearFadeTimer();
                            setControlsVisible(true);
                          }
                        }}
                        aria-label={session.isPlaying ? 'Pause workout' : 'Play workout'}
                        className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EF233C] text-white shadow-lg shadow-[#EF233C]/35 transition hover:bg-[#EF233C]/90 [@media(orientation:landscape)]:h-10 [@media(orientation:landscape)]:w-10"
                      >
                        {session.isPlaying ? (
                          <Pause className="h-5 w-5 fill-current" />
                        ) : (
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        )}
                      </TactileButton>

                      <button
                        type="button"
                        onClick={() => handleSkipDelta(10)}
                        aria-label="Forward 10 seconds"
                        title="+10s"
                        className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1 rounded-xl bg-white/8 px-2.5 text-[11px] font-extrabold text-white ring-1 ring-white/10 transition hover:bg-white/15 [@media(orientation:landscape)]:h-9"
                      >
                        <span className="hidden xs:inline sm:inline">10s</span>
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={!hasNextInQueue}
                        onClick={() => {
                          advanceToNextInQueue();
                          revealControls();
                        }}
                        aria-label="Next video in session"
                        title="Next video"
                        className="hidden h-11 w-11 items-center justify-center rounded-xl bg-white/8 text-white ring-1 ring-white/10 transition hover:bg-white/15 disabled:opacity-30 sm:flex [@media(orientation:landscape)]:h-9 [@media(orientation:landscape)]:w-9"
                      >
                        <SkipForward className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Right: Fullscreen Toggle & End Workout */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          toggleFullscreen();
                          revealControls();
                        }}
                        title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                        aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/8 text-white ring-1 ring-white/10 transition hover:bg-white/15 [@media(orientation:landscape)]:h-9 [@media(orientation:landscape)]:w-9"
                      >
                        {isFullscreen ? (
                          <Minimize2 className="h-4 w-4" />
                        ) : (
                          <Maximize2 className="h-4 w-4" />
                        )}
                      </button>

                      <TactileButton
                        type="button"
                        onClick={handleFinishWorkout}
                        title="End Workout & Save Session"
                        className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#EF233C]/18 px-3 text-xs font-extrabold text-white ring-1 ring-[#EF233C]/45 transition hover:bg-[#EF233C]/30 [@media(orientation:landscape)]:h-9"
                      >
                        <Square className="h-3.5 w-3.5 fill-[#EF233C] text-[#EF233C]" />
                        <span className="hidden sm:inline">End</span>
                      </TactileButton>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* COMPACT IN-PLAYER 1-10 RPE SELECTOR OVERLAY (works in both Fullscreen & Inline) */}
            <AnimatePresence>
              {rpePickerOpen && !session.isPauseOverlayOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.97 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  onClick={(e) => e.stopPropagation()}
                  style={
                    isFullscreen
                      ? {
                          top: 'calc(env(safe-area-inset-top, 0px) + 56px)',
                          left: 'max(12px, var(--safe-left))',
                          right: 'max(12px, var(--safe-right))',
                        }
                      : undefined
                  }
                  className={`absolute z-40 mx-auto max-w-sm rounded-2xl border border-white/15 bg-[#0D111A]/95 p-3.5 shadow-2xl backdrop-blur-xl sm:mx-0 ${
                    isFullscreen ? '' : 'inset-x-3 top-16 sm:left-3 sm:right-auto'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Gauge className="h-4 w-4 shrink-0" style={{ color: effortMeta.color }} />
                      <span className="text-xs font-extrabold text-white">
                        Effort · {session.effortLevel} (RPE {session.selectedRpe})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRpePickerOpen(false)}
                      aria-label="Close RPE selector"
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/8 text-slate-300 hover:bg-white/15 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Quick Presets: Easy 3, Moderate 5, Hard 8, Max 10 */}
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    {EFFORT_LEVEL_LIST.map((item) => {
                      const active = session.selectedRpe === item.rpe;
                      return (
                        <button
                          key={item.level}
                          type="button"
                          onClick={() => {
                            setWorkoutRpe(item.rpe);
                            setRpePickerOpen(false);
                          }}
                          className={`flex min-h-[36px] flex-col items-center justify-center rounded-xl px-1.5 py-1 text-[10px] font-extrabold transition ${
                            active ? '' : 'bg-white/6 text-slate-300 hover:bg-white/12'
                          }`}
                          style={
                            active
                              ? {
                                  backgroundColor: item.bg,
                                  color: item.color,
                                  boxShadow: `inset 0 0 0 1px ${item.ring}`,
                                }
                              : undefined
                          }
                        >
                          <span>{item.level}</span>
                          <span className="font-mono-telemetry text-[9px] opacity-80">{item.rpe}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Fine 1-10 RPE Grid */}
                  <div className="mt-2 grid grid-cols-5 gap-1">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                      const active = session.selectedRpe === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setWorkoutRpe(val);
                            setRpePickerOpen(false);
                          }}
                          className={`min-h-[34px] rounded-lg font-mono-telemetry text-xs font-extrabold transition ${
                            active
                              ? 'grad-activity text-[#07090E]'
                              : 'bg-white/[0.06] text-slate-300 hover:bg-white/14 hover:text-white'
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                    <span className="truncate">{RPE_DESCRIPTIONS[session.selectedRpe]}</span>
                    <span className="shrink-0 font-mono-telemetry font-bold text-[#00F5A0]">
                      Load {computeTrainingLoad(timeMetrics.elapsedSec, session.selectedRpe)} AU
                    </span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* SCREEN 10: Pause / Rest & Quick-Swap Frosted Glass Overlay */}
            <AnimatePresence>
              {session.isPauseOverlayOpen && (
                <motion.div
                  initial={{ opacity: 0, backdropFilter: 'blur(0px)' }}
                  animate={{ opacity: 1, backdropFilter: 'blur(24px)' }}
                  exit={{ opacity: 0 }}
                  transition={SOMATRA_SPRING}
                  style={
                    isFullscreen
                      ? {
                          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 1.25rem)',
                          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.75rem)',
                          paddingLeft: 'calc(var(--safe-left) + 1.25rem)',
                          paddingRight: 'calc(var(--safe-right) + 1.25rem)',
                        }
                      : undefined
                  }
                  className={`absolute inset-0 z-30 flex flex-col justify-between overflow-y-auto bg-[#07090E]/88 ${
                    isFullscreen ? '' : 'p-5 sm:p-8'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-bold uppercase tracking-widest text-amber-400">
                        Workout Paused · Active Rest Recovery
                      </span>
                      <h2 className="mt-1 text-xl font-extrabold text-white sm:text-2xl">
                        {session.video.title}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-white/10 px-3 py-1.5 font-mono-telemetry text-xs font-bold text-slate-200">
                        {hasLiveBleHr && session.liveHrBpm !== null
                          ? `${bleHrState.source === 'apple_watch' ? 'Apple Watch' : 'BLE HR'} · ${session.liveHrBpm} BPM`
                          : 'No live HR sensor'}
                      </span>
                      {isFullscreen && (
                        <TactileButton
                          type="button"
                          onClick={exitImmersiveFullscreen}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/18"
                        >
                          <Minimize2 className="h-3.5 w-3.5" />
                          Minimize
                        </TactileButton>
                      )}
                    </div>
                  </div>

                  <div className="my-4 grid gap-3 sm:grid-cols-3">
                    <TactileButton
                      type="button"
                      onClick={closePauseOverlay}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl grad-activity py-4 text-sm font-extrabold text-[#07090E]"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      Resume Workout
                    </TactileButton>

                    <TactileButton
                      type="button"
                      onClick={() => {
                        restartActiveWorkout();
                        handleSeekTo(0);
                        playerRef.current?.play();
                      }}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-white/10 py-4 text-sm font-bold text-white ring-1 ring-white/15 hover:bg-white/16"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Restart Session
                    </TactileButton>

                    <TactileButton
                      type="button"
                      onClick={handleFinishWorkout}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-rose-500/20 py-4 text-sm font-bold text-rose-200 ring-1 ring-rose-500/35 hover:bg-rose-500/30"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      End &amp; Save Workout
                    </TactileButton>
                  </div>

                  {/* Quick-Swap Strip */}
                  <div>
                    <p className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                      <RefreshCw className="h-3.5 w-3.5 text-[#00D9F5]" />
                      Quick-Swap Video (Keep Telemetry Active)
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {recoverySwapVideos.map((v) => (
                        <TactileButton
                          key={v.id}
                          type="button"
                          onClick={() => startWorkout(v)}
                          className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-2.5 text-left hover:border-[#00F5A0]/50"
                        >
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            className="h-12 w-16 shrink-0 rounded-xl object-cover"
                          />
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase text-[#00F5A0]">
                              {v.category}
                            </span>
                            <p className="truncate text-xs font-bold text-white">{v.title}</p>
                          </div>
                        </TactileButton>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* Top Inline Action Bar (hidden when fullscreen) */}
      {!isFullscreen && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 w-full sm:flex-1">
            <span className="block text-[11px] font-bold uppercase tracking-widest text-[#00F5A0]">
              Active Workout {session.queue.length > 1 ? `· Video ${session.queueIndex + 1}/${session.queue.length}` : ''}
            </span>
            <h1 className="truncate text-lg font-extrabold text-white sm:text-xl">
              {session.video.title}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <TactileButton
              type="button"
              onClick={() => {
                if (!isPro) {
                  openProPaywall('Live BLE Heart Rate & Zones');
                  return;
                }
                if (bleHrState.status === 'connected') {
                  void disconnectBleHrSensor();
                } else {
                  void connectBleHrSensor();
                }
              }}
              className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-2xl px-3.5 py-2 text-xs font-extrabold transition ${
                bleHrState.status === 'connected'
                  ? 'bg-[#EF233C]/18 text-white ring-1 ring-[#EF233C]/45 hover:bg-[#EF233C]/28'
                  : 'bg-white/8 text-slate-200 ring-1 ring-white/12 hover:bg-white/14'
              }`}
            >
              {bleHrState.status === 'connected' ? (
                <>
                  {bleHrState.source === 'apple_watch' ? (
                    <Watch className="h-3.5 w-3.5 text-[#00F5A0]" />
                  ) : (
                    <Heart className="h-3.5 w-3.5 animate-pulse text-[#EF233C]" fill="#EF233C" />
                  )}
                  <span className="font-mono-telemetry tabular-nums">
                    {bleHrState.source === 'apple_watch'
                      ? bleHrState.liveBpm !== null
                        ? `Apple Watch · ${bleHrState.liveBpm} BPM`
                        : 'Apple Watch'
                      : bleHrState.liveBpm !== null
                        ? `${bleHrState.liveBpm} BPM`
                        : 'HR Live'}
                  </span>
                </>
              ) : (
                <>
                  <Bluetooth className="h-3.5 w-3.5 text-[#EF233C]" />
                  <span>
                    {bleHrState.status === 'scanning' || bleHrState.status === 'connecting'
                      ? 'Pairing HR…'
                      : 'Connect HR Sensor'}
                  </span>
                </>
              )}
            </TactileButton>
            <TactileButton
              type="button"
              onClick={toggleTvMode}
              className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-2xl bg-[#00D9F5]/15 px-3.5 py-2 text-xs font-extrabold text-[#00D9F5] ring-1 ring-[#00D9F5]/35 hover:bg-[#00D9F5]/25"
            >
              <Tv className="h-4 w-4 shrink-0" />
              <span>TV / Fullscreen</span>
            </TactileButton>
            <TactileButton
              type="button"
              onClick={handleMinimizeWorkout}
              aria-label="Minimize to Mini-Player"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl bg-white/8 px-3 py-2 text-xs font-bold text-slate-200 ring-1 ring-white/12 hover:bg-white/14"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </TactileButton>
          </div>
        </div>
      )}

      {/* Responsive Player Layout: Stacked on Mobile Portrait, Side-by-Side on Tablet Landscape & Desktop */}
      <div className={isFullscreen ? 'block' : 'workout-player-grid'}>
        {/* Left Column: Official YouTube Player + Live HR Curve & Creator Footer */}
        <div className="min-w-0 space-y-4">
          {/* Fullscreen renders directly into document.body via Portal so no AppShell safe-area padding can shift it */}
          {isFullscreen && typeof document !== 'undefined'
            ? createPortal(playerSurface, document.body)
            : playerSurface}

          {/* Live BLE HR Curve (or No Live HR Sensor State) + Creator Follow Footer */}
          {!isFullscreen && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl somatra-card p-4">
                {session.hrHistory.length > 1 ? (
                  <>
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-300">
                        Live Heart Rate ({bleHrState.deviceName ?? 'BLE Sensor'})
                      </span>
                      <span className="font-mono-telemetry text-rose-400">
                        Peak {Math.max(...session.hrHistory)} BPM
                      </span>
                    </div>
                    <AnimatedTelemetryChart points={session.hrHistory} domain="vitals" height={72} />
                  </>
                ) : (
                  <div className="flex flex-col justify-between gap-3 py-1">
                    <div>
                      <p className="text-xs font-bold text-white">Live Heart Rate: -- BPM</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        No live HR sensor connected. Pair a BLE strap for live BPM, or watch HR &amp;
                        calories will sync via {getNativeHealthPlatformCopy().shortName} after finishing.
                      </p>
                    </div>
                    <TactileButton
                      type="button"
                      onClick={() => navigateTo('20_settings_pro')}
                      className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-xl bg-[#EF233C]/15 px-3.5 py-2 text-xs font-bold text-[#EF233C] ring-1 ring-[#EF233C]/30"
                    >
                      <Bluetooth className="h-3.5 w-3.5" />
                      Connect HR Sensor
                    </TactileButton>
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between rounded-2xl somatra-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openCreatorProfile(session.video.channelId, session.video.channelTitle)}
                    className="flex min-h-[44px] min-w-0 items-center gap-2 text-xs font-bold text-white hover:text-[#00D9F5]"
                  >
                    <Youtube className="h-4 w-4 shrink-0 text-rose-500" />
                    <span className="truncate">{session.video.channelTitle}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      toggleFollowCreator({
                        channelId: session.video.channelId,
                        channelTitle: session.video.channelTitle,
                        thumbnailUrl: session.video.thumbnailUrl,
                      })
                    }
                    className={`inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold ${
                      isFollowing
                        ? 'bg-[#00F5A0]/15 text-[#00F5A0]'
                        : 'bg-white/10 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    {isFollowing ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                  Streamed via the official YouTube Embedded Player. Creator views remain 100% preserved.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Right Column (Tablet Landscape / Desktop Side-by-Side, Stacked on Mobile Portrait): Live Timer, Controls, Effort & Session Queue */}
        {!isFullscreen && (
          <div className="min-w-0 space-y-4">
            {/* Live Timer & Telemetry Control Deck */}
            <div className="space-y-4 rounded-3xl somatra-card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F5A0]">
                    Live Session Timer
                  </span>
                  <div className="mt-1 flex items-baseline gap-1.5 font-mono-telemetry">
                    <span className="text-3xl font-black tracking-tight text-white">
                      {formatClockTimer(timeMetrics.elapsedSec)}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">
                      / {formatClockTimer(timeMetrics.totalSec)}
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <div className="flex items-center justify-end gap-1.5 font-mono-telemetry text-lg font-black text-red-400">
                    <Heart
                      className={`h-4 w-4 ${
                        hasLiveBleHr ? 'fill-red-500 text-red-500' : 'text-slate-500'
                      }`}
                    />
                    {hasLiveBleHr && session.liveHrBpm !== null ? `${session.liveHrBpm}` : '--'}
                    <span className="text-xs font-bold text-slate-400">BPM</span>
                  </div>
                  <p className="mt-0.5 font-mono-telemetry text-xs font-bold text-slate-400">
                    {hasLiveBleHr ? (
                      <span className="text-amber-300">{session.liveCalories} kcal</span>
                    ) : (
                      'No live HR sensor'
                    )}
                  </p>
                </div>
              </div>

              {/* Primary 44x44px+ Playback Controls */}
              <div className="grid grid-cols-5 gap-2">
                <TactileButton
                  type="button"
                  disabled={!hasPrevInQueue}
                  onClick={previousInQueue}
                  aria-label="Previous video"
                  className="flex min-h-[48px] items-center justify-center rounded-2xl bg-white/[0.06] text-white hover:bg-white/12 disabled:opacity-30"
                >
                  <SkipBack className="h-4 w-4" />
                </TactileButton>
                <TactileButton
                  type="button"
                  onClick={() => handleSkipDelta(-10)}
                  aria-label="Rewind 10 seconds"
                  className="flex min-h-[48px] items-center justify-center gap-0.5 rounded-2xl bg-white/[0.06] text-xs font-extrabold text-white hover:bg-white/12"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  10
                </TactileButton>
                <TactileButton
                  type="button"
                  onClick={toggleWorkoutPlay}
                  aria-label={session.isPlaying ? 'Pause workout' : 'Play workout'}
                  className="flex min-h-[48px] items-center justify-center rounded-2xl grad-activity text-[#07090E] shadow-lg shadow-[#00F5A0]/25"
                >
                  {session.isPlaying ? (
                    <Pause className="h-5 w-5 fill-current" />
                  ) : (
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  )}
                </TactileButton>
                <TactileButton
                  type="button"
                  onClick={() => handleSkipDelta(10)}
                  aria-label="Forward 10 seconds"
                  className="flex min-h-[48px] items-center justify-center gap-0.5 rounded-2xl bg-white/[0.06] text-xs font-extrabold text-white hover:bg-white/12"
                >
                  10
                  <RotateCw className="h-3.5 w-3.5" />
                </TactileButton>
                <TactileButton
                  type="button"
                  disabled={!hasNextInQueue}
                  onClick={advanceToNextInQueue}
                  aria-label="Next video"
                  className="flex min-h-[48px] items-center justify-center rounded-2xl bg-white/[0.06] text-white hover:bg-white/12 disabled:opacity-30"
                >
                  <SkipForward className="h-4 w-4" />
                </TactileButton>
              </div>

              {/* TV / Fullscreen & End Workout Row */}
              <div className="grid grid-cols-2 gap-2">
                <TactileButton
                  type="button"
                  onClick={toggleTvMode}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl bg-[#00D9F5]/15 px-3 py-2.5 text-xs font-extrabold text-[#00D9F5] ring-1 ring-[#00D9F5]/35 hover:bg-[#00D9F5]/25"
                >
                  <Tv className="h-4 w-4 shrink-0" />
                  TV / Fullscreen
                </TactileButton>
                <TactileButton
                  type="button"
                  onClick={handleFinishWorkout}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl bg-rose-500/20 px-3 py-2.5 text-xs font-extrabold text-rose-200 ring-1 ring-rose-500/35 hover:bg-rose-500/30"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  End &amp; Save
                </TactileButton>
              </div>

              {/* Inline Effort / RPE Selector (when training without a watch) */}
              {!hasTelemetry && (
                <div className="space-y-2 border-t border-white/8 pt-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Gauge className="h-4 w-4" style={{ color: effortMeta.color }} />
                      <span className="text-xs font-bold text-white">Effort / RPE</span>
                    </div>
                    <span className="font-mono-telemetry text-xs font-bold text-[#00F5A0]">
                      RPE {session.selectedRpe}/10
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {EFFORT_LEVEL_LIST.map((item) => {
                      const active = session.effortLevel === item.level;
                      return (
                        <button
                          key={item.level}
                          type="button"
                          onClick={() => setWorkoutEffortLevel(item.level)}
                          className={`min-h-[44px] rounded-xl px-2.5 py-2 text-xs font-extrabold transition ${
                            active ? '' : 'bg-white/6 text-slate-300 hover:bg-white/12'
                          }`}
                          style={
                            active
                              ? {
                                  backgroundColor: item.bg,
                                  color: item.color,
                                  boxShadow: `inset 0 0 0 1px ${item.ring}`,
                                }
                              : undefined
                          }
                        >
                          {item.level}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Multi-Video Session Queue Panel */}
            {session.queue.length > 1 && (
              <div className="rounded-3xl border border-[#00F5A0]/25 bg-[#111622] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ListVideo className="h-4 w-4 text-[#00F5A0]" />
                    <span className="text-xs font-extrabold text-white">
                      {session.sessionName ?? 'Session Queue'} · {session.queueIndex + 1}/{session.queue.length}
                    </span>
                  </div>
                  {nextQueueVideo && (
                    <TactileButton
                      type="button"
                      onClick={advanceToNextInQueue}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl grad-activity px-3 py-1.5 text-xs font-extrabold text-[#07090E]"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      Next Video
                    </TactileButton>
                  )}
                </div>

                <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar lg:flex-col lg:overflow-x-visible lg:pb-0">
                  {session.queue.map((item, idx) => {
                    const isCurrent = idx === session.queueIndex;
                    const isDone = idx < session.queueIndex;
                    return (
                      <button
                        key={`${item.youtubeVideoId}-${idx}`}
                        type="button"
                        onClick={() => jumpToQueueIndex(idx)}
                        className={`flex min-h-[52px] w-[220px] shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition lg:w-full ${
                          isCurrent
                            ? 'border-[#00F5A0] bg-[#00F5A0]/12'
                            : isDone
                              ? 'border-white/8 bg-white/[0.02] opacity-65 hover:opacity-100'
                              : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                        }`}
                      >
                        <span className="shrink-0 font-mono-telemetry text-xs font-extrabold text-[#00F5A0]">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{item.title}</p>
                          <p className="truncate text-[10px] text-slate-400">
                            {formatDurationLabel(item.durationSec)} · {item.channelTitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * Floating Mini-Player Overlay (when minimizing an active workout)
 * Keeps a visible mini official YouTube embed preview (never hidden background-only audio)
 * and restores to Screen 09 on tap.
 */
export const FloatingWorkoutMiniPlayer: React.FC = () => {
  const {
    activeWorkout,
    currentScreen,
    restoreMinimizedWorkout,
    finishActiveWorkout,
    closeActiveWorkout,
  } = useSomatra();

  if (!activeWorkout || !activeWorkout.isMinimized || currentScreen === '09_player') {
    return null;
  }

  return (
    <motion.div
      initial={{ y: 90, opacity: 0, scale: 0.95 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 90, opacity: 0 }}
      transition={SOMATRA_SPRING}
      className="fixed left-3 right-3 z-40 mx-auto max-w-xl rounded-2xl somatra-glass-strong p-2.5 shadow-2xl ring-1 ring-[#00F5A0]/30 mini-player-safe-bottom"
    >
      <div className="flex items-center justify-between gap-2.5">
        <div
          onClick={restoreMinimizedWorkout}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
        >
          <div className="relative h-12 w-18 shrink-0 overflow-hidden rounded-xl bg-black sm:w-20">
            <img
              src={activeWorkout.video.thumbnailUrl}
              alt={activeWorkout.video.title}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <Maximize2 className="h-3.5 w-3.5 text-white" />
            </div>
          </div>

          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-white">
              {activeWorkout.video.title}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-telemetry text-[11px]">
              <span className="text-[#00F5A0]">
                {formatClockTimer(activeWorkout.elapsedSec)}
              </span>
              <span className="text-rose-400">
                {activeWorkout.liveHrBpm !== null ? `${activeWorkout.liveHrBpm} BPM` : '-- BPM'}
              </span>
              <span className="hidden text-amber-300 sm:inline">{activeWorkout.liveCalories} kcal</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <TactileButton
            type="button"
            onClick={restoreMinimizedWorkout}
            className="min-h-[44px] rounded-xl bg-[#00F5A0]/20 px-3 py-2 text-xs font-bold text-[#00F5A0]"
          >
            Expand
          </TactileButton>
          <TactileButton
            type="button"
            onClick={() => finishActiveWorkout()}
            className="hidden min-h-[44px] rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white sm:inline-flex sm:items-center"
          >
            Finish
          </TactileButton>
          <button
            type="button"
            onClick={closeActiveWorkout}
            aria-label="Dismiss active workout"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </motion.div>
  );
};

/**
 * SCREEN 11: Post-Workout Celebration & Summary (Ring burst, HR zones, RPE 1-10)
 */
const RPE_DESCRIPTIONS: Record<number, string> = {
  1: 'Very Light · Restorative breathwork',
  2: 'Light · Easy mobility & gentle flow',
  3: 'Light-Moderate · Comfortable nasal breathing',
  4: 'Moderate · Warm aerobic rhythm',
  5: 'Steady · Controlled conversation pace',
  6: 'Challenging · Focused muscular tempo',
  7: 'Vigorous · Deep aerobic / hypertrophy work',
  8: 'Hard · High-threshold intervals',
  9: 'Very Hard · Near-peak anaerobic effort',
  10: 'Max Effort · All-out PR output',
};

export const Screen11PostWorkoutSummary: React.FC = () => {
  const {
    lastCompletedSummary,
    updateLastCompletedRpe,
    resyncWorkoutFromHealthConnect,
    navigateTo,
    setQuickLogSheetOpen,
  } = useSomatra();

  const summary = lastCompletedSummary;
  const [rpe, setRpe] = useState<number>(summary?.rpe ?? 7);
  const [checkingHc, setCheckingHc] = useState(false);
  const [hcFeedback, setHcFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (summary) {
      setRpe(summary.rpe);
    }
  }, [summary?.id, summary?.rpe]);

  if (!summary) {
    return null;
  }

  const healthCopy = getNativeHealthPlatformCopy();
  const isPendingWatchSync = summary.avgHr === null || summary.caloriesBurned === null;

  const handleRecheckHealthConnect = async () => {
    setCheckingHc(true);
    setHcFeedback(null);
    try {
      const res = await resyncWorkoutFromHealthConnect(summary.id, {
        requestPermissionsIfNeeded: true,
      });
      if (res.foundData) {
        setHcFeedback(`Synced real watch Heart Rate & Active Calories from ${healthCopy.shortName}!`);
      } else if (res.error) {
        setHcFeedback(res.error);
      } else {
        setHcFeedback(
          `Still pending — no watch samples in ${healthCopy.shortName} for this workout window yet. Try again after your watch syncs.`
        );
      }
    } finally {
      setCheckingHc(false);
    }
  };

  const zones = summary.hrZones
    ? [
        { label: 'Z1 Warmup', pct: summary.hrZones.z1, color: '#94A3B8' },
        { label: 'Z2 Fat Burn', pct: summary.hrZones.z2, color: '#00D9F5' },
        { label: 'Z3 Aerobic', pct: summary.hrZones.z3, color: '#00F5A0' },
        { label: 'Z4 Threshold', pct: summary.hrZones.z4, color: '#F59E0B' },
        { label: 'Z5 Peak', pct: summary.hrZones.z5, color: '#F43F5E' },
      ]
    : [];

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-2">
      {/* Animated Celebration Ring Burst Header */}
      <div className="relative overflow-hidden rounded-3xl border border-[#00F5A0]/30 bg-[#111622] p-6 text-center">
        <motion.div
          initial={{ scale: 0.5, opacity: 0.8 }}
          animate={{ scale: 2.2, opacity: 0 }}
          transition={{ duration: 1.4, ease: 'easeOut' }}
          className="pointer-events-none absolute left-1/2 top-1/2 h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#00F5A0]"
        />

        <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full bg-[#00F5A0]/15 px-3.5 py-1 text-xs font-extrabold text-[#00F5A0]">
          <Sparkles className="h-3.5 w-3.5" />
          Session Complete · Synced to Ecosystem
        </div>

        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          {summary.workoutTitle}
        </h1>

        <div className="my-6 flex justify-center">
          <GlowingRing
            value={100}
            size={156}
            strokeWidth={12}
            domain="activity"
            centerContent={
              summary.caloriesBurned !== null ? (
                <div>
                  <AnimatedNumber
                    value={summary.caloriesBurned}
                    className="text-3xl font-extrabold text-white"
                  />
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#00F5A0]">
                    Active kcal
                  </p>
                </div>
              ) : (
                <div className="px-2">
                  <p className="font-mono-telemetry text-2xl font-extrabold text-slate-300">—</p>
                  <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    Pending watch sync
                  </p>
                </div>
              )
            }
          />
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-2xl bg-white/[0.04] p-3">
            <p className="font-mono-telemetry text-lg font-extrabold text-white">
              {formatClockTimer(summary.durationSec)}
            </p>
            <p className="text-[11px] text-slate-400">Total Time</p>
          </div>
          <div className="rounded-2xl bg-white/[0.04] p-3">
            <p className="font-mono-telemetry text-lg font-extrabold text-rose-400">
              {summary.avgHr !== null ? (
                <AnimatedNumber value={summary.avgHr} suffix=" BPM" />
              ) : (
                <span className="text-xs font-bold text-amber-300">Pending</span>
              )}
            </p>
            <p className="text-[11px] text-slate-400">Avg Heart Rate</p>
          </div>
          <div className="rounded-2xl bg-white/[0.04] p-3">
            <p className="font-mono-telemetry text-lg font-extrabold text-amber-400">
              {summary.maxHr !== null ? (
                <AnimatedNumber value={summary.maxHr} suffix=" BPM" />
              ) : (
                <span className="text-xs font-bold text-amber-300">Pending</span>
              )}
            </p>
            <p className="text-[11px] text-slate-400">Peak Heart Rate</p>
          </div>
        </div>

        {isPendingWatchSync && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-left">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-amber-200">Pending watch sync</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
                {hcFeedback ??
                  `No watch HR or Active Calories synced to ${healthCopy.shortName} for this workout window yet.`}
              </p>
            </div>
            <TactileButton
              type="button"
              disabled={checkingHc}
              onClick={() => void handleRecheckHealthConnect()}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-[#0A0C10] transition hover:bg-slate-200 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingHc ? 'animate-spin' : ''}`} />
              {checkingHc ? 'Checking…' : `Check ${healthCopy.shortName}`}
            </TactileButton>
          </div>
        )}
      </div>

      {/* HR Zone Breakdown & RPE 1-10 Effort Rating */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-2xl somatra-card p-5">
          <h3 className="text-sm font-bold text-white">Heart Rate Zone Breakdown</h3>
          {zones.length > 0 ? (
            <div className="space-y-2.5">
              {zones.map((z) => (
                <div key={z.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-300">{z.label}</span>
                    <span className="font-mono-telemetry font-bold text-white">{z.pct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/8">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${z.pct}%` }}
                      transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full rounded-full"
                      style={{ backgroundColor: z.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-start justify-between gap-3 rounded-2xl bg-white/[0.03] p-4">
              <p className="text-xs text-slate-400">
                Pending watch sync — once your watch syncs heart rate to {healthCopy.shortName} (or when
                using a live BLE strap), real HR zones will appear here automatically.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <TactileButton
                  type="button"
                  disabled={checkingHc}
                  onClick={() => void handleRecheckHealthConnect()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingHc ? 'animate-spin' : ''}`} />
                  {checkingHc ? 'Checking…' : `Check ${healthCopy.shortName}`}
                </TactileButton>
                <TactileButton
                  type="button"
                  onClick={() => navigateTo('20_settings_pro')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#EF233C]/15 px-3 py-2 text-xs font-bold text-[#EF233C]"
                >
                  <Watch className="h-3.5 w-3.5" />
                  Manage Sensors
                </TactileButton>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between rounded-2xl somatra-card p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Perceived Effort (RPE 1–10)</h3>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-white/8 px-2.5 py-0.5 font-mono-telemetry text-[11px] font-bold text-slate-200">
                  Load {computeTrainingLoad(summary.durationSec, rpe)} AU
                </span>
                <span className="rounded-full bg-[#00F5A0]/15 px-3 py-0.5 font-mono-telemetry text-sm font-extrabold text-[#00F5A0]">
                  RPE {rpe}
                </span>
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-400">{RPE_DESCRIPTIONS[rpe]}</p>

            {/* Quick Presets: Easy 3, Moderate 5, Hard 8, Max 10 */}
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {EFFORT_LEVEL_LIST.map((item) => {
                const active = rpe === item.rpe;
                return (
                  <button
                    key={item.level}
                    type="button"
                    onClick={() => {
                      setRpe(item.rpe);
                      updateLastCompletedRpe(item.rpe);
                    }}
                    className={`min-h-[38px] rounded-xl px-2 py-1.5 text-[11px] font-extrabold transition ${
                      active ? '' : 'bg-white/[0.05] text-slate-300 hover:bg-white/12'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: item.bg,
                            color: item.color,
                            boxShadow: `inset 0 0 0 1px ${item.ring}`,
                          }
                        : undefined
                    }
                  >
                    {item.level} {item.rpe}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setRpe(val);
                    updateLastCompletedRpe(val);
                  }}
                  className={`min-h-[44px] rounded-xl font-mono-telemetry text-xs font-extrabold transition ${
                    rpe === val
                      ? 'grad-activity text-[#07090E]'
                      : 'bg-white/[0.05] text-slate-300 hover:bg-white/12'
                  }`}
                >
                  {val}
                </button>
              ))}
            </div>
            <input
              type="range"
              aria-label="Perceived effort RPE 1 to 10"
              min={1}
              max={10}
              value={rpe}
              onChange={(e) => {
                const next = Number(e.target.value);
                setRpe(next);
                updateLastCompletedRpe(next);
              }}
              className="somatra-range mt-2 w-full"
            />
            <div className="flex justify-between font-mono-telemetry text-[10px] text-slate-500">
              <span>1 Easy</span>
              <span>5 Steady</span>
              <span>10 Max</span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <TactileButton
              type="button"
              onClick={() => navigateTo('13_calendar')}
              className="min-h-[44px] flex-1 rounded-xl grad-activity py-3 text-xs font-extrabold text-[#07090E]"
            >
              View in Activity Calendar
            </TactileButton>
            <TactileButton
              type="button"
              onClick={() => setQuickLogSheetOpen(true)}
              className="min-h-[44px] rounded-xl bg-white/8 px-3.5 py-3 text-xs font-bold text-slate-200"
            >
              Adjust / Quick Log
            </TactileButton>
          </div>
        </div>
      </div>
    </div>
  );
};

function calcQuickSleepDurationMin(bedtime: string, wakeTime: string): number {
  const [bH, bM] = bedtime.split(':').map(Number);
  const [wH, wM] = wakeTime.split(':').map(Number);
  const bedMin = (Number.isFinite(bH) ? bH : 23) * 60 + (Number.isFinite(bM) ? bM : 0);
  const wakeMin = (Number.isFinite(wH) ? wH : 7) * 60 + (Number.isFinite(wM) ? wM : 0);
  const diff = wakeMin >= bedMin ? wakeMin - bedMin : 1440 - bedMin + wakeMin;
  return Math.max(30, Math.min(960, diff));
}

/**
 * SCREEN 12: Manual / Quick Log Draggable Bottom Sheet
 * Supports logging Workouts, Sleep (with unified 0–100 Sleep Score), and Hydration.
 */
export const Screen12QuickLogSheet: React.FC = () => {
  const {
    isQuickLogSheetOpen,
    setQuickLogSheetOpen,
    addManualWorkoutLog,
    manualSleepLog,
    saveManualSleepLog,
    dailyWellness,
    addHydrationMl,
  } = useSomatra();

  const [activeTab, setActiveTab] = useState<'workout' | 'sleep' | 'hydration'>('workout');

  // Workout tab state
  const [title, setTitle] = useState('Outdoor Zone 2 Tempo Run');
  const [category, setCategory] = useState<WorkoutCategory>('Cardio');
  const [durationMin, setDurationMin] = useState(35);
  const [calories, setCalories] = useState(320);
  const [avgHrInput, setAvgHrInput] = useState<string>('');
  const [rpe, setRpe] = useState(6);
  const [notes, setNotes] = useState('');

  // Sleep tab state
  const [bedtime, setBedtime] = useState(manualSleepLog?.bedtime ?? '23:00');
  const [wakeTime, setWakeTime] = useState(manualSleepLog?.wakeTime ?? '07:00');
  const [sleepRating, setSleepRating] = useState<1 | 2 | 3 | 4 | 5>(
    manualSleepLog?.subjectiveRating ?? 4
  );
  const [sleepTags, setSleepTags] = useState<SleepTag[]>(
    manualSleepLog?.tags ? [...manualSleepLog.tags] : []
  );

  // Hydration tab state
  const [customHydrationInput, setCustomHydrationInput] = useState('350');

  useEffect(() => {
    if (!isQuickLogSheetOpen) return;
    if (manualSleepLog) {
      setBedtime(manualSleepLog.bedtime);
      setWakeTime(manualSleepLog.wakeTime);
      setSleepRating(manualSleepLog.subjectiveRating);
      setSleepTags(manualSleepLog.tags ? [...manualSleepLog.tags] : []);
    }
  }, [isQuickLogSheetOpen, manualSleepLog]);

  const sleepDurationMin = useMemo(
    () => calcQuickSleepDurationMin(bedtime, wakeTime),
    [bedtime, wakeTime]
  );
  const estimatedSleepScore = useMemo(
    () => computeEstimatedSleepScore(sleepDurationMin, sleepRating),
    [sleepDurationMin, sleepRating]
  );

  const hydrationMl = dailyWellness?.hydrationMl ?? 0;
  const hydrationGoalMl = dailyWellness?.hydrationGoalMl ?? 2500;
  const hydrationPct = Math.min(
    100,
    Math.round((hydrationMl / Math.max(1, hydrationGoalMl)) * 100)
  );

  const handleSubmitWorkout = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedHr = avgHrInput.trim() ? Number(avgHrInput) : null;
    addManualWorkoutLog({
      workoutTitle: title,
      category,
      durationMin,
      caloriesBurned: calories,
      avgHr: parsedHr,
      rpe,
      notes,
    });
  };

  const handleSubmitSleep = (e: React.FormEvent) => {
    e.preventDefault();
    saveManualSleepLog({
      sessionDate: getLocalDateKey(),
      bedtime,
      wakeTime,
      subjectiveRating: sleepRating,
      tags: sleepTags,
    });
    setQuickLogSheetOpen(false);
  };

  const handleAddCustomHydration = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customHydrationInput);
    if (Number.isFinite(parsed) && parsed > 0) {
      addHydrationMl(Math.round(parsed));
    }
  };

  const toggleSleepTag = (tag: SleepTag) => {
    setSleepTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  return (
    <GlassBottomSheet
      open={isQuickLogSheetOpen}
      onClose={() => setQuickLogSheetOpen(false)}
      title="Quick Log"
      subtitle="Log workouts, sleep, or hydration in seconds"
    >
      {/* 3-Tab Segmented Switcher */}
      <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-[#0A0C10] p-1">
        {(
          [
            { id: 'workout', label: 'Workout', icon: Dumbbell },
            { id: 'sleep', label: 'Sleep', icon: Moon },
            { id: 'hydration', label: 'Hydration', icon: Droplets },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition ${
                isActive
                  ? 'bg-white text-[#0A0C10] shadow-sm'
                  : 'text-slate-400 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'workout' && (
        <form onSubmit={handleSubmitWorkout} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Session Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2.5 text-sm text-white focus:border-[#00F5A0] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Modality</label>
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap">
              {(
                ['Strength', 'HIIT', 'Cardio', 'Yoga', 'Mobility', 'Meditation'] as WorkoutCategory[]
              ).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[44px] shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${
                    category === cat
                      ? 'grad-activity text-[#07090E]'
                      : 'bg-white/8 text-slate-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                Duration (min)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2 font-mono-telemetry text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                Calories (kcal)
              </label>
              <input
                type="number"
                min={10}
                max={2500}
                value={calories}
                onChange={(e) => setCalories(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2 font-mono-telemetry text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                Avg HR (optional)
              </label>
              <input
                type="number"
                min={50}
                max={210}
                placeholder="—"
                value={avgHrInput}
                onChange={(e) => setAvgHrInput(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2 font-mono-telemetry text-sm text-white placeholder:text-slate-600"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-slate-300">Effort (RPE)</span>
              <span className="font-mono-telemetry font-bold text-[#00F5A0]">{rpe} / 10</span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={rpe}
              onChange={(e) => setRpe(Number(e.target.value))}
              className="somatra-range mt-1.5 w-full"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Session Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="PR on 24kg kettlebell swings..."
              className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <TactileButton
              type="button"
              onClick={() => setQuickLogSheetOpen(false)}
              className="rounded-xl bg-white/8 px-4 py-2.5 text-xs font-bold text-slate-300"
            >
              Cancel
            </TactileButton>
            <TactileButton
              type="submit"
              className="rounded-xl grad-activity px-5 py-2.5 text-xs font-extrabold text-[#07090E]"
            >
              Save Workout Log
            </TactileButton>
          </div>
        </form>
      )}

      {activeTab === 'sleep' && (
        <form onSubmit={handleSubmitSleep} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                Bedtime
              </label>
              <input
                type="time"
                value={bedtime}
                onChange={(e) => setBedtime(e.target.value)}
                required
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                Wake Time
              </label>
              <input
                type="time"
                value={wakeTime}
                onChange={(e) => setWakeTime(e.target.value)}
                required
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Duration + Unified 0–100 Sleep Score Preview */}
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0A0C10] px-3.5 py-2.5 text-xs">
            <div>
              <span className="text-slate-400">Duration: </span>
              <strong className="font-mono-telemetry text-white">
                {formatMinutesToHm(sleepDurationMin)}
              </strong>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Sleep Score:</span>
              <span className="rounded-md bg-violet-500/20 px-2 py-0.5 font-mono-telemetry font-extrabold text-white ring-1 ring-violet-400/35">
                {estimatedSleepScore}
                <span className="text-[10px] font-semibold text-violet-200">/100</span>
              </span>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-300">
              Morning Freshness
            </label>
            <div className="grid grid-cols-5 gap-2">
              {([1, 2, 3, 4, 5] as const).map((val) => {
                const active = sleepRating === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSleepRating(val)}
                    className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-extrabold transition ${
                      active
                        ? 'grad-sleep border-violet-400/60 text-white shadow-md shadow-violet-500/25'
                        : 'border-white/10 bg-white/[0.04] text-slate-400 hover:text-white'
                    }`}
                  >
                    <Star
                      className="h-3.5 w-3.5"
                      fill={sleepRating >= val ? 'currentColor' : 'none'}
                    />
                    {val}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-300">
              Quick Tags <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {SLEEP_QUICK_TAGS.map((tag) => {
                const selected = sleepTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleSleepTag(tag)}
                    className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                      selected
                        ? 'border-violet-400/60 bg-violet-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <TactileButton
              type="button"
              onClick={() => setQuickLogSheetOpen(false)}
              className="rounded-xl bg-white/8 px-4 py-2.5 text-xs font-bold text-slate-300"
            >
              Cancel
            </TactileButton>
            <TactileButton
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl grad-sleep px-5 py-2.5 text-xs font-extrabold text-white"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              Save Sleep Log
            </TactileButton>
          </div>
        </form>
      )}

      {activeTab === 'hydration' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-[#0A0C10] p-4">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  Today&apos;s Hydration
                </p>
                <p className="mt-1 font-mono-telemetry text-2xl font-extrabold text-white">
                  <AnimatedNumber value={hydrationMl} suffix=" ml" />
                </p>
              </div>
              <span className="font-mono-telemetry text-xs font-bold text-slate-400">
                {hydrationPct}% of {hydrationGoalMl} ml
              </span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/[0.08]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${hydrationPct}%` }}
                transition={SOMATRA_SPRING}
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300"
              />
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-300">Quick Add</p>
            <div className="grid grid-cols-4 gap-2">
              {[250, 500, 750].map((amount) => (
                <TactileButton
                  key={amount}
                  type="button"
                  onClick={() => addHydrationMl(amount)}
                  className="flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-sky-400/30 bg-sky-500/12 px-2 py-2.5 font-mono-telemetry text-xs font-extrabold text-sky-200 transition hover:bg-sky-500/20"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {amount}
                </TactileButton>
              ))}
              <TactileButton
                type="button"
                onClick={() => addHydrationMl(-250)}
                className="flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-2.5 font-mono-telemetry text-xs font-bold text-slate-300 transition hover:bg-white/10"
              >
                <Minus className="h-3.5 w-3.5" />
                250
              </TactileButton>
            </div>
          </div>

          <form onSubmit={handleAddCustomHydration} className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                Custom Amount (ml)
              </label>
              <input
                type="number"
                min={25}
                max={2000}
                step={25}
                value={customHydrationInput}
                onChange={(e) => setCustomHydrationInput(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2.5 font-mono-telemetry text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
            <TactileButton
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl bg-sky-400 px-4 py-2.5 text-xs font-extrabold text-[#07090E] hover:bg-sky-300"
            >
              Add Water
            </TactileButton>
          </form>

          <div className="flex justify-end pt-1">
            <TactileButton
              type="button"
              onClick={() => setQuickLogSheetOpen(false)}
              className="rounded-xl bg-white px-5 py-2.5 text-xs font-extrabold text-[#0A0C10]"
            >
              Done
            </TactileButton>
          </div>
        </div>
      )}
    </GlassBottomSheet>
  );
};
