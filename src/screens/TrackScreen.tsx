import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bluetooth,
  CheckCircle2,
  Flame,
  Gauge,
  Heart,
  MapPin,
  Navigation,
  Pause,
  Play,
  RefreshCw,
  Square,
  Watch,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import { computeHrZoneDistribution } from '../services/workoutMetrics';
import {
  bleHrManager,
  computeWallClockElapsedSec,
  computeZonePercentagesFromSeconds,
  createEmptyZoneSeconds,
  createLiveGpsTracker,
  estimateLiveCaloriesPerSecond,
  formatDistanceKm,
  formatPaceMinPerKm,
  getHeartRateZone,
  isOutdoorGpsActivity,
  type LiveGpsSnapshot,
  type LiveGpsTracker,
  type ZoneSecondsMap,
} from '../services/liveMetricsService';
import { getNativeHealthPlatformCopy, isNativeCapacitorApp } from '../lib/platform';
import {
  endWatchWorkout,
  pauseWatchWorkout,
  resumeWatchWorkout,
  startWatchWorkout,
} from '../lib/watchBridge';
import {
  FREESTYLE_ACTIVITIES,
  type FreestyleActivityOption,
} from '../services/freestyleActivities';
import type { WorkoutLogEntry } from '../types/somatra';
import { SOMATRA_SPRING, TactileButton } from '../components/motion/MotionPrimitives';

const HR_ZONES: Array<{
  zone: 1 | 2 | 3 | 4 | 5;
  label: string;
  short: string;
  color: string;
}> = [
  { zone: 1, label: 'Zone 1 · Warmup', short: 'Z1', color: '#94A3B8' },
  { zone: 2, label: 'Zone 2 · Base', short: 'Z2', color: '#38BDF8' },
  { zone: 3, label: 'Zone 3 · Tempo', short: 'Z3', color: '#FFFFFF' },
  { zone: 4, label: 'Zone 4 · Threshold', short: 'Z4', color: '#F59E0B' },
  { zone: 5, label: 'Zone 5 · Peak', short: 'Z5', color: '#EF233C' },
];

const INITIAL_GPS_SNAPSHOT: LiveGpsSnapshot = {
  distanceMeters: 0,
  distanceKm: 0,
  distanceMi: 0,
  currentPaceSecPerKm: null,
  avgPaceSecPerKm: null,
  route: [],
  accuracyMeters: null,
  signalStatus: 'idle',
};

function formatTabularTimer(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export const TrackScreen: React.FC = () => {
  const {
    bleHrState,
    connectBleHrSensor,
    disconnectBleHrSensor,
    isPro,
    openProPaywall,
    logFreestyleWorkout,
    lastCompletedSummary,
    resyncWorkoutFromHealthConnect,
    pendingTrackLaunch,
    clearPendingTrackLaunch,
    setHealthSubTab,
    navigateTo,
    streakDays,
  } = useSomatra();

  const [checkingHc, setCheckingHc] = useState(false);
  const [hcFeedback, setHcFeedback] = useState<string | null>(null);

  const [selectedActivityId, setSelectedActivityId] = useState<string>('strength_gym');
  const [sessionState, setSessionState] = useState<'picker' | 'live' | 'completed'>('picker');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState<boolean>(false);
  const [startedAtIso, setStartedAtIso] = useState<string | null>(null);

  // Live session telemetry
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [liveBpm, setLiveBpm] = useState<number | null>(null);
  const [liveZone, setLiveZone] = useState<1 | 2 | 3 | 4 | 5>(2);
  const [calories, setCalories] = useState<number>(0);
  const [hrHistory, setHrHistory] = useState<number[]>([]);
  const [zoneSeconds, setZoneSeconds] = useState<ZoneSecondsMap>(() => createEmptyZoneSeconds());
  const [gpsSnapshot, setGpsSnapshot] = useState<LiveGpsSnapshot>(INITIAL_GPS_SNAPSHOT);
  const [completedDistanceKm, setCompletedDistanceKm] = useState<number | null>(null);
  const [completedAvgPace, setCompletedAvgPace] = useState<string | null>(null);
  const [completedEntry, setCompletedEntry] = useState<WorkoutLogEntry | null>(null);

  const gpsTrackerRef = useRef<LiveGpsTracker | null>(null);
  const startedAtMsRef = useRef<number | null>(null);
  const totalPausedMsRef = useRef<number>(0);
  const pausedAtMsRef = useRef<number | null>(null);
  const lastTickAtMsRef = useRef<number | null>(null);

  const selectedActivity =
    FREESTYLE_ACTIVITIES.find((a) => a.id === selectedActivityId) ?? FREESTYLE_ACTIVITIES[0];
  const isOutdoorSession = isOutdoorGpsActivity(selectedActivity.id);

  // Stop GPS tracker cleanly on unmount
  useEffect(() => {
    return () => {
      void gpsTrackerRef.current?.stop();
    };
  }, []);

  // Sync GPS pause/resume state
  useEffect(() => {
    gpsTrackerRef.current?.setPaused(isPaused);
  }, [isPaused]);

  const setPausedState = useCallback((nextPaused: boolean) => {
    const now = Date.now();
    if (nextPaused) {
      if (pausedAtMsRef.current === null) {
        pausedAtMsRef.current = now;
      }
      if (startedAtMsRef.current !== null) {
        setElapsedSec(
          computeWallClockElapsedSec({
            startedAtMs: startedAtMsRef.current,
            totalPausedMs: totalPausedMsRef.current,
            pausedAtMs: pausedAtMsRef.current,
            nowMs: now,
          })
        );
      }
    } else {
      if (pausedAtMsRef.current !== null) {
        totalPausedMsRef.current += Math.max(0, now - pausedAtMsRef.current);
        pausedAtMsRef.current = null;
      }
      lastTickAtMsRef.current = now;
    }
    setIsPaused(nextPaused);
    if (nextPaused) {
      void pauseWatchWorkout();
    } else {
      void resumeWatchWorkout();
    }
  }, []);

  const tickSessionFromWallClock = useCallback(
    (nowMs: number = Date.now()) => {
      const startedAtMs = startedAtMsRef.current;
      if (startedAtMs === null) return;

      const nextElapsed = computeWallClockElapsedSec({
        startedAtMs,
        totalPausedMs: totalPausedMsRef.current,
        pausedAtMs: pausedAtMsRef.current,
        nowMs,
      });
      setElapsedSec(nextElapsed);

      const prevTickMs = lastTickAtMsRef.current ?? nowMs - 1000;
      const dtSec = Math.max(0, Math.min(60, (nowMs - prevTickMs) / 1000));
      lastTickAtMsRef.current = nowMs;

      const bleSnap = bleHrManager.getState();
      if (bleSnap.status === 'connected' && bleSnap.liveBpm !== null) {
        const currentBpm = bleSnap.liveBpm;
        const currentZone = bleSnap.liveZone ?? getHeartRateZone(currentBpm);
        const zoneDeltaSec = Math.max(1, Math.round(dtSec));
        setLiveBpm(currentBpm);
        setLiveZone(currentZone);
        setHrHistory((h) => [...h.slice(-599), currentBpm]);
        setZoneSeconds((zs) => ({
          ...zs,
          [currentZone]: zs[currentZone] + zoneDeltaSec,
        }));

        const kcalPerSec = estimateLiveCaloriesPerSecond({
          bpm: currentBpm,
          kcalPerMinFallback: selectedActivity.kcalPerMin,
        });
        setCalories((c) => c + kcalPerSec * (dtSec > 0 ? dtSec : 1));
      } else {
        setLiveBpm(null);
      }
    },
    [selectedActivity]
  );

  // Live wall-clock timer & strictly real BLE HR stream (never simulated BPM)
  useEffect(() => {
    if (sessionState !== 'live' || isPaused) return;

    const interval = globalThis.setInterval(() => {
      tickSessionFromWallClock(Date.now());
    }, 1000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        tickSessionFromWallClock(Date.now());
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    let disposed = false;
    let appStateHandle: { remove: () => Promise<void> } | null = null;

    if (isNativeCapacitorApp()) {
      void import('@capacitor/app')
        .then(async ({ App }) => {
          const handle = await App.addListener('appStateChange', ({ isActive }) => {
            if (isActive) {
              tickSessionFromWallClock(Date.now());
            }
          });
          if (disposed) {
            void handle.remove();
          } else {
            appStateHandle = handle;
          }
        })
        .catch(() => {
          // Ignore if @capacitor/app is unavailable
        });
    }

    return () => {
      disposed = true;
      globalThis.clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, [sessionState, isPaused, tickSessionFromWallClock]);

  const startSessionForActivity = useCallback((activity: FreestyleActivityOption) => {
    const now = Date.now();
    const bleSnap = bleHrManager.getState();
    const initialLive =
      bleSnap.status === 'connected' && bleSnap.liveBpm !== null
        ? { bpm: bleSnap.liveBpm, zone: bleSnap.liveZone ?? getHeartRateZone(bleSnap.liveBpm) }
        : null;

    startedAtMsRef.current = now;
    totalPausedMsRef.current = 0;
    pausedAtMsRef.current = null;
    lastTickAtMsRef.current = now;

    setElapsedSec(0);
    setCalories(0);
    setIsPaused(false);
    setConfirmEndOpen(false);
    setCompletedEntry(null);
    setHcFeedback(null);
    setCompletedDistanceKm(null);
    setCompletedAvgPace(null);
    setStartedAtIso(new Date(now).toISOString());
    setLiveBpm(initialLive?.bpm ?? null);
    setLiveZone(initialLive?.zone ?? 1);
    setHrHistory(initialLive?.bpm ? [initialLive.bpm] : []);
    setZoneSeconds(createEmptyZoneSeconds());
    setGpsSnapshot(INITIAL_GPS_SNAPSHOT);
    setSessionState('live');
    void startWatchWorkout({
      activityType: activity.id,
      title: activity.label,
    });

    void gpsTrackerRef.current?.stop();
    if (isOutdoorGpsActivity(activity.id)) {
      const tracker = createLiveGpsTracker({
        maxAccuracyMeters: 35,
        maxSpeedMps: activity.id === 'cycling' ? 22 : 12,
      });
      gpsTrackerRef.current = tracker;
      void tracker.start((snap) => {
        setGpsSnapshot(snap);
      });
    } else {
      gpsTrackerRef.current = null;
    }
  }, []);

  // Consume deep-link launch requests (e.g., "Start Again" from Workout Breakdown)
  useEffect(() => {
    if (!pendingTrackLaunch) return;
    const target =
      FREESTYLE_ACTIVITIES.find((a) => a.id === pendingTrackLaunch.activityId) ??
      FREESTYLE_ACTIVITIES[0];
    setSelectedActivityId(target.id);
    clearPendingTrackLaunch();
    if (pendingTrackLaunch.autoStart) {
      startSessionForActivity(target);
    }
  }, [pendingTrackLaunch, clearPendingTrackLaunch, startSessionForActivity]);

  const handleStartSession = () => {
    startSessionForActivity(selectedActivity);
  };

  const handleToggleBleHr = () => {
    if (!isPro) {
      openProPaywall('Live BLE Heart Rate & Zones');
      return;
    }
    if (bleHrState.status === 'connected') {
      void disconnectBleHrSensor();
    } else {
      void connectBleHrSensor();
    }
  };

  const handleConfirmFinish = () => {
    void endWatchWorkout();
    void gpsTrackerRef.current?.stop();
    const finalGps = gpsTrackerRef.current?.getSnapshot() ?? gpsSnapshot;

    const now = Date.now();
    const wallElapsedSec =
      startedAtMsRef.current !== null
        ? computeWallClockElapsedSec({
            startedAtMs: startedAtMsRef.current,
            totalPausedMs: totalPausedMsRef.current,
            pausedAtMs: pausedAtMsRef.current,
            nowMs: now,
          })
        : elapsedSec;
    const finalDurationSec = Math.max(10, wallElapsedSec);
    const hasRealBleHr = hrHistory.length > 0;
    const finalCalories: number | null = hasRealBleHr
      ? Math.max(1, Math.round(calories))
      : null;
    const avgHr = hasRealBleHr
      ? Math.round(hrHistory.reduce((acc, v) => acc + v, 0) / hrHistory.length)
      : null;
    const maxHr = hasRealBleHr ? Math.max(...hrHistory) : null;
    const hrZones = hasRealBleHr
      ? computeZonePercentagesFromSeconds(zoneSeconds) ?? computeHrZoneDistribution(hrHistory)
      : null;
    const endedAtIso = new Date().toISOString();

    const hasDistance = isOutdoorSession && finalGps.distanceMeters >= 10;
    const paceLabel = formatPaceMinPerKm(finalGps.avgPaceSecPerKm);
    const distanceNotes = hasDistance
      ? ` · GPS Distance: ${formatDistanceKm(finalGps.distanceMeters)} km (${paceLabel}, ${finalGps.route.length} pts)`
      : '';
    const sensorNotes =
      bleHrState.status === 'connected' && bleHrState.deviceName
        ? bleHrState.source === 'apple_watch'
          ? ' · Apple Watch'
          : ` · BLE HR: ${bleHrState.deviceName}`
        : '';

    const logged = logFreestyleWorkout({
      workoutTitle: `${selectedActivity.label} (Freestyle)`,
      category: selectedActivity.category,
      activityType: selectedActivity.id,
      startedAt: startedAtIso ?? undefined,
      endedAt: endedAtIso,
      durationSec: finalDurationSec,
      caloriesBurned: finalCalories,
      avgHr,
      maxHr,
      hrZones,
      rpe: selectedActivity.category === 'HIIT' ? 8 : selectedActivity.category === 'Meditation' ? 2 : 7,
      notes: `Self-guided freestyle session logged in Somatra Track.${distanceNotes}${sensorNotes}`,
    });

    setCompletedDistanceKm(hasDistance ? finalGps.distanceKm : null);
    setCompletedAvgPace(hasDistance ? paceLabel : null);
    setCompletedEntry(logged);
    startedAtMsRef.current = null;
    totalPausedMsRef.current = 0;
    pausedAtMsRef.current = null;
    lastTickAtMsRef.current = null;
    setConfirmEndOpen(false);
    setIsPaused(false);
    setSessionState('completed');
  };

  const renderBleHrPill = () => {
    const isConnected = bleHrState.status === 'connected';
    const isBusy = bleHrState.status === 'scanning' || bleHrState.status === 'connecting';

    return (
      <TactileButton
        type="button"
        onClick={handleToggleBleHr}
        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
          isConnected
            ? 'border-[#EF233C]/50 bg-[#EF233C]/15 text-white shadow-[0_0_16px_rgba(239,35,60,0.2)]'
            : 'border-white/10 bg-[#11141B] text-slate-200 hover:border-white/25 hover:text-white'
        }`}
      >
        {isConnected ? (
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
            <span>{isBusy ? 'Pairing HR…' : 'Connect HR Sensor'}</span>
          </>
        )}
      </TactileButton>
    );
  };

  /* ── LIVE FREESTYLE SESSION VIEW ───────────────────────────────────────── */
  if (sessionState === 'live') {
    const ActiveIcon = selectedActivity.icon;
    const currentZoneMeta = HR_ZONES.find((z) => z.zone === liveZone) ?? HR_ZONES[1];
    const estimatedStrain = Math.min(
      21,
      Number(((elapsedSec / 60) * (selectedActivity.intensity * 0.28)).toFixed(1))
    );

    return (
      <div className="mx-auto flex min-h-[calc(100dvh-180px)] max-w-xl flex-col justify-between space-y-5 py-2">
        {/* Top Activity Badge, BLE HR Pill & Live Status */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#11141B] px-3.5 py-2">
            <ActiveIcon className="h-4 w-4 text-[#EF233C]" />
            <span className="text-xs font-extrabold text-white">{selectedActivity.label}</span>
          </div>

          <div className="flex items-center gap-2">
            {renderBleHrPill()}
            <div
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider ${
                isPaused
                  ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30'
                  : 'bg-[#EF233C]/15 text-[#EF233C] ring-1 ring-[#EF233C]/35'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isPaused ? 'bg-amber-400' : 'animate-pulse bg-[#EF233C]'
                }`}
              />
              {isPaused ? 'Paused' : 'Live'}
            </div>
          </div>
        </div>

        {/* Center Elapsed Timer & Biometrics */}
        <div className="space-y-4 text-center">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">
              Elapsed Time
            </p>
            <p className="mt-1.5 font-mono-telemetry text-5xl font-extrabold tracking-tight text-white tabular-nums sm:text-6xl">
              {formatTabularTimer(elapsedSec)}
            </p>
          </div>

          {/* Outdoor Live GPS Metrics (Distance, Current Pace, Avg Pace) */}
          {isOutdoorSession && (
            <div className="space-y-2.5 text-left">
              <div className="flex items-center justify-between px-1 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
                  <MapPin className="h-3.5 w-3.5 text-[#00F5A0]" />
                  Live GPS Telemetry
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono-telemetry text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      gpsSnapshot.signalStatus === 'locked'
                        ? 'bg-[#00F5A0]'
                        : gpsSnapshot.signalStatus === 'searching'
                          ? 'animate-pulse bg-amber-400'
                          : 'bg-slate-500'
                    }`}
                  />
                  {gpsSnapshot.signalStatus === 'locked'
                    ? `GPS Locked (±${gpsSnapshot.accuracyMeters ?? 0}m)`
                    : gpsSnapshot.signalStatus === 'searching'
                      ? 'Acquiring GPS…'
                      : gpsSnapshot.signalStatus === 'denied'
                        ? 'Location Denied'
                        : 'GPS Unavailable'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl border border-white/10 bg-[#11141B] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Distance
                    </span>
                    <Navigation className="h-3.5 w-3.5 text-[#00F5A0]" />
                  </div>
                  <p className="mt-1.5 font-mono-telemetry text-2xl font-extrabold text-white tabular-nums">
                    {formatDistanceKm(gpsSnapshot.distanceMeters)}
                  </p>
                  <p className="text-[10px] text-slate-400">km</p>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#11141B] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Curr Pace
                    </span>
                    <Gauge className="h-3.5 w-3.5 text-[#38BDF8]" />
                  </div>
                  <p className="mt-1.5 font-mono-telemetry text-xl font-extrabold text-white tabular-nums">
                    {formatPaceMinPerKm(gpsSnapshot.currentPaceSecPerKm).replace(' /km', '')}
                  </p>
                  <p className="text-[10px] text-slate-400">min /km</p>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#11141B] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Avg Pace
                    </span>
                    <Gauge className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  <p className="mt-1.5 font-mono-telemetry text-xl font-extrabold text-white tabular-nums">
                    {formatPaceMinPerKm(gpsSnapshot.avgPaceSecPerKm).replace(' /km', '')}
                  </p>
                  <p className="text-[10px] text-slate-400">min /km</p>
                </div>
              </div>
            </div>
          )}

          {/* Live BPM & Active Calories Cards */}
          <div className="grid grid-cols-2 gap-3 text-left">
            <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Heart Rate
                </span>
                <Heart
                  className={`h-4 w-4 ${
                    liveBpm !== null
                      ? `text-[#EF233C] ${!isPaused ? 'animate-pulse' : ''}`
                      : 'text-slate-500'
                  }`}
                  fill={liveBpm !== null ? '#EF233C' : 'none'}
                />
              </div>
              <p className="mt-2 font-mono-telemetry text-3xl font-extrabold text-white tabular-nums">
                {liveBpm !== null ? liveBpm : '--'}
                <span className="ml-1 text-xs font-semibold text-slate-400">BPM</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {liveBpm !== null
                  ? `${currentZoneMeta.label}${bleHrState.deviceName ? ` · ${bleHrState.deviceName}` : ''}`
                  : 'No live HR sensor'}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Active Burn
                </span>
                <Flame className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-2 font-mono-telemetry text-3xl font-extrabold text-white tabular-nums">
                {liveBpm !== null || hrHistory.length > 0 ? Math.round(calories) : '--'}
                <span className="ml-1 text-xs font-semibold text-slate-400">kcal</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {liveBpm !== null || hrHistory.length > 0
                  ? `Est. Strain ${estimatedStrain.toFixed(1)}`
                  : 'Syncs after workout'}
              </p>
            </div>
          </div>

          {/* Live Heart-Rate Zone Bar (Only shown when real BLE HR sensor is streaming) */}
          {liveBpm !== null && (
            <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4 text-left">
              <div className="mb-2.5 flex items-center justify-between text-xs">
                <span className="font-bold text-white">Heart-Rate Zone</span>
                <span className="font-mono-telemetry font-extrabold text-[#EF233C]">
                  {currentZoneMeta.label}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {HR_ZONES.map((z) => {
                  const isActiveZone = z.zone === liveZone;
                  const isPassed = z.zone <= liveZone;
                  return (
                    <div key={z.zone} className="space-y-1.5 text-center">
                      <div
                        className={`h-2.5 rounded-full transition-all ${
                          isActiveZone ? 'scale-y-125 ring-2 ring-white/40' : ''
                        }`}
                        style={{
                          backgroundColor: isPassed ? z.color : 'rgba(255,255,255,0.08)',
                          opacity: isActiveZone ? 1 : isPassed ? 0.65 : 1,
                        }}
                      />
                      <span
                        className={`block font-mono-telemetry text-[10px] font-bold ${
                          isActiveZone ? 'text-white' : 'text-slate-500'
                        }`}
                      >
                        {z.short}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {bleHrState.error && (
            <p className="text-center text-[11px] text-amber-300">{bleHrState.error}</p>
          )}
        </div>

        {/* Bottom Transport Controls */}
        <div className="space-y-3">
          {confirmEndOpen ? (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={SOMATRA_SPRING}
              className="space-y-3 rounded-2xl border border-[#EF233C]/40 bg-[#11141B] p-4"
            >
              <div>
                <h3 className="text-sm font-extrabold text-white">End &amp; Log Workout?</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Your {selectedActivity.label} session ({formatTabularTimer(elapsedSec)}) will be
                  saved to Health history and counted toward your streak &amp; league points.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <TactileButton
                  type="button"
                  onClick={() => setConfirmEndOpen(false)}
                  className="min-h-[46px] rounded-xl border border-white/12 bg-white/5 text-xs font-bold text-white"
                >
                  Keep Going
                </TactileButton>
                <TactileButton
                  type="button"
                  onClick={handleConfirmFinish}
                  className="min-h-[46px] rounded-xl bg-[#EF233C] text-xs font-extrabold text-white shadow-lg shadow-[#EF233C]/30"
                >
                  Confirm &amp; Save
                </TactileButton>
              </div>
            </motion.div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <TactileButton
                type="button"
                onClick={() => setPausedState(!isPaused)}
                className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-2xl bg-white text-sm font-extrabold text-[#0A0C10]"
              >
                {isPaused ? (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-4 w-4 fill-current" />
                    Pause
                  </>
                )}
              </TactileButton>

              <TactileButton
                type="button"
                onClick={() => {
                  setPausedState(true);
                  setConfirmEndOpen(true);
                }}
                className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border border-[#EF233C]/50 bg-[#EF233C]/15 text-sm font-extrabold text-[#EF233C] hover:bg-[#EF233C] hover:text-white"
              >
                <Square className="h-4 w-4 fill-current" />
                End Workout
              </TactileButton>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ── COMPLETED SUMMARY CARD ────────────────────────────────────────────── */
  if (sessionState === 'completed' && completedEntry) {
    const healthCopy = getNativeHealthPlatformCopy();
    const liveSummary =
      lastCompletedSummary &&
      (lastCompletedSummary.id === completedEntry.id ||
        lastCompletedSummary.completedAt === completedEntry.completedAt)
        ? lastCompletedSummary
        : completedEntry;
    const isPendingWatchSync =
      liveSummary.avgHr === null || liveSummary.caloriesBurned === null;

    const handleRecheckHc = async () => {
      setCheckingHc(true);
      setHcFeedback(null);
      try {
        const res = await resyncWorkoutFromHealthConnect(liveSummary.id, {
          requestPermissionsIfNeeded: true,
        });
        if (res.foundData) {
          setHcFeedback(`Synced real watch HR & Active Calories from ${healthCopy.shortName}!`);
        } else if (res.error) {
          setHcFeedback(res.error);
        } else {
          setHcFeedback(
            `Still pending — no ${healthCopy.shortName} samples found for this workout window yet.`
          );
        }
      } finally {
        setCheckingHc(false);
      }
    };

    return (
      <div className="mx-auto max-w-xl space-y-5 py-4">
        <div className="rounded-3xl border border-[#EF233C]/30 bg-[#11141B] p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EF233C]/15 text-[#EF233C]">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold text-white">Session Logged</h1>
          <p className="mt-1 text-xs text-slate-400">
            {liveSummary.workoutTitle} added to your training history · {streakDays}-day streak
            active
          </p>

          <div
            className={`mt-5 grid gap-2.5 text-center ${
              completedDistanceKm !== null ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
            }`}
          >
            <div className="rounded-2xl bg-[#0A0C10] p-3">
              <p className="font-mono-telemetry text-base font-extrabold text-white tabular-nums">
                {formatTabularTimer(liveSummary.durationSec)}
              </p>
              <p className="text-[10px] text-slate-400">Duration</p>
            </div>
            {completedDistanceKm !== null && (
              <div className="rounded-2xl bg-[#0A0C10] p-3">
                <p className="font-mono-telemetry text-base font-extrabold text-[#00F5A0] tabular-nums">
                  {completedDistanceKm.toFixed(2)} km
                </p>
                <p className="text-[10px] text-slate-400">{completedAvgPace ?? 'Distance'}</p>
              </div>
            )}
            <div className="rounded-2xl bg-[#0A0C10] p-3">
              <p className="font-mono-telemetry text-base font-extrabold text-[#EF233C] tabular-nums">
                {liveSummary.caloriesBurned !== null ? (
                  liveSummary.caloriesBurned
                ) : (
                  <span className="text-xs font-bold text-amber-300">Pending</span>
                )}
              </p>
              <p className="text-[10px] text-slate-400">Active kcal</p>
            </div>
            <div className="rounded-2xl bg-[#0A0C10] p-3">
              <p className="font-mono-telemetry text-base font-extrabold text-white tabular-nums">
                {liveSummary.avgHr !== null ? (
                  `${liveSummary.avgHr}`
                ) : (
                  <span className="text-xs font-bold text-amber-300">Pending</span>
                )}
              </p>
              <p className="text-[10px] text-slate-400">Avg BPM</p>
            </div>
          </div>

          {isPendingWatchSync && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-3 text-left">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-amber-200">Pending watch sync</p>
                <p className="mt-0.5 text-[11px] text-slate-300">
                  {hcFeedback ??
                    `Re-check ${healthCopy.shortName} once your watch finishes syncing this workout.`}
                </p>
              </div>
              <TactileButton
                type="button"
                disabled={checkingHc}
                onClick={() => void handleRecheckHc()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-[#0A0C10] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingHc ? 'animate-spin' : ''}`} />
                {checkingHc ? 'Checking…' : `Check ${healthCopy.shortName}`}
              </TactileButton>
            </div>
          )}

          <div className="mt-5 grid grid-cols-2 gap-3">
            <TactileButton
              type="button"
              onClick={() => setSessionState('picker')}
              className="min-h-[48px] rounded-2xl border border-white/12 bg-white/5 text-xs font-bold text-white"
            >
              Track Another
            </TactileButton>
            <TactileButton
              type="button"
              onClick={() => {
                setHealthSubTab('training');
                navigateTo('13_calendar');
              }}
              className="min-h-[48px] rounded-2xl bg-white text-xs font-extrabold text-[#0A0C10]"
            >
              View in Health →
            </TactileButton>
          </div>
        </div>
      </div>
    );
  }

  /* ── ACTIVITY PICKER VIEW ──────────────────────────────────────────────── */
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Track Activity
          </h1>
          <p className="mt-1 text-xs text-slate-400 sm:text-sm">
            Log a freestyle session with live GPS pace, BLE heart rate, and strain tracking.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {renderBleHrPill()}
          {bleHrState.error && (
            <span className="max-w-[240px] text-right text-[11px] text-amber-300">
              {bleHrState.error}
            </span>
          )}
        </div>
      </div>

      {/* 2-Column Activity Picker Grid */}
      <div className="grid grid-cols-2 gap-3 sm:gap-3.5 md:grid-cols-4">
        {FREESTYLE_ACTIVITIES.map((act) => {
          const Icon = act.icon;
          const isSelected = act.id === selectedActivityId;
          const usesGps = isOutdoorGpsActivity(act.id);
          return (
            <TactileButton
              key={act.id}
              type="button"
              onClick={() => setSelectedActivityId(act.id)}
              className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                isSelected
                  ? 'border-[#EF233C] bg-[#EF233C]/12 shadow-[0_0_24px_rgba(239,35,60,0.18)]'
                  : 'border-white/10 bg-[#11141B] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                    isSelected
                      ? 'bg-[#EF233C] text-white'
                      : 'bg-white/6 text-slate-300'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="flex items-center gap-1.5">
                  {usesGps && (
                    <span className="rounded-full border border-[#00F5A0]/30 bg-[#00F5A0]/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#00F5A0]">
                      GPS
                    </span>
                  )}
                  {isSelected && (
                    <span className="h-2.5 w-2.5 rounded-full bg-[#EF233C] shadow-[0_0_10px_#EF233C]" />
                  )}
                </div>
              </div>

              <div className="mt-3.5">
                <p className="text-sm font-extrabold text-white">{act.label}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-400">
                  {act.subtitle}
                </p>
              </div>
            </TactileButton>
          );
        })}
      </div>

      {/* Prominent Start CTA */}
      <div className="pt-1">
        <TactileButton
          type="button"
          onClick={handleStartSession}
          className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-white px-6 py-3.5 text-sm font-extrabold text-[#0A0C10] shadow-xl transition hover:bg-slate-100"
        >
          <Play className="h-4 w-4 fill-current" />
          Start {selectedActivity.label}
        </TactileButton>
      </div>
    </div>
  );
};
