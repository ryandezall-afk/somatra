import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Clock,
  Flame,
  Gauge,
  HeartPulse,
  ListVideo,
  Play,
  Trash2,
  Watch,
  X,
} from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import { resolveFreestyleActivity } from '../../services/freestyleActivities';
import { formatDurationLabel } from '../../services/youtubeCatalog';
import { computeEstimatedCalories } from '../../services/workoutMetrics';
import type {
  FitnessVideo,
  HrZoneDistribution,
  WorkoutCategory,
  WorkoutLogEntry,
  WorkoutLogVideoItem,
} from '../../types/somatra';
import { SOMATRA_SPRING, TactileButton } from '../motion/MotionPrimitives';
import { useAppScrollLock } from '../../lib/scrollLock';

interface WorkoutBreakdownSheetProps {
  log: WorkoutLogEntry | null;
  onClose: () => void;
}

const HR_ZONE_ROWS: Array<{
  key: keyof HrZoneDistribution;
  label: string;
  short: string;
  color: string;
}> = [
  { key: 'z1', label: 'Zone 1 · Warmup', short: 'Z1', color: '#94A3B8' },
  { key: 'z2', label: 'Zone 2 · Aerobic Base', short: 'Z2', color: '#38BDF8' },
  { key: 'z3', label: 'Zone 3 · Tempo', short: 'Z3', color: '#FFFFFF' },
  { key: 'z4', label: 'Zone 4 · Threshold', short: 'Z4', color: '#F59E0B' },
  { key: 'z5', label: 'Zone 5 · Peak', short: 'Z5', color: '#EF233C' },
];

function formatDetailedDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

function formatZoneDuration(totalSec: number, pct: number): string {
  const zoneSec = Math.round((Math.max(0, totalSec) * Math.max(0, pct)) / 100);
  if (zoneSec === 0) return '0m';
  const mins = Math.floor(zoneSec / 60);
  const secs = zoneSec % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0 || mins >= 10) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

function formatDateAndTimeRange(log: WorkoutLogEntry): string {
  const endDate = new Date(log.completedAt);
  if (Number.isNaN(endDate.getTime())) {
    return log.completedAt.slice(0, 10);
  }
  const datePart = endDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const endTime = endDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const startDate = log.startedAt
    ? new Date(log.startedAt)
    : new Date(endDate.getTime() - Math.max(0, log.durationSec) * 1000);
  if (!Number.isNaN(startDate.getTime()) && log.durationSec >= 60) {
    const startTime = startDate.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${datePart} · ${startTime} – ${endTime}`;
  }
  return `${datePart} · ${endTime}`;
}

function getEffortLabel(rpe: number): string {
  if (rpe >= 9) return 'Max';
  if (rpe >= 7) return 'Hard';
  if (rpe >= 5) return 'Moderate';
  return 'Easy';
}

function estimateSessionStrain(durationSec: number, rpe: number): number {
  const mins = Math.max(1, durationSec / 60);
  const intensityFactor = 0.14 + (Math.max(1, Math.min(10, rpe)) / 10) * 0.24;
  return Math.min(21, Number((mins * intensityFactor).toFixed(1)));
}

function buildFallbackFitnessVideo(
  item: WorkoutLogVideoItem,
  fallbackCategory: WorkoutCategory
): FitnessVideo {
  const category = item.category ?? fallbackCategory;
  return {
    id: `yt-${item.youtubeVideoId}`,
    youtubeVideoId: item.youtubeVideoId,
    title: item.title,
    thumbnailUrl:
      item.thumbnailUrl || `https://i.ytimg.com/vi/${item.youtubeVideoId}/hqdefault.jpg`,
    durationSec: Math.max(60, item.durationSec || 1200),
    channelTitle: item.channelTitle || 'YouTube Workout',
    channelId: '',
    category,
    difficulty: 'Intermediate',
    equipment: [],
    muscleFocus: [],
    estimatedCalories: computeEstimatedCalories(item.durationSec || 1200, category),
    recoveryFit:
      category === 'Yoga' || category === 'Mobility' || category === 'Meditation'
        ? 'Active Recovery'
        : category === 'HIIT'
          ? 'Push Hard'
          : 'Balanced',
    tags: [],
    description: 'Replayed from Somatra Workout History.',
  };
}

export const WorkoutBreakdownSheet: React.FC<WorkoutBreakdownSheetProps> = ({ log, onClose }) => {
  const {
    videos,
    startWorkout,
    startSessionQueue,
    launchFreestyleTrack,
    deleteWorkoutLog,
  } = useSomatra();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  // Reset delete confirmation and scroll position when opening or switching logs
  useEffect(() => {
    setConfirmDeleteOpen(false);
    const el = scrollBodyRef.current;
    if (el) {
      try {
        el.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        el.scrollTop = 0;
      }
    }
  }, [log?.id]);

  useAppScrollLock(Boolean(log));

  // Close on Escape while open
  useEffect(() => {
    if (!log) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [log, onClose]);

  const resolvedContext = useMemo(() => {
    if (!log) return null;

    // Resolve video items from log.videos or fallback to catalog lookup via log.youtubeVideoId
    let logVideos: WorkoutLogVideoItem[] = Array.isArray(log.videos) ? log.videos : [];
    if (logVideos.length === 0 && log.youtubeVideoId) {
      const fromCatalog = videos.find((v) => v.youtubeVideoId === log.youtubeVideoId);
      if (fromCatalog) {
        logVideos = [
          {
            youtubeVideoId: fromCatalog.youtubeVideoId,
            title: fromCatalog.title,
            thumbnailUrl: fromCatalog.thumbnailUrl,
            channelTitle: fromCatalog.channelTitle,
            durationSec: fromCatalog.durationSec,
            category: fromCatalog.category,
          },
        ];
      } else {
        logVideos = [
          {
            youtubeVideoId: log.youtubeVideoId,
            title: log.workoutTitle,
            thumbnailUrl: `https://i.ytimg.com/vi/${log.youtubeVideoId}/hqdefault.jpg`,
            channelTitle: 'YouTube Workout',
            durationSec: log.durationSec,
            category: log.category,
          },
        ];
      }
    }

    const effectiveSourceType: 'youtube' | 'session' | 'freestyle' =
      log.sourceType ??
      (logVideos.length > 1
        ? 'session'
        : logVideos.length === 1 || log.source === 'youtube'
          ? 'youtube'
          : 'freestyle');

    const playableVideos: FitnessVideo[] = logVideos.map((item) => {
      const catalogMatch = videos.find((v) => v.youtubeVideoId === item.youtubeVideoId);
      return catalogMatch ?? buildFallbackFitnessVideo(item, log.category);
    });

    const freestyleActivity = resolveFreestyleActivity(
      log.activityType,
      log.workoutTitle,
      log.category
    );

    const hasHrZones = Boolean(
      log.hrZones &&
        (log.hrZones.z1 || 0) +
          (log.hrZones.z2 || 0) +
          (log.hrZones.z3 || 0) +
          (log.hrZones.z4 || 0) +
          (log.hrZones.z5 || 0) >
          0
    );

    return {
      effectiveSourceType,
      logVideos,
      playableVideos,
      freestyleActivity,
      hasHrZones,
    };
  }, [log, videos]);

  const handleReplayWorkout = () => {
    if (!log || !resolvedContext || resolvedContext.playableVideos.length === 0) return;
    const { playableVideos, effectiveSourceType } = resolvedContext;
    onClose();
    if (effectiveSourceType === 'session' || playableVideos.length > 1) {
      startSessionQueue(
        playableVideos,
        log.sessionName ?? log.workoutTitle,
        0,
        log.sessionId
      );
    } else {
      startWorkout(playableVideos[0]);
    }
  };

  const handleStartAgain = () => {
    if (!resolvedContext) return;
    const activityId = resolvedContext.freestyleActivity.id;
    onClose();
    launchFreestyleTrack(activityId, true);
  };

  const handleConfirmDelete = () => {
    if (!log) return;
    deleteWorkoutLog(log.id);
    setConfirmDeleteOpen(false);
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {log && resolvedContext && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workout Breakdown"
          className="fixed inset-0 z-[100] flex items-end justify-center pt-safe sm:items-center sm:p-4"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            style={{ touchAction: 'none' }}
            className="fixed inset-0 touch-none bg-black/75 backdrop-blur-md"
          />

          {/* Sheet / Modal Surface */}
          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={SOMATRA_SPRING}
            style={{ touchAction: 'auto' }}
            className="pointer-events-auto relative z-10 flex max-h-[92dvh] w-full max-w-full flex-col overflow-hidden rounded-t-3xl border-t border-white/10 bg-[#0E1117] shadow-2xl sm:max-h-[88dvh] sm:max-w-xl sm:rounded-3xl sm:border"
          >
            {/* Mobile Drag Handle */}
            <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden">
              <div className="h-1.5 w-11 rounded-full bg-white/20" />
            </div>

            {/* Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/8 px-5 pt-3 pb-4 sm:pt-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-[#EF233C]/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#EF233C]">
                    {log.category}
                  </span>
                  <span className="rounded-md bg-white/8 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                    {resolvedContext.effectiveSourceType === 'session'
                      ? `Session · ${resolvedContext.logVideos.length} Videos`
                      : resolvedContext.effectiveSourceType === 'youtube'
                        ? 'Guided Video'
                        : 'Freestyle Session'}
                  </span>
                </div>
                <h2 className="mt-2 break-words text-lg font-extrabold leading-snug text-white sm:text-xl">
                  {log.workoutTitle}
                </h2>
                <p className="mt-1 text-xs text-slate-400">{formatDateAndTimeRange(log)}</p>
              </div>

              <TactileButton
                type="button"
                onClick={onClose}
                aria-label="Close workout breakdown"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/8 text-slate-300 transition hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </TactileButton>
            </div>

            {/* Scrollable Body */}
            <div
              ref={scrollBodyRef}
              style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
              className="flex-1 min-h-0 space-y-5 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y px-5 py-4"
            >
              {/* Source Card: Guided YouTube, Multi-Video Session, or Freestyle */}
              {resolvedContext.effectiveSourceType === 'freestyle' ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#11141B] p-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#EF233C]/15 text-[#EF233C] ring-1 ring-[#EF233C]/30">
                      {React.createElement(resolvedContext.freestyleActivity.icon, {
                        className: 'h-6 w-6',
                      })}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="inline-block rounded-full bg-white/8 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                        Freestyle Session
                      </span>
                      <p className="mt-1 truncate text-sm font-extrabold text-white">
                        {resolvedContext.freestyleActivity.label}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {resolvedContext.freestyleActivity.subtitle}
                      </p>
                    </div>
                  </div>

                  <TactileButton
                    type="button"
                    onClick={handleStartAgain}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-[#0A0C10] shadow-lg transition hover:bg-slate-100"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Start Again
                  </TactileButton>
                </div>
              ) : resolvedContext.effectiveSourceType === 'session' &&
                resolvedContext.logVideos.length > 1 ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#11141B] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <ListVideo className="h-4 w-4 shrink-0 text-[#EF233C]" />
                      <span className="truncate text-xs font-extrabold uppercase tracking-wider text-white">
                        Completed Videos ({resolvedContext.logVideos.length})
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {resolvedContext.logVideos.map((vid, idx) => (
                      <div
                        key={`${vid.youtubeVideoId}-${idx}`}
                        className="flex min-w-0 items-center gap-3 rounded-xl border border-white/6 bg-[#0A0C10]/80 p-2"
                      >
                        <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-black">
                          <img
                            src={vid.thumbnailUrl}
                            alt={vid.title}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                          <span className="absolute top-1 left-1 rounded bg-black/75 px-1.5 py-0.5 font-mono-telemetry text-[9px] font-bold text-white">
                            {idx + 1}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{vid.title}</p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {vid.channelTitle} · {formatDurationLabel(vid.durationSec)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <TactileButton
                    type="button"
                    onClick={handleReplayWorkout}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-[#0A0C10] shadow-lg transition hover:bg-slate-100"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Replay Workout
                  </TactileButton>
                </div>
              ) : (
                resolvedContext.logVideos[0] && (
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-[#11141B] p-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
                        <img
                          src={resolvedContext.logVideos[0].thumbnailUrl}
                          alt={resolvedContext.logVideos[0].title}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1.5 py-0.5 font-mono-telemetry text-[10px] font-bold text-white">
                          {formatDurationLabel(resolvedContext.logVideos[0].durationSec)}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-extrabold leading-snug text-white">
                          {resolvedContext.logVideos[0].title}
                        </p>
                        <p className="mt-1 truncate text-[11px] text-slate-400">
                          {resolvedContext.logVideos[0].channelTitle} ·{' '}
                          {formatDurationLabel(resolvedContext.logVideos[0].durationSec)}
                        </p>
                      </div>
                    </div>

                    <TactileButton
                      type="button"
                      onClick={handleReplayWorkout}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-[#0A0C10] shadow-lg transition hover:bg-slate-100"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Replay Workout
                    </TactileButton>
                  </div>
                )
              )}

              {/* Key Performance Stats Grid */}
              <div>
                <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Performance Breakdown
                </h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="min-w-0 rounded-2xl border border-white/8 bg-[#11141B] p-3">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-white/80" />
                      <span className="truncate text-[10px] font-bold uppercase tracking-wider">
                        Duration
                      </span>
                    </div>
                    <p className="mt-1.5 truncate font-mono-telemetry text-sm font-extrabold text-white">
                      {formatDetailedDuration(log.durationSec)}
                    </p>
                  </div>

                  <div className="min-w-0 rounded-2xl border border-white/8 bg-[#11141B] p-3">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Flame className="h-3.5 w-3.5 shrink-0 text-[#EF233C]" />
                      <span className="truncate text-[10px] font-bold uppercase tracking-wider">
                        Active Burn
                      </span>
                    </div>
                    <p className="mt-1.5 truncate font-mono-telemetry text-sm font-extrabold text-white">
                      {log.caloriesBurned !== null ? (
            <>
              {log.caloriesBurned}{' '}
              <span className="text-[11px] font-semibold text-slate-400">kcal</span>
            </>
          ) : (
            <span className="text-xs font-semibold text-amber-300">Pending sync</span>
          )}
                    </p>
                  </div>

                  <div className="min-w-0 rounded-2xl border border-white/8 bg-[#11141B] p-3">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <HeartPulse className="h-3.5 w-3.5 shrink-0 text-[#EF233C]" />
                      <span className="truncate text-[10px] font-bold uppercase tracking-wider">
                        Avg / Peak HR
                      </span>
                    </div>
                    <p className="mt-1.5 truncate font-mono-telemetry text-sm font-extrabold text-white">
                      {log.avgHr !== null ? (
                        <>
                          {log.avgHr} / {log.maxHr ?? log.avgHr}{' '}
                          <span className="text-[10px] font-semibold text-slate-400">bpm</span>
                        </>
                      ) : (
                        <span className="font-sans text-xs font-semibold text-slate-400">
                          No HR data
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="min-w-0 rounded-2xl border border-white/8 bg-[#11141B] p-3">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Gauge className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span className="truncate text-[10px] font-bold uppercase tracking-wider">
                        Effort
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-xs font-extrabold text-white">
                      {getEffortLabel(log.rpe)} · RPE {log.rpe}
                    </p>
                    <p className="mt-0.5 font-mono-telemetry text-[10px] text-slate-400">
                      Strain {estimateSessionStrain(log.durationSec, log.rpe).toFixed(1)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Heart-Rate Zone Breakdown */}
              <div className="rounded-2xl border border-white/8 bg-[#11141B] p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[#EF233C]" />
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-white">
                      Heart-Rate Zones
                    </h3>
                  </div>
                  {log.avgHr !== null && (
                    <span className="font-mono-telemetry text-[11px] font-bold text-slate-400">
                      Avg {log.avgHr} bpm
                    </span>
                  )}
                </div>

                {resolvedContext.hasHrZones && log.hrZones ? (
                  <div className="space-y-3">
                    {/* Horizontal Stacked Bar */}
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/8">
                      {HR_ZONE_ROWS.map((z) => {
                        const pct = log.hrZones?.[z.key] ?? 0;
                        if (pct <= 0) return null;
                        return (
                          <div
                            key={z.key}
                            style={{ width: `${pct}%`, backgroundColor: z.color }}
                            className="h-full transition-all"
                            title={`${z.label}: ${pct}%`}
                          />
                        );
                      })}
                    </div>

                    {/* 5-Row Detailed Breakdown */}
                    <div className="space-y-2">
                      {HR_ZONE_ROWS.map((z) => {
                        const pct = log.hrZones?.[z.key] ?? 0;
                        return (
                          <div
                            key={z.key}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: z.color }}
                              />
                              <span className="truncate text-slate-300">{z.label}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5 font-mono-telemetry tabular-nums">
                              <span className="text-[11px] text-slate-400">
                                {formatZoneDuration(log.durationSec, pct)}
                              </span>
                              <span className="w-9 text-right font-bold text-white">{pct}%</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 rounded-xl bg-[#0A0C10]/70 p-3.5 text-xs text-slate-400">
                    <Watch className="h-4 w-4 shrink-0 text-slate-500" />
                    <p className="leading-relaxed">
                      Connect a wearable to record heart-rate zones for future sessions.
                    </p>
                  </div>
                )}
              </div>

              {/* Optional Session Notes */}
              {log.notes && (
                <div className="rounded-2xl border border-white/8 bg-[#11141B] p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Session Notes
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-200">{log.notes}</p>
                </div>
              )}
            </div>

            {/* Footer: Delete Entry with Confirmation */}
            <div className="shrink-0 border-t border-white/8 bg-[#0A0C10]/80 px-5 pt-3.5 pb-[max(24px,env(safe-area-inset-bottom,0px))]">
              {confirmDeleteOpen ? (
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <p className="text-xs font-semibold text-slate-300">
                    Remove this workout from history?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="min-h-[38px] rounded-xl border border-white/12 bg-white/5 px-3.5 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10"
                    >
                      Cancel
                    </button>
                    <TactileButton
                      type="button"
                      onClick={handleConfirmDelete}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#EF233C] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-lg shadow-[#EF233C]/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Confirm Delete
                    </TactileButton>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">Logged in Somatra Health</span>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-400 transition hover:bg-[#EF233C]/12 hover:text-[#EF233C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Entry
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
