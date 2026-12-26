import React, { useMemo, useState } from 'react';
import {
  Activity,
  ChevronRight,
  Clock,
  Crown,
  Dumbbell,
  Layers,
  Lock,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Sunrise,
  Watch,
  Zap,
} from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import {
  buildCatalogCandidates,
  resolveDailyBriefGateState,
  type DailyBriefRecommendedWorkout,
  type ReadinessTier,
} from '../../services/dailyBrief';
import { getLocalDateKey, STARTER_YOUTUBE_CATALOG } from '../../services/youtubeCatalog';
import { ShimmerSkeleton, TactileButton } from '../motion/MotionPrimitives';
import { LogSleepSheet } from '../shared/LogSleepSheet';

const TIER_META: Record<
  ReadinessTier,
  {
    label: string;
    badgeClass: string;
    borderAccent: string;
    glowBg: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  push: {
    label: 'Push Ready',
    badgeClass: 'bg-[#00F5A0]/14 text-[#00F5A0] ring-1 ring-[#00F5A0]/35',
    borderAccent: 'border-[#00F5A0]/20',
    glowBg: 'from-[#00F5A0]/[0.06] via-transparent to-transparent',
    icon: Zap,
  },
  moderate: {
    label: 'Moderate Build',
    badgeClass: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/35',
    borderAccent: 'border-amber-400/20',
    glowBg: 'from-amber-500/[0.06] via-transparent to-transparent',
    icon: Activity,
  },
  recovery: {
    label: 'Recovery Focus',
    badgeClass: 'bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/35',
    borderAccent: 'border-violet-400/20',
    glowBg: 'from-violet-500/[0.07] via-transparent to-transparent',
    icon: Moon,
  },
};

export const MorningReadinessBriefCard: React.FC = () => {
  const {
    isDemoMode,
    isPro,
    openProPaywall,
    morningBriefPreferences,
    todayDailyBrief,
    isDailyBriefLoading,
    hasTodaySleepData,
    manualSleepLogs,
    saveManualSleepLog,
    healthConnectAvailable,
    healthConnectSyncing,
    syncHealthConnect,
    videos,
    videoTagsMap,
    todayPlatformSessions,
    platformSessions,
    openWorkoutDetail,
    openPlatformSessionDetail,
    navigateTo,
  } = useSomatra();

  const [logSleepOpen, setLogSleepOpen] = useState(false);
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const gateState = resolveDailyBriefGateState({
    isPro,
    enabled: morningBriefPreferences.enabled,
    hasTodaySleepData,
    hasBrief: Boolean(todayDailyBrief),
  });

  const candidateMetaMap = useMemo(() => {
    const candidates = buildCatalogCandidates(videos, todayPlatformSessions, 12, videoTagsMap);
    const map = new Map<
      string,
      { category: string; durationMin: number; difficulty: string }
    >();
    for (const c of candidates) {
      map.set(c.id, {
        category: c.category,
        durationMin: c.durationMin,
        difficulty: c.difficulty,
      });
    }
    return map;
  }, [videos, todayPlatformSessions, videoTagsMap]);

  const handleOpenRecommendation = (rec: DailyBriefRecommendedWorkout) => {
    if (rec.type === 'session') {
      const matchedSession =
        todayPlatformSessions.find((s) => s.id === rec.id) ??
        platformSessions.find((s) => s.id === rec.id);
      if (matchedSession) {
        openPlatformSessionDetail(matchedSession, '05_home');
        return;
      }
    }

    const matchedVideo =
      videos.find((v) => v.id === rec.id || v.youtubeVideoId === rec.id) ??
      STARTER_YOUTUBE_CATALOG.find((v) => v.id === rec.id || v.youtubeVideoId === rec.id);
    if (matchedVideo) {
      openWorkoutDetail(matchedVideo);
      return;
    }

    const anySession =
      todayPlatformSessions.find((s) => s.id === rec.id) ??
      platformSessions.find((s) => s.id === rec.id);
    if (anySession) {
      openPlatformSessionDetail(anySession, '05_home');
    }
  };

  // Locked Pro preview card for free users (never calls `daily-brief` Edge Function)
  if (gateState === 'locked_pro') {
    return (
      <section
        aria-label="Morning Readiness Brief locked for Pro"
        className="relative w-full min-w-0 max-w-full overflow-hidden rounded-3xl somatra-card border border-[#EF233C]/25 p-4 sm:p-6 space-y-4"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#EF233C]/[0.10] via-transparent to-transparent"
        />

        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#EF233C]/15 text-[#EF233C] ring-1 ring-[#EF233C]/35">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-slate-200">
              Morning Readiness Brief
            </p>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EF233C]/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#EF233C] ring-1 ring-[#EF233C]/35">
            <Crown className="h-3 w-3 shrink-0" />
            PRO
          </span>
        </div>

        <div className="relative space-y-1.5">
          <h2 className="text-base font-extrabold leading-snug text-white sm:text-lg">
            Daily AI Coaching Built From Your Sleep &amp; Training
          </h2>
          <p className="text-xs leading-relaxed text-slate-300 sm:text-[13px]">
            Unlock your once-a-day readiness brief as soon as your sleep syncs—tailored to your
            recovery signals and muscle-group rotation.
          </p>
        </div>

        <div className="relative grid gap-2 md:grid-cols-3">
          <div className="flex items-start gap-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3">
            <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00F5A0]" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white">Morning Summary</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                Connects last night&apos;s sleep &amp; 7-day load into today&apos;s intensity tier.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3">
            <Sunrise className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white">Morning · Train · Evening</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                Actionable pacing, target HR zones &amp; circadian wind-down cues.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3">
            <Dumbbell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-300" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white">Smart Workout Picks</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                2 tailored sessions rotating away from fatigued muscle groups.
              </p>
            </div>
          </div>
        </div>

        <div className="relative flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            Included with Somatra Pro
          </span>

          <TactileButton
            type="button"
            onClick={() => openProPaywall('AI Morning Readiness Brief')}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-[#EF233C] px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-[#EF233C]/30 transition hover:bg-[#dc1e35]"
          >
            <Crown className="h-3.5 w-3.5 shrink-0" />
            Unlock with Pro
          </TactileButton>
        </div>
      </section>
    );
  }

  if (isDailyBriefLoading) {
    return (
      <section
        aria-label="Morning Readiness Brief loading"
        className="w-full min-w-0 max-w-full overflow-hidden rounded-3xl somatra-card p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShimmerSkeleton className="h-7 w-7 rounded-xl" />
            <ShimmerSkeleton className="h-4 w-40 rounded-lg" />
          </div>
          <ShimmerSkeleton className="h-7 w-28 rounded-full" />
        </div>

        <div className="space-y-2">
          <ShimmerSkeleton className="h-6 w-3/4 rounded-lg" />
          <ShimmerSkeleton className="h-4 w-full rounded-lg" />
          <ShimmerSkeleton className="h-4 w-11/12 rounded-lg" />
          <ShimmerSkeleton className="h-4 w-4/5 rounded-lg" />
        </div>

        <div className="grid gap-2.5 md:grid-cols-3">
          <ShimmerSkeleton className="h-24 w-full rounded-2xl" />
          <ShimmerSkeleton className="h-24 w-full rounded-2xl" />
          <ShimmerSkeleton className="h-24 w-full rounded-2xl" />
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <ShimmerSkeleton className="h-28 w-full rounded-2xl" />
          <ShimmerSkeleton className="h-28 w-full rounded-2xl" />
        </div>
      </section>
    );
  }

  // Disabled state (when no brief was already generated today)
  if (!todayDailyBrief && !morningBriefPreferences.enabled) {
    return (
      <section
        aria-label="Morning Readiness Brief paused"
        className="w-full min-w-0 max-w-full overflow-hidden rounded-3xl somatra-card border border-white/10 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-white/[0.06] text-slate-300 ring-1 ring-white/10">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-white">Morning Readiness Brief Paused</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                Auto-generation on sleep sync is turned off in Settings.
              </p>
            </div>
          </div>

          <TactileButton
            type="button"
            onClick={() => navigateTo('20_settings_pro')}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-white/8 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/14"
          >
            <Settings className="h-3.5 w-3.5 text-slate-300" />
            Settings
          </TactileButton>
        </div>
      </section>
    );
  }

  // Waiting for today's sleep sync or manual log
  if (!todayDailyBrief && !hasTodaySleepData) {
    return (
      <>
        <section
          aria-label="Morning Readiness Brief waiting for sleep"
          className="relative w-full min-w-0 max-w-full overflow-hidden rounded-3xl somatra-card border border-violet-400/20 p-4 sm:p-6 space-y-4"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-violet-500/[0.08] via-transparent to-transparent"
          />

          <div className="relative flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/30">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300">
                Morning Readiness Brief
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2.5 py-1 text-[10px] font-bold text-violet-200 ring-1 ring-violet-400/30">
              <Moon className="h-3 w-3 shrink-0" />
              Awaiting Sleep
            </span>
          </div>

          <div className="relative space-y-1.5">
            <h2 className="text-base font-extrabold leading-snug text-white sm:text-lg">
              Waiting for Last Night&apos;s Sleep
            </h2>
            <p className="text-xs leading-relaxed text-slate-300 sm:text-[13px]">
              Sync your wearable or log last night&apos;s sleep to generate today&apos;s readiness
              brief.
            </p>
          </div>

          <div className="relative flex flex-wrap items-center gap-2.5">
            <TactileButton
              type="button"
              onClick={() => setLogSleepOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#0A0C10] transition hover:bg-white/90"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              Log Sleep
            </TactileButton>

            {healthConnectAvailable ? (
              <TactileButton
                type="button"
                disabled={healthConnectSyncing}
                onClick={() => void syncHealthConnect()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/8 px-3.5 py-2 text-xs font-bold text-white ring-1 ring-white/12 transition hover:bg-white/14 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-violet-300 ${
                    healthConnectSyncing ? 'animate-spin' : ''
                  }`}
                />
                {healthConnectSyncing ? 'Syncing…' : 'Sync Wearable'}
              </TactileButton>
            ) : (
              <TactileButton
                type="button"
                onClick={() => navigateTo('20_settings_pro')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/8 px-3.5 py-2 text-xs font-bold text-slate-200 ring-1 ring-white/12 transition hover:bg-white/14 hover:text-white"
              >
                <Watch className="h-3.5 w-3.5 text-violet-300" />
                Connect Wearable
              </TactileButton>
            )}
          </div>
        </section>

        <LogSleepSheet
          open={logSleepOpen}
          initialDate={todayKey}
          existingLog={manualSleepLogs[todayKey] ?? null}
          onClose={() => setLogSleepOpen(false)}
          onSave={saveManualSleepLog}
        />
      </>
    );
  }

  if (!todayDailyBrief) {
    return null;
  }

  const brief = todayDailyBrief;
  const tierMeta = TIER_META[brief.readinessTier] ?? TIER_META.moderate;
  const TierIcon = tierMeta.icon;

  return (
    <section
      aria-label="Morning Readiness Brief"
      className={`relative w-full min-w-0 max-w-full overflow-hidden rounded-3xl somatra-card border ${tierMeta.borderAccent} p-4 sm:p-6 space-y-4`}
    >
      {/* Subtle ambient tier wash */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b ${tierMeta.glowBg}`}
      />

      {/* Header Row: Brand Label + Readiness Tier Badge */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-white ring-1 ring-white/10">
            <Sparkles className="h-3.5 w-3.5 text-[#00F5A0]" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300">
              Morning Readiness Brief
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {isDemoMode && (
            <span className="rounded-full bg-white/[0.06] px-2 py-1 text-[10px] font-semibold text-slate-400 ring-1 ring-white/10">
              Demo
            </span>
          )}
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${tierMeta.badgeClass}`}
          >
            <TierIcon className="h-3.5 w-3.5 shrink-0" />
            {tierMeta.label}
          </span>
        </div>
      </div>

      {/* Headline & 3-4 Sentence Analysis */}
      <div className="relative space-y-2">
        <h2 className="text-lg font-extrabold leading-snug tracking-tight text-white sm:text-xl">
          {brief.headline}
        </h2>
        <p className="text-xs leading-relaxed text-slate-300 sm:text-[13px]">
          {brief.summary}
        </p>
      </div>

      {/* Structured Today's Plan (Morning / Training / Evening) */}
      <div className="relative space-y-2">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
          Today&apos;s Plan
        </h3>
        <div className="grid min-w-0 gap-2.5 md:grid-cols-3">
          <div className="min-w-0 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5">
              <Sunrise className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200">
                Morning
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {brief.dayPlan.morning}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5">
              <Dumbbell className="h-3.5 w-3.5 shrink-0 text-[#00F5A0]" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F5A0]">
                Training
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {brief.dayPlan.training}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5">
              <Moon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-violet-200">
                Evening
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {brief.dayPlan.evening}
            </p>
          </div>
        </div>
      </div>

      {/* 2 Interactive Recommended Workout / Session Cards */}
      {brief.recommendedWorkouts.length > 0 && (
        <div className="relative space-y-2">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Recommended for Today
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {brief.recommendedWorkouts.slice(0, 2).map((rec, index) => {
              const meta = candidateMetaMap.get(rec.id);
              const isPrimary = index === 0;
              return (
                <TactileButton
                  key={rec.id}
                  type="button"
                  onClick={() => handleOpenRecommendation(rec)}
                  className="group flex w-full min-w-0 flex-col justify-between rounded-2xl border border-white/10 bg-[#0C1018] p-3.5 text-left transition hover:border-white/20 hover:bg-[#131926]"
                >
                  <div className="w-full min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            isPrimary
                              ? 'bg-[#EF233C]/18 text-[#FF6B7E] ring-1 ring-[#EF233C]/35'
                              : 'bg-white/[0.07] text-slate-300 ring-1 ring-white/12'
                          }`}
                        >
                          {isPrimary ? 'Primary Pick' : 'Lighter Option'}
                        </span>
                        {meta && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                            {rec.type === 'session' ? (
                              <Layers className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                            ) : (
                              <Play className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                            )}
                            {meta.category}
                          </span>
                        )}
                      </div>

                      {meta && (
                        <span className="inline-flex shrink-0 items-center gap-1 font-mono-telemetry text-[11px] font-semibold text-slate-400">
                          <Clock className="h-3 w-3 shrink-0" />
                          {meta.durationMin}m
                        </span>
                      )}
                    </div>

                    <p className="line-clamp-2 text-sm font-bold leading-snug text-white group-hover:text-white">
                      {rec.title}
                    </p>

                    <p className="text-xs leading-relaxed text-slate-400">
                      {rec.reason}
                    </p>
                  </div>

                  <div className="mt-3 flex w-full items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] font-semibold text-slate-300 group-hover:text-white">
                    <span>
                      {rec.type === 'session' ? 'Open Session' : 'Open Workout'}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
                  </div>
                </TactileButton>
              );
            })}
          </div>
        </div>
      )}

      {/* Subtle General-Wellness Coaching Disclaimer */}
      <p className="relative text-[10px] leading-relaxed text-slate-500">
        General wellness coaching tailored to your sleep &amp; training logs — not medical advice.
      </p>
    </section>
  );
};
