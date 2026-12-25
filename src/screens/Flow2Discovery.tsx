import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CopyPlus,
  Dumbbell,
  Edit3,
  Flame,
  HeartPulse,
  Layers,
  ListPlus,
  Loader2,
  Lock,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Watch,
  X,
  Youtube,
  Zap,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import {
  applyDailySeededShuffle,
  deduplicateVideosByYoutubeId,
  filterWorkoutCatalog,
  formatDurationLabel,
  getCachedYouTubeSearch,
  getDailyCategoryQuery,
  getLocalDateKey,
  isYouTubeProxyAvailable,
  normalizeEquipmentTag,
  searchYouTubeWorkouts,
  setCachedYouTubeSearch,
  shouldAutoUpsertCategorySearch,
  STARTER_YOUTUBE_CATALOG,
  type WorkoutLengthRange,
} from '../services/youtubeCatalog';
import {
  filterCuratedSessions,
  formatCuratedDateLabel,
} from '../services/curatedSessions';
import {
  CREATOR_CACHE_TTL_DAYS,
  loadCreatorProfileVideos,
} from '../services/fitnessSync';
import { WEARABLE_PROVIDERS_CATALOG } from '../services/wearableAdapter';
import type {
  CreatorCacheEntry,
  CuratedDailySession,
  FitnessVideo,
  WorkoutCategory,
  WorkoutDifficulty,
} from '../types/somatra';
import {
  AnimatedNumber,
  GlassBottomSheet,
  GlowingRing,
  ShimmerSkeleton,
  SOMATRA_SPRING,
  StaggerItem,
  StaggerList,
  TactileButton,
} from '../components/motion/MotionPrimitives';

const CATEGORIES: Array<WorkoutCategory | 'All'> = [
  'All',
  'HIIT',
  'Strength',
  'Yoga',
  'Mobility',
  'Cardio',
  'Meditation',
];

const DIFFICULTIES: Array<WorkoutDifficulty | 'All'> = [
  'All',
  'Beginner',
  'Intermediate',
  'Advanced',
];

const LENGTH_OPTIONS: Array<{ id: WorkoutLengthRange; label: string }> = [
  { id: 'any', label: 'Any Length' },
  { id: 'under_15', label: '< 15 min' },
  { id: '15_30', label: '15–30 min' },
  { id: '30_45', label: '30–45 min' },
  { id: '45_plus', label: '45+ min' },
];

const PREFERRED_EQUIPMENT_ORDER = [
  'Bodyweight',
  'Dumbbells',
  'Kettlebell',
  'Resistance Bands',
  'Yoga Mat',
];

export function getDifficultyBadgeClasses(difficulty: WorkoutDifficulty): string {
  switch (difficulty) {
    case 'Advanced':
      return 'bg-[#EF233C]/20 text-[#FF6B7E] ring-1 ring-[#EF233C]/40';
    case 'Beginner':
      return 'bg-white/12 text-white ring-1 ring-white/25';
    default:
      return 'bg-amber-500/18 text-amber-300 ring-1 ring-amber-400/35';
  }
}

/**
 * Shared Workout Card across Home, Live Workouts, and Creator Profile.
 * Supports: Quick Bookmark (Save), Add to Session, Click Creator -> Creator Profile, Follow Creator, Stream.
 */
export const WorkoutCatalogCard: React.FC<{
  video: FitnessVideo;
  onSelect: (video: FitnessVideo) => void;
  onQuickPlay: (video: FitnessVideo) => void;
  isSaved: boolean;
  onToggleSave: (youtubeVideoId: string, video?: FitnessVideo) => void;
  onAddToSession: (video: FitnessVideo) => void;
  onOpenCreator: (channelId: string, channelTitle: string) => void;
  isFollowing: boolean;
  onToggleFollow: (creator: {
    channelId: string;
    channelTitle: string;
    thumbnailUrl?: string;
  }) => void;
  hideCreatorFollow?: boolean;
}> = ({
  video,
  onSelect,
  onQuickPlay,
  isSaved,
  onToggleSave,
  onAddToSession,
  onOpenCreator,
  isFollowing,
  onToggleFollow,
  hideCreatorFollow = false,
}) => {
  return (
    <motion.div
      layoutId={`workout-card-${video.id}`}
      transition={SOMATRA_SPRING}
      className="group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl somatra-card-interactive"
    >
      <div
        onClick={() => onSelect(video)}
        className="relative aspect-video w-full shrink-0 cursor-pointer overflow-hidden bg-slate-900"
      >
        <motion.img
          layoutId={`workout-thumb-${video.id}`}
          src={video.thumbnailUrl}
          alt={video.title}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07090E] via-transparent to-black/25" />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span className="shrink-0 rounded-full bg-[#0A0C10]/85 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-md ring-1 ring-white/15">
            {video.category}
          </span>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur-md ${getDifficultyBadgeClasses(
              video.difficulty
            )}`}
          >
            {video.difficulty}
          </span>
        </div>

        <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAddToSession(video);
            }}
            aria-label="Add to session"
            title="Add to Custom Session"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A0C10]/75 text-slate-100 backdrop-blur-md transition hover:bg-white hover:text-[#0A0C10]"
          >
            <ListPlus className="h-4 w-4 shrink-0" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave(video.youtubeVideoId, video);
            }}
            aria-label={isSaved ? 'Saved' : 'Save'}
            title={isSaved ? 'Saved' : 'Save'}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition ${
              isSaved
                ? 'bg-[#EF233C] text-white'
                : 'bg-[#0A0C10]/75 text-white hover:bg-[#0A0C10]'
            }`}
          >
            <Bookmark className="h-4 w-4 shrink-0" fill={isSaved ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/65 px-2 py-0.5 font-mono-telemetry">
            <Clock className="h-3 w-3 shrink-0 text-white/80" />
            {formatDurationLabel(video.durationSec)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/65 px-2 py-0.5 font-mono-telemetry">
            <Flame className="h-3 w-3 shrink-0 text-amber-400" />
            ~{video.estimatedCalories} kcal
          </span>
        </div>
      </div>

      <div className="flex flex-1 min-w-0 flex-col p-4">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenCreator(video.channelId, video.channelTitle);
              }}
              className="min-w-0 flex-1 truncate text-left text-[11px] font-semibold text-slate-300 hover:text-white hover:underline"
            >
              {video.channelTitle}
            </button>
            {!hideCreatorFollow && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFollow({
                    channelId: video.channelId,
                    channelTitle: video.channelTitle,
                    thumbnailUrl: video.thumbnailUrl,
                  });
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                  isFollowing
                    ? 'bg-[#EF233C]/15 text-[#EF233C] ring-1 ring-[#EF233C]/35'
                    : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                }`}
              >
                {isFollowing ? (
                  <>
                    <UserCheck className="h-2.5 w-2.5 shrink-0" />
                    Following
                  </>
                ) : (
                  <>
                    <UserPlus className="h-2.5 w-2.5 shrink-0" />
                    Follow
                  </>
                )}
              </button>
            )}
          </div>
          <h3
            onClick={() => onSelect(video)}
            className="mt-1 line-clamp-2 min-h-[2.5rem] cursor-pointer text-sm font-bold leading-snug text-white group-hover:text-white"
          >
            {video.title}
          </h3>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/6 pt-3">
          <button
            type="button"
            onClick={() => onAddToSession(video)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <ListPlus className="h-3.5 w-3.5 shrink-0 text-slate-300" />
            + Session
          </button>

          <TactileButton
            type="button"
            onClick={() => onQuickPlay(video)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-[#0A0C10] transition hover:bg-white/90"
          >
            <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
            <span>Play</span>
          </TactileButton>
        </div>
      </div>
    </motion.div>
  );
};

/**
 * Platform Curated Session Card (used on Workouts search & Past Curated Sessions drawer)
 * Read-only — tapping opens the Session Detail Page (no direct Edit button).
 */
export const CuratedSessionCard: React.FC<{
  sessionItem: CuratedDailySession;
  onOpenDetail: () => void;
  onPlay: () => void;
  onSave: () => void;
  justSaved: boolean;
}> = ({ sessionItem, onOpenDetail, onPlay, onSave, justSaved }) => {
  const leadVideo = sessionItem.videos[0];
  if (!leadVideo) return null;

  return (
    <div
      onClick={onOpenDetail}
      className="group flex h-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl somatra-card-interactive"
    >
      <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-slate-900">
        <img
          src={leadVideo.thumbnailUrl}
          alt={sessionItem.title}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07090E] via-[#07090E]/35 to-black/20" />

        <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
          <span className="shrink-0 rounded-full bg-[#0A0C10]/85 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white backdrop-blur-md ring-1 ring-white/20">
            {sessionItem.category} · {sessionItem.videos.length}-Video Session
          </span>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${getDifficultyBadgeClasses(
              sessionItem.difficulty
            )}`}
          >
            {sessionItem.difficulty}
          </span>
        </div>

        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 font-mono-telemetry">
            <Clock className="h-3 w-3 shrink-0 text-white/80" />
            {formatDurationLabel(sessionItem.totalDurationSec)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 font-mono-telemetry">
            <Flame className="h-3 w-3 shrink-0 text-amber-400" />
            ~{sessionItem.totalEstimatedCalories} kcal
          </span>
        </div>
      </div>

      <div className="flex flex-1 min-w-0 flex-col space-y-1.5 p-4">
        <p className="truncate text-[10px] font-bold uppercase tracking-wider text-[#EF233C]">
          {sessionItem.subtitle}
        </p>
        <h4 className="line-clamp-2 min-h-[2.5rem] text-sm font-extrabold leading-snug text-white">
          {sessionItem.title}
        </h4>
        <p className="line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-slate-400">
          {sessionItem.description}
        </p>
      </div>

      <div className="mt-auto flex items-center gap-2 border-t border-white/6 p-3.5">
        <TactileButton
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-[#0A0C10] transition hover:bg-white/90"
        >
          <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
          <span className="truncate">Play</span>
        </TactileButton>
        <TactileButton
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSave();
          }}
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            justSaved
              ? 'bg-[#EF233C]/20 text-[#EF233C] ring-1 ring-[#EF233C]/40'
              : 'bg-white/8 text-white hover:bg-white/14'
          }`}
        >
          {justSaved ? (
            <Check className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Bookmark className="h-3.5 w-3.5 shrink-0" />
          )}
          {justSaved ? 'Saved' : 'Save'}
        </TactileButton>
      </div>
    </div>
  );
};

/**
 * SCREEN 05: Home Dashboard
 * - Readiness & Sleep Rings + Real Active Consistency Streak
 * - Full-width Streaming-Style Hero Carousel: "Daily Curated Session" (1 per exercise type = 5 total)
 *   Auto-advances every 6s (pauses on hover/touch), swipe/arrow controls, indicator dots, NO Edit button
 * - Featured Workout card & Category filter chips removed
 */
export const Screen05Home: React.FC = () => {
  const {
    todayPlatformSessions,
    sleepTelemetry,
    manualSleepLog,
    vitalsTelemetry,
    dailyWellness,
    activeWearableId,
    hasTelemetry,
    workoutLogs,
    streakDays,
    setFilters,
    navigateTo,
    startSessionQueue,
    setQuickLogSheetOpen,
    saveCuratedSessionToLibrary,
    openPlatformSessionDetail,
  } = useSomatra();

  const todayKey = useMemo(() => getLocalDateKey(), []);

  const [carouselIndex, setCarouselIndex] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const [savedCuratedIds, setSavedCuratedIds] = useState<Record<string, boolean>>({});

  const slideCount = todayPlatformSessions.length;
  const safeIndex = slideCount > 0 ? carouselIndex % slideCount : 0;
  const activeSlide = todayPlatformSessions[safeIndex] ?? null;

  const handleOpenMoreSessions = () => {
    setFilters((prev) => ({
      ...prev,
      query: '',
      category: 'All',
      contentType: 'sessions',
      difficulty: 'All',
      lengthRange: 'any',
      maxDurationMin: null,
      equipment: 'All',
    }));
    navigateTo('06_explore');
  };

  // Auto-advance Hero Carousel every 6 seconds (pauses on hover/touch)
  useEffect(() => {
    if (carouselPaused || slideCount <= 1) return;
    const timer = globalThis.setInterval(() => {
      setCarouselIndex((prev) => (prev + 1) % slideCount);
    }, 6000);
    return () => globalThis.clearInterval(timer);
  }, [carouselPaused, slideCount]);

  const goPrevSlide = () => {
    if (slideCount <= 1) return;
    setCarouselIndex((prev) => (prev - 1 + slideCount) % slideCount);
  };

  const goNextSlide = () => {
    if (slideCount <= 1) return;
    setCarouselIndex((prev) => (prev + 1) % slideCount);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setCarouselPaused(true);
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    touchStartXRef.current = null;
    if (startX !== null && endX !== null) {
      const delta = endX - startX;
      if (delta > 40) goPrevSlide();
      else if (delta < -40) goNextSlide();
    }
    setCarouselPaused(false);
  };

  const readiness = hasTelemetry ? (vitalsTelemetry?.readinessScore ?? null) : null;
  const sleepScore = hasTelemetry ? (sleepTelemetry?.sleepScore ?? null) : null;
  const hrv = hasTelemetry ? (vitalsTelemetry?.hrvMs ?? null) : null;
  const wearable = WEARABLE_PROVIDERS_CATALOG[activeWearableId];

  const todayActiveCalories = useMemo(() => {
    if (hasTelemetry && dailyWellness) return dailyWellness.activeCalories;
    return workoutLogs
      .filter((l) => l.completedAt.slice(0, 10) === todayKey)
      .reduce((acc, l) => acc + l.caloriesBurned, 0);
  }, [hasTelemetry, dailyWellness, workoutLogs, todayKey]);

  // 7-day consistency indicators computed from REAL workoutLogs
  const last7DaysActivity = useMemo(() => {
    const today = new Date();
    const logDays = new Set(workoutLogs.map((l) => l.completedAt.slice(0, 10)));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const key = getLocalDateKey(d);
      const letter = d.toLocaleDateString('en-US', { weekday: 'narrow' });
      return { key, letter, completed: logDays.has(key), isToday: i === 6 };
    });
  }, [workoutLogs]);

  const handleSaveCurated = (item: CuratedDailySession) => {
    saveCuratedSessionToLibrary(item, false);
    setSavedCuratedIds((prev) => ({ ...prev, [item.id]: true }));
  };

  const manualSleepLabel = manualSleepLog
    ? `${Math.floor(manualSleepLog.totalDurationMin / 60)}h ${manualSleepLog.totalDurationMin % 60}m · ${manualSleepLog.subjectiveRating}/5`
    : null;

  return (
    <div className="space-y-6">
      {/* Top Readiness & Sleep Pill Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-400">
            {hasTelemetry
              ? `Synced with ${wearable.name} · ${wearable.lastSyncedLabel}`
              : 'No wearable connected · Workouts & manual logs sync to Supabase'}
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            {hasTelemetry ? "Today's Readiness" : "Today's Training Hub"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TactileButton
            type="button"
            onClick={() => navigateTo('21_sleep_overview')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/12 px-3.5 py-2 text-xs font-bold text-violet-200"
          >
            <Moon className="h-3.5 w-3.5 text-violet-400" />
            Sleep{' '}
            {sleepScore !== null ? (
              <AnimatedNumber value={sleepScore} className="text-white" />
            ) : (
              <span className="font-mono-telemetry text-white">
                {manualSleepLog ? `${manualSleepLog.subjectiveRating}/5` : '—'}
              </span>
            )}
          </TactileButton>

          {hasTelemetry ? (
            <TactileButton
              type="button"
              onClick={() => navigateTo('15_recovery_strain')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/12 px-3.5 py-2 text-xs font-bold text-amber-200"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              Readiness <AnimatedNumber value={readiness ?? 0} className="text-white" />
            </TactileButton>
          ) : (
            <TactileButton
              type="button"
              onClick={() => navigateTo('20_settings_pro')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#EF233C]/35 bg-[#EF233C]/12 px-3.5 py-2 text-xs font-bold text-[#EF233C]"
            >
              <Watch className="h-3.5 w-3.5" />
              Connect Wearable
            </TactileButton>
          )}

          <TactileButton
            type="button"
            onClick={() => setQuickLogSheetOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/8 px-3.5 py-2 text-xs font-bold text-white ring-1 ring-white/12 hover:bg-white/14"
          >
            <Plus className="h-3.5 w-3.5 text-[#00F5A0]" />
            Quick Log
          </TactileButton>
        </div>
      </div>

      {/* Triple Ring Overview + Real Streak Card */}
      <div className="grid gap-4 md:grid-cols-12">
        <div className="grid grid-cols-3 gap-2 rounded-3xl somatra-card p-2.5 sm:gap-3 sm:p-5 md:col-span-7 lg:col-span-8">
          <TactileButton
            type="button"
            onClick={() => navigateTo('14_performance')}
            className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-white/[0.02] px-2 py-3 hover:bg-white/[0.04] sm:p-3"
          >
            <GlowingRing
              value={Math.min(100, Math.round((todayActiveCalories / 650) * 100))}
              size={84}
              strokeWidth={6}
              domain="activity"
            />
            <span className="mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              MOVE
            </span>
            <p className="mt-0.5 max-w-full truncate font-mono-telemetry text-[11px] font-bold text-[#00F5A0] sm:text-xs">
              <AnimatedNumber value={todayActiveCalories} suffix=" kcal" />
            </p>
          </TactileButton>

          <TactileButton
            type="button"
            onClick={() => navigateTo('21_sleep_overview')}
            className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-white/[0.02] px-2 py-3 hover:bg-white/[0.04] sm:p-3"
          >
            <GlowingRing
              value={
                sleepScore !== null
                  ? sleepScore
                  : manualSleepLog
                    ? manualSleepLog.subjectiveRating * 20
                    : 0
              }
              size={84}
              strokeWidth={6}
              domain="sleep"
              centerContent={
                sleepScore === null ? (
                  <span className="font-mono-telemetry text-lg font-extrabold leading-none text-white">
                    {manualSleepLog ? `${manualSleepLog.subjectiveRating}/5` : '—'}
                  </span>
                ) : undefined
              }
            />
            <span className="mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              SLEEP
            </span>
            <p className="mt-0.5 max-w-full truncate font-mono-telemetry text-[11px] font-bold text-violet-300 sm:text-xs">
              {sleepTelemetry
                ? `${Math.floor(sleepTelemetry.totalDurationMin / 60)}h ${sleepTelemetry.totalDurationMin % 60}m`
                : manualSleepLabel ?? 'Log Sleep'}
            </p>
          </TactileButton>

          <TactileButton
            type="button"
            onClick={() => navigateTo(hasTelemetry ? '23_vitals_hub' : '20_settings_pro')}
            className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-white/[0.02] px-2 py-3 hover:bg-white/[0.04] sm:p-3"
          >
            <GlowingRing
              value={readiness ?? 0}
              size={84}
              strokeWidth={6}
              domain="vitals"
              centerContent={
                hrv === null ? (
                  <span className="font-mono-telemetry text-lg font-extrabold leading-none text-white">
                    —
                  </span>
                ) : undefined
              }
            />
            <span className="mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              HRV
            </span>
            <p className="mt-0.5 max-w-full truncate font-mono-telemetry text-[11px] font-bold text-rose-300 sm:text-xs">
              {hrv !== null ? <AnimatedNumber value={hrv} suffix=" ms" /> : 'Watch'}
            </p>
          </TactileButton>
        </div>

        {/* Real Streak & Daily Wellness Quick Card */}
        <div className="flex flex-col justify-between rounded-3xl somatra-card p-5 md:col-span-5 lg:col-span-4">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Active Consistency
              </span>
              <div className="mt-1 flex items-baseline gap-1.5">
                <AnimatedNumber
                  value={streakDays}
                  className="text-3xl font-extrabold text-white"
                />
                <span className="text-sm font-semibold text-slate-400">day streak</span>
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <Flame className="h-5 w-5" />
            </div>
          </div>

          <div className="my-3 grid grid-cols-7 gap-1.5">
            {last7DaysActivity.map((day) => (
              <div key={day.key} className="flex flex-col items-center gap-1">
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${
                    day.completed
                      ? 'grad-activity text-[#07090E]'
                      : day.isToday
                        ? 'border border-dashed border-[#00F5A0]/50 text-[#00F5A0]'
                        : 'bg-white/[0.04] text-slate-500'
                  }`}
                >
                  {day.completed ? '✓' : day.letter}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => navigateTo('24_daily_wellness')}
              className="font-semibold text-[#00D9F5] hover:underline"
            >
              Wellness &amp; Hydration →
            </button>
            <button
              type="button"
              onClick={() => navigateTo('17_playlists')}
              className="font-semibold text-slate-400 hover:text-white"
            >
              Saved &amp; Sessions
            </button>
          </div>
        </div>
      </div>

      {/* Streaming-Style Hero Carousel: "Daily Curated Session" */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-lg font-extrabold tracking-tight text-white sm:text-2xl">
            Daily Curated Session
          </h2>

          <TactileButton
            type="button"
            onClick={handleOpenMoreSessions}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/12 hover:text-white"
          >
            <span>More Sessions</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </TactileButton>
        </div>

        {activeSlide && (() => {
          const thumbUrl = activeSlide.videos[0]?.thumbnailUrl ?? '';
          const isLetterboxedYtThumb = /\/(hqdefault|sddefault)\.jpg(\?|$)/i.test(thumbUrl);
          const durationMinutes = Math.max(1, Math.round(activeSlide.totalDurationSec / 60));
          const isSaved = Boolean(savedCuratedIds[activeSlide.id]);
          const difficultyTintClass =
            activeSlide.difficulty === 'Advanced'
              ? 'text-[#FF6B7E]'
              : activeSlide.difficulty === 'Intermediate'
                ? 'text-amber-300/90'
                : 'text-slate-300';

          return (
            <div className="space-y-2.5">
              <div
                onMouseEnter={() => setCarouselPaused(true)}
                onMouseLeave={() => setCarouselPaused(false)}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#0A0C10] shadow-2xl"
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeSlide.id}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -24 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => openPlatformSessionDetail(activeSlide, '05_home')}
                    className="relative flex aspect-[16/10] min-h-[210px] w-full cursor-pointer flex-col justify-end overflow-hidden sm:aspect-auto sm:min-h-[250px]"
                  >
                    {/* Full-bleed edge-to-edge backdrop image (zooms past 4:3 YouTube letterbox bars) */}
                    <img
                      src={thumbUrl}
                      alt={activeSlide.title}
                      className={`absolute inset-0 h-full w-full object-cover ${
                        isLetterboxedYtThumb ? 'scale-[1.36]' : ''
                      }`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0A0C10] via-[#0A0C10]/75 to-[#0A0C10]/20" />

                    {/* Streamlined Foreground Content */}
                    <div className="relative z-10 flex w-full flex-col p-4 sm:px-14 sm:py-6">
                      <div className="max-w-xl space-y-1">
                        {activeSlide.subtitle && (
                          <p className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-[#EF233C]">
                            {activeSlide.subtitle}
                          </p>
                        )}
                        <h3 className="line-clamp-2 text-lg font-extrabold leading-tight text-white sm:text-2xl">
                          {activeSlide.title}
                        </h3>
                        <p className="line-clamp-2 text-xs leading-relaxed text-slate-300">
                          {activeSlide.description}
                        </p>
                      </div>

                      {/* Single-Line Bottom Footer: Metadata Left + Compact Actions Right */}
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5 truncate whitespace-nowrap text-[11px] font-medium text-slate-200">
                          <span className="font-mono-telemetry">{durationMinutes}m</span>
                          <span className="text-white/35" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-telemetry">
                            ~{activeSlide.totalEstimatedCalories} kcal
                          </span>
                          <span className="text-white/35" aria-hidden="true">
                            ·
                          </span>
                          <span className={`truncate ${difficultyTintClass}`}>
                            {activeSlide.difficulty}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <TactileButton
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startSessionQueue(activeSlide.videos, activeSlide.title, 0);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#0A0C10] transition hover:bg-white/90"
                          >
                            <Play className="h-3 w-3 shrink-0 fill-current" />
                            <span>Play</span>
                          </TactileButton>

                          <TactileButton
                            type="button"
                            aria-label="Save session"
                            aria-pressed={isSaved}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSaveCurated(activeSlide);
                            }}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition ${
                              isSaved
                                ? 'border-[#EF233C] bg-[#EF233C] text-white'
                                : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                            }`}
                          >
                            <Bookmark
                              className="h-3.5 w-3.5 shrink-0"
                              fill={isSaved ? 'currentColor' : 'none'}
                            />
                          </TactileButton>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {/* Left / Right Arrow Controls (Tablet & Desktop; swipe works on touch) */}
                {slideCount > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous curated session"
                      onClick={(e) => {
                        e.stopPropagation();
                        goPrevSlide();
                      }}
                      className="absolute left-3 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#0A0C10]/65 text-white backdrop-blur-md transition hover:bg-[#0A0C10]/90 sm:flex"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next curated session"
                      onClick={(e) => {
                        e.stopPropagation();
                        goNextSlide();
                      }}
                      className="absolute right-3 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#0A0C10]/65 text-white backdrop-blur-md transition hover:bg-[#0A0C10]/90 sm:flex"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>

              {/* Slide Indicator Dots (cleanly below card, no black bar) */}
              {slideCount > 1 && (
                <div className="flex justify-center">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#11141B] px-3 py-1.5">
                    {todayPlatformSessions.map((item, idx) => {
                      const active = idx === safeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-label={`View ${item.category} curated session`}
                          onClick={() => setCarouselIndex(idx)}
                          className={`flex items-center gap-1 rounded-full transition-all ${
                            active
                              ? 'bg-[#EF233C] px-2.5 py-0.5 text-[10px] font-bold text-white'
                              : 'h-2 w-2 bg-white/30 hover:bg-white/60'
                          }`}
                        >
                          {active ? item.category : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
};

/**
 * UNIFIED LIVE YOUTUBE WORKOUTS PAGE (Screens 06 & 07)
 * - Single top search bar + Category/Duration/Difficulty/Equipment filter chips
 * - Auto-loads 50 live embeddable YouTube workouts on mount (rotated daily sub-queries + daily seeded shuffle)
 * - 600ms debounce + per-session memory cache by query + category
 * - "Load More Workouts" pagination appending deduplicated results
 */
const LiveWorkoutsView: React.FC<{ autoFocusSearch?: boolean }> = ({ autoFocusSearch = false }) => {
  const {
    session,
    videos,
    platformSessions,
    mergeVideos,
    filters,
    setFilters,
    workoutLogs,
    openWorkoutDetail,
    openPlatformSessionDetail,
    startWorkout,
    startSessionQueue,
    saveCuratedSessionToLibrary,
    navigateTo,
    favoriteVideoIds,
    toggleFavoriteVideo,
    openAddToSessionSheet,
    openCreatorProfile,
    isFollowingCreator,
    toggleFollowCreator,
  } = useSomatra();

  const [liveVideos, setLiveVideos] = useState<FitnessVideo[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [savedSessionIds, setSavedSessionIds] = useState<Record<string, boolean>>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersMenuRef = useRef<HTMLDivElement | null>(null);

  const contentMode = filters.contentType ?? 'all';
  const activeCategory = filters.category ?? 'All';
  const activeDifficulty = filters.difficulty ?? 'All';
  const activeLengthRange: WorkoutLengthRange = filters.lengthRange ?? 'any';
  const activeEquipment = filters.equipment ?? 'All';
  const rawQuery = filters.query ?? '';
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const userId = session?.user?.id ?? 'guest';

  const hasActiveSecondaryFilters =
    contentMode !== 'all' ||
    activeDifficulty !== 'All' ||
    activeLengthRange !== 'any' ||
    activeEquipment !== 'All';

  const resetSecondaryFilters = useCallback(() => {
    setFilters((prev) => ({
      ...prev,
      contentType: 'all',
      difficulty: 'All',
      lengthRange: 'any',
      maxDurationMin: null,
      equipment: 'All',
    }));
  }, [setFilters]);

  useEffect(() => {
    if (!filtersOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (filtersMenuRef.current && target && !filtersMenuRef.current.contains(target)) {
        setFiltersOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFiltersOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filtersOpen]);

  const recentlyCompletedIds = useMemo(() => {
    const cutoff = Date.now() - 7 * 86_400_000;
    return new Set(
      workoutLogs
        .filter((l) => l.youtubeVideoId && Date.parse(l.completedAt) >= cutoff)
        .map((l) => l.youtubeVideoId as string)
    );
  }, [workoutLogs]);

  // Debounced 600ms live YouTube fetch with per-session memory cache
  useEffect(() => {
    let cancelled = false;
    const trimmed = rawQuery.trim();
    const effectiveQuery = trimmed || getDailyCategoryQuery(activeCategory, todayKey);

    const runFetch = async () => {
      if (!(await isYouTubeProxyAvailable())) {
        setUsingFallback(true);
        setLiveVideos([]);
        setNextPageToken(null);
        setStatusMessage(null);
        return;
      }

      const shortDurationParam =
        activeLengthRange === 'under_15' ||
        (typeof filters.maxDurationMin === 'number' &&
          filters.maxDurationMin > 0 &&
          filters.maxDurationMin <= 15)
          ? ('medium' as const)
          : undefined;

      const cached = getCachedYouTubeSearch(effectiveQuery, activeCategory, shortDurationParam);
      if (cached) {
        setUsingFallback(false);
        setLiveVideos(
          applyDailySeededShuffle(cached.videos, {
            userId,
            dateKey: todayKey,
            recentlyCompletedIds,
          })
        );
        setNextPageToken(cached.nextPageToken);
        setStatusMessage(null);
        return;
      }

      setLoading(true);
      setStatusMessage(null);
      try {
        const res = await searchYouTubeWorkouts(effectiveQuery, {
          maxResults: 50,
          category: activeCategory,
          maxDurationMin: shortDurationParam ? (filters.maxDurationMin ?? 15) : null,
          persistToCatalog: shouldAutoUpsertCategorySearch(rawQuery, activeCategory),
        });
        if (cancelled) return;

        if (res.videos.length > 0) {
          setCachedYouTubeSearch(effectiveQuery, activeCategory, res, shortDurationParam);
          setUsingFallback(false);
          const shuffled = applyDailySeededShuffle(res.videos, {
            userId,
            dateKey: todayKey,
            recentlyCompletedIds,
          });
          setLiveVideos(shuffled);
          setNextPageToken(res.nextPageToken);
          mergeVideos(res.videos);
        } else {
          setUsingFallback(true);
          setLiveVideos([]);
          setNextPageToken(null);
        }
      } catch (err) {
        if (cancelled) return;
        setUsingFallback(true);
        setLiveVideos([]);
        setNextPageToken(null);
        setStatusMessage(
          err instanceof Error
            ? `Showing starter catalog (${err.message})`
            : 'Showing starter catalog (YouTube API unavailable)'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const timer = globalThis.setTimeout(() => {
      void runFetch();
    }, 600);

    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [
    rawQuery,
    activeCategory,
    todayKey,
    userId,
    recentlyCompletedIds,
    mergeVideos,
    activeLengthRange === 'under_15' ||
      (filters.maxDurationMin !== null &&
        filters.maxDurationMin !== undefined &&
        filters.maxDurationMin <= 15),
  ]);

  const handleLoadMore = async () => {
    if (!nextPageToken || loadingMore) return;
    const trimmed = rawQuery.trim();
    const effectiveQuery = trimmed || getDailyCategoryQuery(activeCategory, todayKey);
    const shortDurationParam =
      activeLengthRange === 'under_15' ||
      (typeof filters.maxDurationMin === 'number' &&
        filters.maxDurationMin > 0 &&
        filters.maxDurationMin <= 15)
        ? ('medium' as const)
        : undefined;
    setLoadingMore(true);
    try {
      const res = await searchYouTubeWorkouts(effectiveQuery, {
        maxResults: 50,
        category: activeCategory,
        maxDurationMin: shortDurationParam ? (filters.maxDurationMin ?? 15) : null,
        pageToken: nextPageToken,
        persistToCatalog: shouldAutoUpsertCategorySearch(rawQuery, activeCategory),
      });
      const combined = deduplicateVideosByYoutubeId([...liveVideos, ...res.videos]);
      setLiveVideos(combined);
      setNextPageToken(res.nextPageToken);
      setCachedYouTubeSearch(
        effectiveQuery,
        activeCategory,
        {
          videos: combined,
          nextPageToken: res.nextPageToken,
        },
        shortDurationParam
      );
      if (res.videos.length > 0) {
        mergeVideos(res.videos);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not load more workouts.');
    } finally {
      setLoadingMore(false);
    }
  };

  const basePool = useMemo(
    () =>
      !usingFallback && liveVideos.length > 0
        ? liveVideos
        : applyDailySeededShuffle(videos.length > 0 ? videos : STARTER_YOUTUBE_CATALOG, {
            userId,
            dateKey: todayKey,
            recentlyCompletedIds,
          }),
    [usingFallback, liveVideos, videos, userId, todayKey, recentlyCompletedIds]
  );

  // Dynamically derive equipment filter options from real catalog & curated session data
  const equipmentOptions = useMemo(() => {
    const found = new Set<string>();
    let hasBodyweight = false;
    const allVideos = [...basePool, ...platformSessions.flatMap((s) => s.videos)];
    for (const v of allVideos) {
      if (v.equipment.length === 0) {
        hasBodyweight = true;
      } else {
        for (const rawTag of v.equipment) {
          const normalized = normalizeEquipmentTag(rawTag);
          if (normalized) found.add(normalized);
        }
      }
    }
    const ordered: Array<{ id: string; label: string }> = [
      { id: 'All', label: 'All Equipment' },
    ];
    if (hasBodyweight) {
      ordered.push({ id: 'Bodyweight', label: 'Bodyweight' });
    }
    for (const pref of PREFERRED_EQUIPMENT_ORDER) {
      if (pref !== 'Bodyweight' && found.has(pref)) {
        ordered.push({ id: pref, label: pref });
        found.delete(pref);
      }
    }
    for (const extra of Array.from(found).sort()) {
      ordered.push({ id: extra, label: extra });
    }
    return ordered;
  }, [basePool, platformSessions]);

  // Apply local secondary filters (difficulty, length, equipment) cleanly on top of live or starter results
  const displayedVideos = useMemo(() => {
    return filterWorkoutCatalog(basePool, {
      query: usingFallback ? rawQuery : '',
      category: usingFallback ? activeCategory : 'All',
      difficulty: activeDifficulty,
      maxDurationMin: filters.maxDurationMin,
      lengthRange: activeLengthRange,
      equipment: activeEquipment,
    });
  }, [
    basePool,
    usingFallback,
    rawQuery,
    activeCategory,
    activeDifficulty,
    filters.maxDurationMin,
    activeLengthRange,
    activeEquipment,
  ]);

  const matchingCuratedSessions = useMemo(
    () =>
      filterCuratedSessions(platformSessions, {
        query: rawQuery,
        category: activeCategory,
        difficulty: activeDifficulty,
        lengthRange: activeLengthRange,
        equipment: activeEquipment,
      }),
    [platformSessions, rawQuery, activeCategory, activeDifficulty, activeLengthRange, activeEquipment]
  );

  return (
    <div className="space-y-3.5">
      {/* Compact Header Row: Explore Workouts + Saved */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
          Explore Workouts
        </h1>

        <TactileButton
          type="button"
          onClick={() => navigateTo('17_playlists')}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-white/10"
        >
          <Bookmark className="h-4 w-4 shrink-0 text-white/80" />
          Saved
        </TactileButton>
      </div>

      {/* Search Bar + Full Filters Dropdown (Single Row) */}
      <div ref={filtersMenuRef} className="relative flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            autoFocus={autoFocusSearch}
            value={rawQuery}
            onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
            placeholder="Search workouts & sessions..."
            className="min-h-[44px] w-full rounded-2xl border border-white/10 bg-[#11141B] py-2.5 pl-10 pr-9 text-sm text-white placeholder:text-slate-500 focus:border-[#EF233C] focus:outline-none"
          />
          {loading && (
            <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#EF233C]" />
          )}
        </div>

        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-haspopup="dialog"
          aria-label="Filters"
          onClick={() => setFiltersOpen((prev) => !prev)}
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-2xl border px-3.5 py-2.5 text-sm font-medium transition ${
            filtersOpen || hasActiveSecondaryFilters
              ? 'border-[#EF233C]/50 bg-[#11141B] text-white'
              : 'border-white/10 bg-[#11141B] text-slate-200 hover:bg-white/10 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-slate-300" />
          <span>Filters</span>
          {hasActiveSecondaryFilters && (
            <span
              aria-label="Active filters indicator"
              className="h-2 w-2 shrink-0 rounded-full bg-[#EF233C]"
            />
          )}
        </button>

        {filtersOpen && (
          <div
            role="dialog"
            aria-label="Workout filters"
            className="absolute right-0 top-full z-40 mt-2 max-h-[75vh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-white/10 bg-[#11141B] p-4 shadow-2xl"
          >
            <div className="space-y-4">
              {/* 1. Type */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Type
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'sessions', label: 'Sessions' },
                    { id: 'videos', label: 'Workouts' },
                  ] as const).map((item) => {
                    const active = contentMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          setFilters((prev) => ({ ...prev, contentType: item.id }))
                        }
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'bg-[#EF233C] text-white'
                            : 'bg-white/[0.06] text-slate-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Difficulty */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Difficulty
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DIFFICULTIES.map((d) => {
                    const active = activeDifficulty === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setFilters((prev) => ({ ...prev, difficulty: d }))}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'bg-[#EF233C] text-white'
                            : 'bg-white/[0.06] text-slate-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {d === 'All' ? 'All Levels' : d}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Length */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Length
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {LENGTH_OPTIONS.map((opt) => {
                    const active = activeLengthRange === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            lengthRange: opt.id,
                            maxDurationMin: null,
                          }))
                        }
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'bg-[#EF233C] text-white'
                            : 'bg-white/[0.06] text-slate-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Equipment */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Equipment
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {equipmentOptions.map((eq) => {
                    const active = activeEquipment === eq.id;
                    return (
                      <button
                        key={eq.id}
                        type="button"
                        onClick={() => setFilters((prev) => ({ ...prev, equipment: eq.id }))}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'bg-[#EF233C] text-white'
                            : 'bg-white/[0.06] text-slate-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {eq.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {hasActiveSecondaryFilters && (
                <div className="border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={resetSecondaryFilters}
                    className="w-full rounded-xl bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
                  >
                    Reset filters
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Single Horizontally Scrollable Category Chip Row */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {CATEGORIES.map((cat) => {
          const active = activeCategory === cat;
          return (
            <TactileButton
              key={cat}
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, category: cat }))}
              className={`min-h-[40px] shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-white text-[#0A0C10]'
                  : 'bg-[#11141B] text-slate-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white'
              }`}
            >
              {cat}
            </TactileButton>
          );
        })}
      </div>

      {statusMessage && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          {statusMessage}
        </div>
      )}

      {/* Searchable Platform Curated Sessions Section */}
      {contentMode !== 'videos' && matchingCuratedSessions.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#EF233C]" />
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
              Curated Multi-Video Sessions
            </h2>
          </div>
          <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
            {matchingCuratedSessions.slice(0, contentMode === 'sessions' ? 24 : 3).map((item) => (
              <CuratedSessionCard
                key={item.id}
                sessionItem={item}
                onOpenDetail={() => openPlatformSessionDetail(item, '06_explore')}
                onPlay={() => startSessionQueue(item.videos, item.title, 0)}
                onSave={() => {
                  saveCuratedSessionToLibrary(item, false);
                  setSavedSessionIds((prev) => ({ ...prev, [item.id]: true }));
                }}
                justSaved={Boolean(savedSessionIds[item.id])}
              />
            ))}
          </div>
        </div>
      )}

      {contentMode === 'sessions' && matchingCuratedSessions.length === 0 && (
        <div className="rounded-3xl somatra-card p-10 text-center">
          <p className="text-sm font-bold text-white">No curated sessions match those filters.</p>
          {hasActiveSecondaryFilters && (
            <TactileButton
              type="button"
              onClick={resetSecondaryFilters}
              className="mt-3 min-h-[44px] rounded-xl bg-[#EF233C] px-4 py-2 text-xs font-bold text-white hover:bg-[#EF233C]/90"
            >
              Reset Filters
            </TactileButton>
          )}
        </div>
      )}

      {/* Individual YouTube Videos Grid */}
      {contentMode !== 'sessions' && (loading && liveVideos.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <ShimmerSkeleton key={i} className="h-64 w-full rounded-2xl" />
          ))}
        </div>
      ) : displayedVideos.length === 0 ? (
        <div className="rounded-3xl somatra-card p-10 text-center">
          <p className="text-sm font-bold text-white">No workouts match those exact filters.</p>
          <TactileButton
            type="button"
            onClick={() => {
              setFilters({
                query: '',
                category: 'All',
                contentType: 'all',
                difficulty: 'All',
                maxDurationMin: null,
                lengthRange: 'any',
                equipment: 'All',
                channelTitle: 'All',
              });
            }}
            className="mt-3 min-h-[44px] rounded-xl bg-[#EF233C] px-4 py-2 text-xs font-bold text-white hover:bg-[#EF233C]/90"
          >
            Reset All Filters
          </TactileButton>
        </div>
      ) : (
        <div className="space-y-3">
          {contentMode === 'all' && matchingCuratedSessions.length > 0 && (
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-300">
              Individual Workouts
            </h2>
          )}
          <StaggerList className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
            {displayedVideos.map((video) => (
              <StaggerItem key={video.id} className="h-full min-w-0">
                <WorkoutCatalogCard
                  video={video}
                  onSelect={openWorkoutDetail}
                  onQuickPlay={startWorkout}
                  isSaved={favoriteVideoIds.includes(video.youtubeVideoId)}
                  onToggleSave={toggleFavoriteVideo}
                  onAddToSession={openAddToSessionSheet}
                  onOpenCreator={openCreatorProfile}
                  isFollowing={isFollowingCreator(video.channelId)}
                  onToggleFollow={toggleFollowCreator}
                />
              </StaggerItem>
            ))}
          </StaggerList>

          {nextPageToken && !usingFallback && (
            <div className="flex justify-center pt-2">
              <TactileButton
                type="button"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-6 py-3 text-xs font-extrabold text-white ring-1 ring-white/15 hover:bg-white/16 disabled:opacity-50"
              >
                {loadingMore ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#EF233C]" />
                ) : (
                  <Plus className="h-4 w-4 text-[#EF233C]" />
                )}
                {loadingMore ? 'Loading More Workouts...' : 'Load More Workouts'}
              </TactileButton>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export const Screen06Explore: React.FC = () => <LiveWorkoutsView />;
export const Screen07Search: React.FC = () => <LiveWorkoutsView autoFocusSearch />;

/**
 * SCREEN 08: Workout Detail & Preview (Shared-element `layoutId` hero expansion)
 */
export const Screen08WorkoutDetail: React.FC = () => {
  const {
    selectedVideo,
    startWorkout,
    navigateTo,
    favoriteVideoIds,
    toggleFavoriteVideo,
    openAddToSessionSheet,
    openCreatorProfile,
    isFollowingCreator,
    toggleFollowCreator,
    vitalsTelemetry,
    activeWearableId,
    hasTelemetry,
  } = useSomatra();

  const isSaved = favoriteVideoIds.includes(selectedVideo.youtubeVideoId);
  const isFollowing = isFollowingCreator(selectedVideo.channelId);
  const wearable = WEARABLE_PROVIDERS_CATALOG[activeWearableId];
  const [checkedEquipment, setCheckedEquipment] = useState<Record<string, boolean>>({});

  const equipmentItems =
    selectedVideo.equipment.length > 0
      ? selectedVideo.equipment
      : ['Clear floor space (No equipment required)'];

  return (
    <motion.div
      layoutId={`workout-card-${selectedVideo.id}`}
      transition={SOMATRA_SPRING}
      className="mx-auto max-w-4xl space-y-6"
    >
      <div className="flex items-center justify-between gap-2">
        <TactileButton
          type="button"
          onClick={() => navigateTo('06_explore')}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Back</span>
        </TactileButton>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <TactileButton
            type="button"
            onClick={() => openAddToSessionSheet(selectedVideo)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-[#00D9F5] hover:text-white"
          >
            <ListPlus className="h-3.5 w-3.5 shrink-0" />
            <span>Add to Session</span>
          </TactileButton>
          <TactileButton
            type="button"
            onClick={() => toggleFavoriteVideo(selectedVideo.youtubeVideoId, selectedVideo)}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl px-3 py-2 text-xs font-bold ${
              isSaved
                ? 'bg-[#00F5A0]/15 text-[#00F5A0] ring-1 ring-[#00F5A0]/40'
                : 'somatra-card text-slate-300 hover:text-white'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5 shrink-0" fill={isSaved ? 'currentColor' : 'none'} />
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </TactileButton>
        </div>
      </div>

      {/* Hero Thumbnail */}
      <div className="relative overflow-hidden rounded-3xl somatra-card">
        <div className="relative aspect-video max-h-[380px] w-full overflow-hidden">
          <motion.img
            layoutId={`workout-thumb-${selectedVideo.id}`}
            src={selectedVideo.thumbnailUrl}
            alt={selectedVideo.title}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#07090E] via-[#07090E]/35 to-transparent" />
        </div>

        <div className="relative flex flex-col justify-between gap-4 p-4 sm:absolute sm:inset-x-5 sm:bottom-5 sm:flex-row sm:items-end sm:p-0">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full grad-activity px-3 py-1 text-[11px] font-extrabold uppercase text-[#07090E]">
                {selectedVideo.category}
              </span>
              <button
                type="button"
                onClick={() => openCreatorProfile(selectedVideo.channelId, selectedVideo.channelTitle)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md hover:text-[#00D9F5]"
              >
                <Youtube className="h-3.5 w-3.5 text-rose-500" />
                <span className="max-w-[160px] truncate">{selectedVideo.channelTitle}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  toggleFollowCreator({
                    channelId: selectedVideo.channelId,
                    channelTitle: selectedVideo.channelTitle,
                    thumbnailUrl: selectedVideo.thumbnailUrl,
                  })
                }
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold backdrop-blur-md ${
                  isFollowing
                    ? 'bg-[#00F5A0]/20 text-[#00F5A0] ring-1 ring-[#00F5A0]/40'
                    : 'bg-black/70 text-slate-200 hover:bg-black/90'
                }`}
              >
                {isFollowing ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
                {isFollowing ? 'Following' : 'Follow'}
              </button>
            </div>
            <h1 className="text-xl font-extrabold text-white sm:text-3xl">
              {selectedVideo.title}
            </h1>
          </div>

          <TactileButton
            type="button"
            onClick={() => startWorkout(selectedVideo)}
            className="inline-flex min-h-[48px] w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl grad-activity px-6 py-3.5 text-sm font-extrabold text-[#07090E] shadow-xl shadow-[#00F5A0]/25 sm:w-auto"
          >
            <Play className="h-4 w-4 shrink-0 fill-current" />
            <span>Play</span>
          </TactileButton>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl somatra-card p-4">
          <Clock className="h-4 w-4 text-[#00D9F5]" />
          <p className="mt-1.5 font-mono-telemetry text-lg font-extrabold text-white">
            {formatDurationLabel(selectedVideo.durationSec)}
          </p>
          <p className="text-[11px] text-slate-400">Duration</p>
        </div>
        <div className="rounded-2xl somatra-card p-4">
          <Flame className="h-4 w-4 text-amber-400" />
          <p className="mt-1.5 font-mono-telemetry text-lg font-extrabold text-white">
            ~{selectedVideo.estimatedCalories} kcal
          </p>
          <p className="text-[11px] text-slate-400">Estimated Burn</p>
        </div>
        <div className="rounded-2xl somatra-card p-4">
          <Dumbbell className="h-4 w-4 text-[#00F5A0]" />
          <p className="mt-1.5 text-lg font-extrabold text-white">{selectedVideo.difficulty}</p>
          <p className="text-[11px] text-slate-400">Intensity Tier</p>
        </div>
        <div className="rounded-2xl somatra-card p-4">
          <HeartPulse className="h-4 w-4 text-rose-400" />
          <p className="mt-1.5 text-sm font-extrabold text-white">
            {hasTelemetry ? wearable.shortName : 'No Wearable'}
          </p>
          <p className="text-[11px] text-slate-400">
            {hasTelemetry ? `Readiness ${vitalsTelemetry?.readinessScore ?? '—'}%` : 'Timer & kcal active'}
          </p>
        </div>
      </div>

      {/* Description, Equipment Checklist & Muscle Focus */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-2xl somatra-card p-5">
          <h3 className="text-sm font-bold text-white">Equipment Checklist</h3>
          <div className="space-y-2">
            {equipmentItems.map((item) => {
              const checked = checkedEquipment[item] ?? true;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() =>
                    setCheckedEquipment((prev) => ({ ...prev, [item]: !checked }))
                  }
                  className="flex w-full items-center justify-between rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-left text-xs font-semibold text-slate-200"
                >
                  <span>{item}</span>
                  <CheckCircle2
                    className={`h-4 w-4 ${checked ? 'text-[#00F5A0]' : 'text-slate-600'}`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 rounded-2xl somatra-card p-5">
          <h3 className="text-sm font-bold text-white">Muscle Focus &amp; Protocol</h3>
          <p className="text-xs leading-relaxed text-slate-400">{selectedVideo.description}</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {selectedVideo.muscleFocus.map((m) => (
              <span
                key={m}
                className="rounded-full bg-[#00F5A0]/12 px-3 py-1 text-[11px] font-bold text-[#00F5A0]"
              >
                {m}
              </span>
            ))}
            {selectedVideo.tags.map((t) => (
              <span
                key={t}
                className="rounded-full bg-white/8 px-3 py-1 text-[11px] font-semibold text-slate-300"
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>
    </motion.div>
  );
};

/**
 * SCREEN 25: Creator Profile View (20-Day Supabase Cache + Quota-Efficient Uploads Playlist Fetch)
 */
export const Screen25CreatorProfile: React.FC = () => {
  const {
    activeCreator,
    videos,
    mergeVideos,
    navigateTo,
    openWorkoutDetail,
    startWorkout,
    favoriteVideoIds,
    toggleFavoriteVideo,
    openAddToSessionSheet,
    openCreatorProfile,
    isFollowingCreator,
    toggleFollowCreator,
  } = useSomatra();

  const creator = activeCreator ?? {
    channelId: videos[0]?.channelId ?? 'UCpis3RcTw6t47XO0R_KY4WQ',
    channelTitle: videos[0]?.channelTitle ?? 'Caroline Girvan',
  };

  const [cacheEntry, setCacheEntry] = useState<CreatorCacheEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const isFollowing = isFollowingCreator(creator.channelId);

  const fetchProfile = useCallback(
    async (opts?: { forceRefresh?: boolean; pageToken?: string }) => {
      if (opts?.pageToken) {
        setLoadingMore(true);
      } else if (opts?.forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const result = await loadCreatorProfileVideos(creator.channelId, creator.channelTitle, {
          forceRefresh: opts?.forceRefresh,
          pageToken: opts?.pageToken,
          existingVideos: cacheEntry?.videos ?? [],
          knownCatalogVideos: videos,
        });
        setCacheEntry(result);
        if (result.videos.length > 0) {
          mergeVideos(result.videos);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [creator.channelId, creator.channelTitle, cacheEntry?.videos, videos, mergeVideos]
  );

  useEffect(() => {
    void fetchProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creator.channelId, creator.channelTitle]);

  const syncedAgeLabel = useMemo(() => {
    if (!cacheEntry?.syncedAt) return null;
    const diffMs = Math.max(0, Date.now() - Date.parse(cacheEntry.syncedAt));
    const days = Math.floor(diffMs / 86_400_000);
    const hours = Math.floor(diffMs / 3_600_000);
    if (days >= 1) return `Synced ${days}d ago (${CREATOR_CACHE_TTL_DAYS}d cache)`;
    if (hours >= 1) return `Synced ${hours}h ago (${CREATOR_CACHE_TTL_DAYS}d cache)`;
    return `Synced just now (${CREATOR_CACHE_TTL_DAYS}d cache)`;
  }, [cacheEntry?.syncedAt]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <TactileButton
          type="button"
          onClick={() => navigateTo('06_explore')}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Back</span>
        </TactileButton>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <TactileButton
            type="button"
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => void fetchProfile({ forceRefresh: true })}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-white/8 px-3 py-2 text-xs font-bold text-slate-200 ring-1 ring-white/10 hover:bg-white/14 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 text-[#00D9F5] ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </TactileButton>

          <TactileButton
            type="button"
            onClick={() =>
              toggleFollowCreator({
                channelId: creator.channelId,
                channelTitle: creator.channelTitle,
                thumbnailUrl: cacheEntry?.thumbnailUrl ?? undefined,
              })
            }
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl px-3.5 py-2 text-xs font-extrabold ${
              isFollowing
                ? 'bg-[#00F5A0]/15 text-[#00F5A0] ring-1 ring-[#00F5A0]/40'
                : 'grad-activity text-[#07090E]'
            }`}
          >
            {isFollowing ? <UserCheck className="h-3.5 w-3.5 shrink-0" /> : <UserPlus className="h-3.5 w-3.5 shrink-0" />}
            <span>{isFollowing ? 'Following' : 'Follow'}</span>
          </TactileButton>
        </div>
      </div>

      {/* Creator Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl somatra-card p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30">
            <Youtube className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white">{creator.channelTitle}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-mono-telemetry text-slate-300">
                {cacheEntry?.videos.length ?? 0} workouts loaded
              </span>
              {syncedAgeLabel && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#00F5A0]">
                    <Layers className="h-3 w-3" />
                    {cacheEntry?.source === 'supabase_cache' || cacheEntry?.source === 'local_cache'
                      ? `0-Quota Cache · ${syncedAgeLabel}`
                      : syncedAgeLabel}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Creator Workouts Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <ShimmerSkeleton key={idx} className="h-64 w-full rounded-2xl" />
          ))}
        </div>
      ) : !cacheEntry || cacheEntry.videos.length === 0 ? (
        <div className="rounded-3xl somatra-card p-10 text-center">
          <p className="text-sm font-bold text-white">No embeddable uploads found for this creator.</p>
          <p className="mt-1 text-xs text-slate-400">
            Tap Refresh or sign in to sync live creator uploads.
          </p>
        </div>
      ) : (
        <>
          <StaggerList className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
            {cacheEntry.videos.map((video) => (
              <StaggerItem key={video.id} className="h-full min-w-0">
                <WorkoutCatalogCard
                  video={video}
                  onSelect={openWorkoutDetail}
                  onQuickPlay={startWorkout}
                  isSaved={favoriteVideoIds.includes(video.youtubeVideoId)}
                  onToggleSave={toggleFavoriteVideo}
                  onAddToSession={openAddToSessionSheet}
                  onOpenCreator={openCreatorProfile}
                  isFollowing={isFollowing}
                  onToggleFollow={toggleFollowCreator}
                  hideCreatorFollow
                />
              </StaggerItem>
            ))}
          </StaggerList>

          {cacheEntry.nextPageToken && (
            <div className="flex justify-center pt-2">
              <TactileButton
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchProfile({ pageToken: cacheEntry.nextPageToken ?? undefined })}
                className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-6 py-3 text-xs font-extrabold text-white ring-1 ring-white/15 hover:bg-white/16 disabled:opacity-50"
              >
                {loadingMore ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#00F5A0]" />
                ) : (
                  <Plus className="h-4 w-4 text-[#00F5A0]" />
                )}
                {loadingMore ? 'Loading More Uploads...' : 'Load More Creator Workouts'}
              </TactileButton>
            </div>
          )}
        </>
      )}
    </div>
  );
};

/**
 * SCREEN 26: Session Detail Page (Platform Curated Read-Only vs. User-Owned Nested Edit)
 */
export const Screen26SessionDetail: React.FC = () => {
  const {
    activeSessionDetail,
    sessionDetailReturnScreen,
    sessionDetailEditOnOpen,
    setSessionDetailEditOnOpen,
    todayPlatformSessions,
    playlists,
    videos,
    navigateTo,
    startSessionQueue,
    startWorkout,
    openWorkoutDetail,
    openCreatorProfile,
    saveCuratedSessionToLibrary,
    duplicatePlatformSessionToUser,
    updatePlaylist,
    deletePlaylist,
    addVideoToPlaylist,
    removeVideoFromPlaylist,
    reorderPlaylistVideo,
  } = useSomatra();

  const [isEditMode, setIsEditMode] = useState(sessionDetailEditOnOpen);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [videoPickerQuery, setVideoPickerQuery] = useState('');
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [savedPlatform, setSavedPlatform] = useState(false);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);

  const fallbackPlatform = todayPlatformSessions[0];
  const target =
    activeSessionDetail ??
    (fallbackPlatform
      ? { kind: 'platform' as const, session: fallbackPlatform }
      : playlists[0]
        ? { kind: 'user' as const, playlistId: playlists[0].id }
        : null);

  const userPlaylist =
    target?.kind === 'user'
      ? playlists.find((p) => p.id === target.playlistId) ?? playlists[0] ?? null
      : null;

  useEffect(() => {
    setSavedPlatform(false);
    setDuplicateConfirmOpen(false);
    setShowAddPicker(false);
    setVideoPickerQuery('');
    if (target?.kind === 'user' && userPlaylist) {
      setEditName(userPlaylist.name);
      setEditDesc(userPlaylist.description);
      if (sessionDetailEditOnOpen) {
        setIsEditMode(true);
        setSessionDetailEditOnOpen(false);
      } else {
        setIsEditMode(false);
      }
    } else {
      setIsEditMode(false);
    }
  }, [target?.kind, userPlaylist?.id, sessionDetailEditOnOpen, setSessionDetailEditOnOpen]);

  if (!target) {
    return (
      <div className="rounded-3xl somatra-card p-10 text-center">
        <p className="text-sm font-bold text-white">No session selected.</p>
        <TactileButton
          type="button"
          onClick={() => navigateTo('05_home')}
          className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl grad-activity px-3.5 py-2 text-xs font-extrabold text-[#07090E]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Back</span>
        </TactileButton>
      </div>
    );
  }

  // ---- PLATFORM CURATED SESSION (READ-ONLY) ----
  if (target.kind === 'platform') {
    const curated = target.session;
    const lead = curated.videos[0];
    const trimmedCuratedTitle = curated.title.trim();
    const customCopyTitle = /\(Custom\)$/i.test(trimmedCuratedTitle)
      ? trimmedCuratedTitle
      : `${trimmedCuratedTitle} (Custom)`;

    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between gap-2">
          <TactileButton
            type="button"
            onClick={() => navigateTo(sessionDetailReturnScreen)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Back</span>
          </TactileButton>

          <span className="inline-flex min-w-0 items-center gap-1.5 truncate rounded-full border border-white/12 bg-white/[0.05] px-3 py-1.5 text-[11px] font-bold text-slate-300">
            <Lock className="h-3 w-3 shrink-0 text-[#00D9F5]" />
            <span className="truncate">Platform Curated · Read-Only</span>
          </span>
        </div>

        {/* Hero Banner */}
        <div className="relative overflow-hidden rounded-3xl somatra-card">
          {lead && (
            <div className="relative h-56 w-full sm:h-72">
              <img
                src={lead.thumbnailUrl}
                alt={curated.title}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#07090E] via-[#07090E]/55 to-black/25" />
            </div>
          )}

          <div className="relative -mt-24 space-y-4 p-5 sm:p-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full grad-activity px-3 py-1 text-[11px] font-extrabold uppercase text-[#07090E]">
                {curated.category}
              </span>
              <span
                className={`rounded-full px-3 py-1 text-[11px] font-bold ${getDifficultyBadgeClasses(
                  curated.difficulty
                )}`}
              >
                {curated.difficulty}
              </span>
              <span className="rounded-full bg-black/65 px-3 py-1 font-mono-telemetry text-[11px] font-bold text-slate-200 ring-1 ring-white/12">
                {curated.videos.length} Videos · {formatDurationLabel(curated.totalDurationSec)}
              </span>
              <span className="rounded-full bg-black/65 px-3 py-1 font-mono-telemetry text-[11px] font-bold text-amber-300 ring-1 ring-white/12">
                ~{curated.totalEstimatedCalories} kcal
              </span>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#00D9F5]">
                {curated.subtitle} · {formatCuratedDateLabel(curated.dateKey)}
              </p>
              <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">
                {curated.title}
              </h1>
              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
                {curated.description}
              </p>
            </div>

            {/* Platform Session Actions: Play, Save, Duplicate */}
            <div className="flex items-center gap-2 pt-1">
              <TactileButton
                type="button"
                onClick={() => startSessionQueue(curated.videos, curated.title, 0)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl grad-activity px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#07090E] shadow-lg shadow-[#00F5A0]/20 sm:flex-none sm:px-5"
              >
                <Play className="h-4 w-4 shrink-0 fill-current" />
                <span>Play</span>
              </TactileButton>

              <TactileButton
                type="button"
                onClick={() => {
                  saveCuratedSessionToLibrary(curated, false);
                  setSavedPlatform(true);
                }}
                className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-4 py-2.5 text-xs font-bold transition ${
                  savedPlatform
                    ? 'bg-[#00F5A0]/20 text-[#00F5A0] ring-1 ring-[#00F5A0]/40'
                    : 'bg-white/8 text-white ring-1 ring-white/12 hover:bg-white/14'
                }`}
              >
                {savedPlatform ? (
                  <Check className="h-4 w-4 shrink-0" />
                ) : (
                  <Bookmark className="h-4 w-4 shrink-0" />
                )}
                <span>{savedPlatform ? 'Saved' : 'Save'}</span>
              </TactileButton>

              <TactileButton
                type="button"
                onClick={() => setDuplicateConfirmOpen(true)}
                aria-label="Duplicate & Customize"
                title="Duplicate & Customize"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#00D9F5]/15 text-[#00D9F5] ring-1 ring-[#00D9F5]/35 transition hover:bg-[#00D9F5]/25"
              >
                <CopyPlus className="h-4 w-4 shrink-0" />
              </TactileButton>
            </div>
          </div>
        </div>

        {/* Duplicate & Customize Confirmation Modal */}
        <GlassBottomSheet
          open={duplicateConfirmOpen}
          onClose={() => setDuplicateConfirmOpen(false)}
          title="Duplicate & Customize Session"
          subtitle="Create an editable personal copy of this curated session in your library so you can add, remove, or reorder workouts."
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                New Session Name
              </p>
              <p className="mt-1 text-sm font-extrabold text-white">
                {customCopyTitle}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <TactileButton
                type="button"
                onClick={() => setDuplicateConfirmOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-xl bg-white/8 px-4 py-2.5 text-xs font-bold text-slate-200 ring-1 ring-white/12 transition hover:bg-white/14"
              >
                Cancel
              </TactileButton>
              <TactileButton
                type="button"
                onClick={() => {
                  setDuplicateConfirmOpen(false);
                  duplicatePlatformSessionToUser(curated, true);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl grad-activity px-4 py-2.5 text-xs font-extrabold text-[#07090E] shadow-lg shadow-[#00F5A0]/20"
              >
                <CopyPlus className="h-3.5 w-3.5 shrink-0" />
                <span>Create Copy</span>
              </TactileButton>
            </div>
          </div>
        </GlassBottomSheet>

        {/* Ordered Videos Breakdown */}
        <div className="space-y-3">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-300">
            Session Sequence ({curated.videos.length} Videos)
          </h2>
          <div className="space-y-2.5">
            {curated.videos.map((v, idx) => (
              <div
                key={`${curated.id}-${v.youtubeVideoId}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl somatra-card p-3.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#00F5A0]/15 font-mono-telemetry text-xs font-extrabold text-[#00F5A0]">
                    {idx + 1}
                  </span>
                  <div
                    onClick={() => openWorkoutDetail(v)}
                    className="aspect-video w-20 shrink-0 cursor-pointer overflow-hidden rounded-xl bg-slate-900 sm:w-28"
                  >
                    <img
                      src={v.thumbnailUrl}
                      alt={v.title}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="shrink-0 text-[10px] font-bold uppercase text-[#00F5A0]">
                        {v.category}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${getDifficultyBadgeClasses(
                          v.difficulty
                        )}`}
                      >
                        {v.difficulty}
                      </span>
                      <span className="shrink-0 font-mono-telemetry text-[10px] text-slate-400">
                        {formatDurationLabel(v.durationSec)}
                      </span>
                    </div>
                    <p
                      onClick={() => openWorkoutDetail(v)}
                      className="mt-0.5 cursor-pointer truncate text-sm font-bold text-white hover:text-[#00F5A0]"
                    >
                      {v.title}
                    </p>
                    <button
                      type="button"
                      onClick={() => openCreatorProfile(v.channelId, v.channelTitle)}
                      className="max-w-full truncate text-left text-xs font-semibold text-[#00D9F5] hover:underline"
                    >
                      {v.channelTitle}
                    </button>
                  </div>
                </div>

                <TactileButton
                  type="button"
                  onClick={() => startSessionQueue(curated.videos, curated.title, idx)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/8 px-3.5 py-2 text-xs font-bold text-white hover:bg-[#00F5A0] hover:text-[#07090E]"
                >
                  <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
                  Start Here
                </TactileButton>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ---- USER-CREATED SESSION (NESTED EDIT INSIDE SESSION DETAIL PAGE) ----
  if (!userPlaylist) {
    return (
      <div className="rounded-3xl somatra-card p-10 text-center">
        <p className="text-sm font-bold text-white">This custom session could not be found.</p>
        <TactileButton
          type="button"
          onClick={() => navigateTo('17_playlists')}
          className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl grad-activity px-3.5 py-2 text-xs font-extrabold text-[#07090E]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Back</span>
        </TactileButton>
      </div>
    );
  }

  const playlistVideos = userPlaylist.youtubeVideoIds
    .map((ytId) => videos.find((v) => v.youtubeVideoId === ytId))
    .filter((v): v is FitnessVideo => Boolean(v));

  const totalDurationSec = playlistVideos.reduce((acc, v) => acc + v.durationSec, 0);
  const totalCalories = playlistVideos.reduce((acc, v) => acc + v.estimatedCalories, 0);

  const pickerCandidates = videos
    .filter((v) => !userPlaylist.youtubeVideoIds.includes(v.youtubeVideoId))
    .filter((v) => {
      const q = videoPickerQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.channelTitle.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q)
      );
    })
    .slice(0, 25);

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) return;
    updatePlaylist(userPlaylist.id, { name: editName, description: editDesc });
    setIsEditMode(false);
    setShowAddPicker(false);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-2">
        <TactileButton
          type="button"
          onClick={() => navigateTo(sessionDetailReturnScreen)}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Back</span>
        </TactileButton>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <TactileButton
            type="button"
            onClick={() => {
              if (isEditMode) {
                setIsEditMode(false);
                setShowAddPicker(false);
              } else {
                setEditName(userPlaylist.name);
                setEditDesc(userPlaylist.description);
                setIsEditMode(true);
              }
            }}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl px-3.5 py-2 text-xs font-extrabold transition ${
              isEditMode
                ? 'bg-[#00F5A0]/20 text-[#00F5A0] ring-1 ring-[#00F5A0]/40'
                : 'bg-white/8 text-white ring-1 ring-white/12 hover:bg-white/14'
            }`}
          >
            {isEditMode ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Edit3 className="h-3.5 w-3.5 shrink-0" />}
            <span>{isEditMode ? 'Done' : 'Edit Session'}</span>
          </TactileButton>

          {isEditMode && !userPlaylist.isFavorites && (
            <TactileButton
              type="button"
              onClick={() => {
                deletePlaylist(userPlaylist.id);
                navigateTo('17_playlists');
              }}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-rose-500/18 px-3 py-2 text-xs font-bold text-rose-300 ring-1 ring-rose-500/35 hover:bg-rose-500/28"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Delete</span>
            </TactileButton>
          )}
        </div>
      </div>

      {/* Header / Inline Rename Card */}
      <div className="rounded-3xl somatra-card p-6">
        {isEditMode ? (
          <form onSubmit={handleSaveMeta} className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#00D9F5]">
              Editing Your Custom Session
            </p>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              placeholder="Session name..."
              className="w-full rounded-xl border border-[#00F5A0]/50 bg-[#07090E] px-3.5 py-2.5 text-base font-bold text-white focus:outline-none"
            />
            <input
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Optional description..."
              className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2 text-xs text-slate-200 focus:border-[#00F5A0] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <TactileButton
                type="submit"
                className="rounded-xl grad-activity px-4 py-2 text-xs font-extrabold text-[#07090E]"
              >
                Save Name &amp; Details
              </TactileButton>
              <TactileButton
                type="button"
                onClick={() => setShowAddPicker((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00D9F5]/15 px-3.5 py-2 text-xs font-bold text-[#00D9F5] ring-1 ring-[#00D9F5]/35"
              >
                <Plus className="h-3.5 w-3.5" />
                {showAddPicker ? 'Hide Video Picker' : 'Add Videos'}
              </TactileButton>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F5A0]">
                {userPlaylist.isFavorites ? 'Saved Favorites' : 'Your Custom Session'}
              </span>
              <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">
                {userPlaylist.name}
              </h1>
              {userPlaylist.description && (
                <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-sm">
                  {userPlaylist.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3 font-mono-telemetry text-xs font-bold text-slate-300">
                <span>
                  {playlistVideos.length} {playlistVideos.length === 1 ? 'video' : 'videos'}
                </span>
                <span>•</span>
                <span className="text-[#00D9F5]">{formatDurationLabel(totalDurationSec)}</span>
                <span>•</span>
                <span className="text-amber-300">~{totalCalories} kcal</span>
              </div>
            </div>

            {playlistVideos.length > 0 && (
              <TactileButton
                type="button"
                onClick={() => startSessionQueue(playlistVideos, userPlaylist.name, 0)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl grad-activity px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#07090E] shadow-lg shadow-[#00F5A0]/20"
              >
                <Play className="h-4 w-4 shrink-0 fill-current" />
                <span>Play</span>
              </TactileButton>
            )}
          </div>
        )}

        {/* Nested Add Video Picker (visible in Edit Mode) */}
        {isEditMode && showAddPicker && (
          <div className="mt-4 space-y-2.5 border-t border-white/10 pt-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={videoPickerQuery}
                onChange={(e) => setVideoPickerQuery(e.target.value)}
                placeholder="Search catalog to add a workout..."
                className="w-full rounded-xl border border-white/10 bg-[#07090E] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
              />
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {pickerCandidates.map((v) => (
                <div
                  key={v.youtubeVideoId}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{v.title}</p>
                    <p className="text-[10px] text-slate-400">
                      {v.channelTitle} · {v.category} · {formatDurationLabel(v.durationSec)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addVideoToPlaylist(userPlaylist.id, v)}
                    className="shrink-0 rounded-lg bg-[#00F5A0]/15 px-2.5 py-1 text-[11px] font-bold text-[#00F5A0] hover:bg-[#00F5A0] hover:text-[#07090E]"
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Ordered Videos List (Reorder / Remove visible in Edit Mode) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-300">
            Workouts in This Session
          </h2>
          {isEditMode && (
            <span className="text-[11px] text-[#00D9F5]">
              Use arrows to reorder or × to remove
            </span>
          )}
        </div>

        {playlistVideos.length === 0 ? (
          <div className="rounded-2xl somatra-card p-8 text-center text-xs text-slate-400">
            No videos in this session yet. Tap &ldquo;Edit Session&rdquo; → &ldquo;Add Videos&rdquo;
            or use &ldquo;+ Session&rdquo; on any workout card.
          </div>
        ) : (
          <div className="space-y-2.5">
            {playlistVideos.map((v, idx) => (
              <div
                key={`${userPlaylist.id}-${v.youtubeVideoId}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl somatra-card p-3.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/8 font-mono-telemetry text-xs font-extrabold text-[#00F5A0]">
                    {idx + 1}
                  </span>
                  <div
                    onClick={() => openWorkoutDetail(v)}
                    className="aspect-video w-24 shrink-0 cursor-pointer overflow-hidden rounded-xl bg-slate-900"
                  >
                    <img
                      src={v.thumbnailUrl}
                      alt={v.title}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="shrink-0 text-[10px] font-bold uppercase text-[#00F5A0]">
                        {v.category}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${getDifficultyBadgeClasses(
                          v.difficulty
                        )}`}
                      >
                        {v.difficulty}
                      </span>
                      <span className="shrink-0 font-mono-telemetry text-[10px] text-slate-400">
                        {formatDurationLabel(v.durationSec)}
                      </span>
                    </div>
                    <p
                      onClick={() => openWorkoutDetail(v)}
                      className="cursor-pointer truncate text-sm font-bold text-white hover:text-[#00F5A0]"
                    >
                      {v.title}
                    </p>
                    <button
                      type="button"
                      onClick={() => openCreatorProfile(v.channelId, v.channelTitle)}
                      className="max-w-full truncate text-left text-xs text-[#00D9F5] hover:underline"
                    >
                      {v.channelTitle}
                    </button>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {isEditMode ? (
                    <>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => reorderPlaylistVideo(userPlaylist.id, idx, idx - 1)}
                        aria-label="Move video up"
                        className="rounded-lg bg-white/8 p-2 text-slate-200 hover:bg-white/15 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === playlistVideos.length - 1}
                        onClick={() => reorderPlaylistVideo(userPlaylist.id, idx, idx + 1)}
                        aria-label="Move video down"
                        className="rounded-lg bg-white/8 p-2 text-slate-200 hover:bg-white/15 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeVideoFromPlaylist(userPlaylist.id, v.youtubeVideoId)}
                        aria-label="Remove video from session"
                        className="rounded-lg bg-rose-500/15 p-2 text-rose-300 hover:bg-rose-500/25"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <TactileButton
                      type="button"
                      onClick={() =>
                        playlistVideos.length > 1
                          ? startSessionQueue(playlistVideos, userPlaylist.name, idx)
                          : startWorkout(v)
                      }
                      className="inline-flex items-center gap-1 rounded-xl grad-activity px-3.5 py-2 text-xs font-extrabold text-[#07090E]"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Play
                    </TactileButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
