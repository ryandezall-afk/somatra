import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Award,
  Brain,
  Calendar,
  Flame,
  HeartPulse,
  Play,
  Plus,
  Sparkles,
  TrendingUp,
  Trophy,
  Watch,
  Zap,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import { formatDurationLabel, getLocalDateKey } from '../services/youtubeCatalog';
import type { HrZoneDistribution, ScreenId, WorkoutLogEntry } from '../types/somatra';
import {
  AnimatedNumber,
  AnimatedTelemetryChart,
  GlowingRing,
  SOMATRA_SPRING,
  StaggerItem,
  StaggerList,
  TactileButton,
} from '../components/motion/MotionPrimitives';

const FLOW4_TABS: Array<{ id: ScreenId; label: string }> = [
  { id: '13_calendar', label: 'Calendar' },
  { id: '14_performance', label: 'HR & Trends' },
  { id: '15_recovery_strain', label: 'Strain vs Recovery' },
  { id: '16_records', label: 'PRs & Badges' },
];

const Flow4SubNav: React.FC = () => {
  const { currentScreen, navigateTo } = useSomatra();
  return (
    <div className="flex gap-1.5 overflow-x-auto rounded-2xl somatra-card p-1.5 no-scrollbar">
      {FLOW4_TABS.map((tab) => {
        const active = currentScreen === tab.id;
        return (
          <TactileButton
            key={tab.id}
            type="button"
            onClick={() => navigateTo(tab.id)}
            className={`relative min-h-[44px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              active ? 'text-[#07090E]' : 'text-slate-400 hover:text-white'
            }`}
          >
            {active && (
              <motion.div
                layoutId="flow4-subnav-pill"
                transition={SOMATRA_SPRING}
                className="absolute inset-0 rounded-xl grad-activity"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
          </TactileButton>
        );
      })}
    </div>
  );
};

function toLocalDateKey(isoStr: string): string {
  const parsed = new Date(isoStr);
  return Number.isNaN(parsed.getTime()) ? isoStr.slice(0, 10) : getLocalDateKey(parsed);
}

/**
 * Computes duration-weighted weekly HR zone percentages from real workout logs.
 * Returns null if no logs contain real HR zone distributions.
 */
function aggregateWeightedHrZones(logs: WorkoutLogEntry[]): HrZoneDistribution | null {
  let totalWeight = 0;
  let z1 = 0;
  let z2 = 0;
  let z3 = 0;
  let z4 = 0;
  let z5 = 0;

  for (const log of logs) {
    if (!log.hrZones) continue;
    const sum =
      (log.hrZones.z1 || 0) +
      (log.hrZones.z2 || 0) +
      (log.hrZones.z3 || 0) +
      (log.hrZones.z4 || 0) +
      (log.hrZones.z5 || 0);
    if (sum <= 0) continue;
    const weight = Math.max(60, log.durationSec);
    totalWeight += weight;
    z1 += ((log.hrZones.z1 || 0) / sum) * weight;
    z2 += ((log.hrZones.z2 || 0) / sum) * weight;
    z3 += ((log.hrZones.z3 || 0) / sum) * weight;
    z4 += ((log.hrZones.z4 || 0) / sum) * weight;
    z5 += ((log.hrZones.z5 || 0) / sum) * weight;
  }

  if (totalWeight <= 0) return null;

  const p1 = Math.round((z1 / totalWeight) * 100);
  const p2 = Math.round((z2 / totalWeight) * 100);
  const p3 = Math.round((z3 / totalWeight) * 100);
  const p4 = Math.round((z4 / totalWeight) * 100);
  const p5 = Math.max(0, 100 - (p1 + p2 + p3 + p4));
  return { z1: p1, z2: p2, z3: p3, z4: p4, z5: p5 };
}

/**
 * SCREEN 13: Activity & Workout Calendar
 */
export const Screen13Calendar: React.FC = () => {
  const { workoutLogs, setQuickLogSheetOpen } = useSomatra();
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');
  const [selectedOffset, setSelectedOffset] = useState<number>(0); // Today

  // Build 28-day grid ending today in local timezone
  const calendarDays = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 28 }, (_, i) => {
      const offsetFromToday = 27 - i;
      const d = new Date(today);
      d.setDate(today.getDate() - offsetFromToday);
      const localDate = getLocalDateKey(d);
      const dayLogs = workoutLogs.filter(
        (l) => toLocalDateKey(l.completedAt) === localDate
      );
      return {
        offsetFromToday,
        dayNumber: d.getDate(),
        weekdayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
        isoDate: localDate,
        logs: dayLogs,
      };
    });
  }, [workoutLogs]);

  const displayedDays = viewMode === 'week' ? calendarDays.slice(-7) : calendarDays;
  const activeDay =
    calendarDays.find((d) => d.offsetFromToday === selectedOffset) ??
    calendarDays[calendarDays.length - 1];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-[#00F5A0]">
            Flow 4 · Training History
          </span>
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
            Activity &amp; Workout Calendar
          </h1>
        </div>
        <TactileButton
          type="button"
          onClick={() => setQuickLogSheetOpen(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl grad-activity px-4 py-2.5 text-xs font-extrabold text-[#07090E]"
        >
          <Plus className="h-4 w-4" />
          Log Session
        </TactileButton>
      </div>

      <Flow4SubNav />

      <div className="grid gap-4 md:grid-cols-12 md:items-start md:gap-5">
        <div className="rounded-3xl somatra-card p-3.5 sm:p-5 md:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Calendar className="h-4 w-4 text-[#00F5A0]" />
              <span>Last {viewMode === 'month' ? '28 Days' : '7 Days'}</span>
            </div>

            <div className="flex rounded-xl bg-white/[0.05] p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 ${
                  viewMode === 'month' ? 'bg-white/15 text-white' : 'text-slate-400'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 ${
                  viewMode === 'week' ? 'bg-white/15 text-white' : 'text-slate-400'
                }`}
              >
                Weekly
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {displayedDays.map((day) => {
              const hasWorkout = day.logs.length > 0;
              const isSelected = day.offsetFromToday === activeDay.offsetFromToday;
              return (
                <TactileButton
                  key={day.isoDate}
                  type="button"
                  onClick={() => setSelectedOffset(day.offsetFromToday)}
                  className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border py-2 transition sm:rounded-2xl sm:py-2.5 ${
                    isSelected
                      ? 'border-[#00F5A0] bg-[#00F5A0]/15 text-white'
                      : hasWorkout
                        ? 'border-white/12 bg-white/[0.04] text-white'
                        : 'border-white/5 bg-white/[0.015] text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span className="text-[9px] font-semibold uppercase sm:text-[10px]">{day.weekdayShort}</span>
                  <span className="mt-0.5 font-mono-telemetry text-xs font-extrabold sm:text-sm">
                    {day.dayNumber}
                  </span>
                  <span
                    className={`mt-1 h-1.5 w-1.5 rounded-full ${
                      hasWorkout
                        ? 'bg-[#00F5A0] shadow-[0_0_8px_#00F5A0]'
                        : 'bg-transparent'
                    }`}
                  />
                </TactileButton>
              );
            })}
          </div>
        </div>

        {/* Day-by-Day Logs */}
        <div className="space-y-3 md:col-span-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">
            Sessions on {activeDay.isoDate}
          </h3>
          <span className="text-xs text-slate-400">
            {workoutLogs.length} total logged workouts
          </span>
        </div>

        {activeDay.logs.length > 0 ? (
          activeDay.logs.map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl somatra-card p-4"
            >
              <div>
                <span className="rounded-full bg-[#00F5A0]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#00F5A0]">
                  {log.category} · {log.source}
                </span>
                <h4 className="mt-1.5 text-sm font-bold text-white">{log.workoutTitle}</h4>
                {log.notes && <p className="mt-0.5 text-xs text-slate-400">{log.notes}</p>}
              </div>

              <div className="flex items-center gap-4 font-mono-telemetry text-xs">
                <div>
                  <p className="font-bold text-white">{formatDurationLabel(log.durationSec)}</p>
                  <p className="text-[10px] text-slate-400">Duration</p>
                </div>
                <div>
                  <p className="font-bold text-amber-300">{log.caloriesBurned} kcal</p>
                  <p className="text-[10px] text-slate-400">Burn</p>
                </div>
                <div>
                  <p className="font-bold text-rose-400">
                    {log.avgHr !== null ? `${log.avgHr} BPM` : '—'}
                  </p>
                  <p className="text-[10px] text-slate-400">RPE {log.rpe}/10</p>
                </div>
              </div>
            </div>
          ))
        ) : (
          <div className="rounded-2xl somatra-card p-5">
            {workoutLogs.length === 0 ? (
              <p className="text-xs text-slate-400">
                No workouts logged yet. Complete any YouTube workout or tap &ldquo;Log Session&rdquo;
                above to start tracking your real training history.
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-400">
                  Rest &amp; Recovery day on {activeDay.isoDate}. Recent completed workouts:
                </p>
                <div className="mt-3 space-y-2">
                  {workoutLogs.slice(0, 3).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs"
                    >
                      <span className="min-w-0 truncate font-semibold text-white">{log.workoutTitle}</span>
                      <span className="shrink-0 font-mono-telemetry text-[#00F5A0]">
                        {log.caloriesBurned} kcal · {toLocalDateKey(log.completedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

/**
 * SCREEN 14: Performance & HR Trends
 */
export const Screen14Performance: React.FC = () => {
  const { workoutLogs, dailyWellness, navigateTo } = useSomatra();
  const [metric, setMetric] = useState<'activeMin' | 'kcal'>('activeMin');

  // Compute last 7 days directly from real workoutLogs in local timezone (no hardcoded fake stats)
  const { weeklyData, last7DayLogs } = useMemo(() => {
    const today = new Date();
    const collectedLogs: WorkoutLogEntry[] = [];
    const data = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const dateKey = getLocalDateKey(d);
      const dayLogs = workoutLogs.filter((l) => toLocalDateKey(l.completedAt) === dateKey);
      collectedLogs.push(...dayLogs);
      const activeMin = Math.round(
        dayLogs.reduce((acc, l) => acc + l.durationSec, 0) / 60
      );
      const mindfulMin = Math.round(
        dayLogs
          .filter((l) => l.category === 'Meditation')
          .reduce((acc, l) => acc + l.durationSec, 0) / 60
      );
      const kcal = dayLogs.reduce((acc, l) => acc + l.caloriesBurned, 0);
      const hrLogs = dayLogs.filter((l) => l.avgHr !== null);
      const avgHr =
        hrLogs.length > 0
          ? Math.round(hrLogs.reduce((acc, l) => acc + (l.avgHr ?? 0), 0) / hrLogs.length)
          : null;
      return {
        dateKey,
        day: d.toLocaleDateString('en-US', { weekday: 'short' }),
        activeMin,
        mindfulMin,
        kcal,
        avgHr,
      };
    });
    return { weeklyData: data, last7DayLogs: collectedLogs };
  }, [workoutLogs]);

  const totalMin = weeklyData.reduce((acc, d) => acc + d.activeMin, 0);
  const totalKcal = weeklyData.reduce((acc, d) => acc + d.kcal, 0);
  const todayKey = getLocalDateKey();
  const loggedTodayMindfulMin =
    weeklyData.find((d) => d.dateKey === todayKey)?.mindfulMin ?? 0;
  const extraTodayBreathworkMin = Math.max(
    0,
    (dailyWellness?.wellnessDate === todayKey ? dailyWellness.mindfulMinutes : 0) -
      loggedTodayMindfulMin
  );
  const weeklyMindfulMin =
    weeklyData.reduce((acc, d) => acc + d.mindfulMin, 0) + extraTodayBreathworkMin;
  const whoPct = Math.round((totalMin / 150) * 100);
  const hrPoints = weeklyData
    .map((d) => d.avgHr)
    .filter((v): v is number => v !== null);
  const overallAvgHr =
    hrPoints.length > 0
      ? Math.round(hrPoints.reduce((acc, v) => acc + v, 0) / hrPoints.length)
      : null;

  const weightedHrZones = useMemo(
    () => aggregateWeightedHrZones(last7DayLogs),
    [last7DayLogs]
  );

  const maxBar = Math.max(
    metric === 'activeMin' ? 45 : 400,
    ...weeklyData.map((d) => (metric === 'activeMin' ? d.activeMin : d.kcal))
  );

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-[#00D9F5]">
          Flow 4 · Aerobic &amp; Metabolic Output
        </span>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          Performance &amp; HR Trends
        </h1>
      </div>

      <Flow4SubNav />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl somatra-card p-4">
          <TrendingUp className="h-4 w-4 text-[#00F5A0]" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            <AnimatedNumber value={totalMin} suffix=" min" />
          </p>
          <p className="text-[11px] text-slate-400">Weekly Active Minutes</p>
        </div>
        <div className="rounded-2xl somatra-card p-4">
          <Flame className="h-4 w-4 text-amber-400" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            <AnimatedNumber value={totalKcal} suffix=" kcal" />
          </p>
          <p className="text-[11px] text-slate-400">Weekly Active Burn</p>
        </div>
        <div className="rounded-2xl somatra-card p-4">
          <Brain className="h-4 w-4 text-violet-400" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            <AnimatedNumber value={weeklyMindfulMin} suffix=" min" />
          </p>
          <p className="text-[11px] text-slate-400">7-Day Mindful Minutes</p>
        </div>
        <div className="rounded-2xl somatra-card p-4">
          <HeartPulse className="h-4 w-4 text-rose-400" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            {overallAvgHr !== null ? <AnimatedNumber value={overallAvgHr} suffix=" BPM" /> : '—'}
          </p>
          <p className="text-[11px] text-slate-400">7-Day Workout Avg HR</p>
        </div>
        <div className="col-span-2 rounded-2xl somatra-card p-4 lg:col-span-1">
          <Activity className="h-4 w-4 text-[#00D9F5]" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">{whoPct}%</p>
          <p className="text-[11px] text-slate-400">WHO 150-Min Target</p>
        </div>
      </div>

      {/* Interactive Weekly Bar Chart */}
      <div className="rounded-3xl somatra-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-white">7-Day Training Load</h3>
          <div className="flex rounded-xl bg-white/[0.05] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMetric('activeMin')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 ${
                metric === 'activeMin' ? 'grad-activity text-[#07090E]' : 'text-slate-400'
              }`}
            >
              Active Min
            </button>
            <button
              type="button"
              onClick={() => setMetric('kcal')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 ${
                metric === 'kcal' ? 'grad-activity text-[#07090E]' : 'text-slate-400'
              }`}
            >
              Calories
            </button>
          </div>
        </div>

        <div className="grid h-44 grid-cols-7 items-end gap-1.5 pt-4 sm:gap-3">
          {weeklyData.map((d) => {
            const val = metric === 'activeMin' ? d.activeMin : d.kcal;
            const pct = val > 0 ? Math.max(8, Math.min(100, Math.round((val / maxBar) * 100))) : 0;
            return (
              <div key={d.dateKey} className="flex h-full flex-col items-center justify-end gap-1.5">
                <span className="font-mono-telemetry text-[10px] font-bold text-slate-300">
                  {val}
                </span>
                <div className="flex h-28 w-full max-w-[36px] items-end rounded-xl bg-white/[0.05] p-1">
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${pct}%` }}
                    transition={SOMATRA_SPRING}
                    className="w-full rounded-lg grad-activity"
                  />
                </div>
                <span className="text-[11px] font-semibold text-slate-400">{d.day}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* HR Trend Line + Zone Distribution (or Connect Wearable Empty State) */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl somatra-card p-5">
          <h3 className="mb-1 text-sm font-bold text-white">Workout Avg Heart Rate Curve</h3>
          {hrPoints.length >= 2 ? (
            <>
              <p className="mb-3 text-xs text-slate-400">
                Recorded heart rate across your logged workouts
              </p>
              <AnimatedTelemetryChart points={hrPoints} domain="vitals" height={110} />
            </>
          ) : (
            <div className="mt-3 space-y-3 rounded-2xl bg-white/[0.03] p-4">
              <p className="text-xs text-slate-400">
                Heart rate trends require a connected wearable or manually logged HR readings.
              </p>
              <TactileButton
                type="button"
                onClick={() => navigateTo('19_profile_wearables')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00D9F5]/15 px-3.5 py-2 text-xs font-bold text-[#00D9F5]"
              >
                <Watch className="h-3.5 w-3.5" />
                Connect Wearable
              </TactileButton>
            </div>
          )}
        </div>

        <div className="space-y-2.5 rounded-2xl somatra-card p-5">
          <h3 className="text-sm font-bold text-white">Weekly Heart-Rate Zone Balance</h3>
          {weightedHrZones ? (
            [
              { zone: 'Zone 1 · Recovery (50–60%)', pct: weightedHrZones.z1, color: '#94A3B8' },
              { zone: 'Zone 2 · Aerobic Base (60–70%)', pct: weightedHrZones.z2, color: '#00D9F5' },
              { zone: 'Zone 3 · Tempo (70–80%)', pct: weightedHrZones.z3, color: '#00F5A0' },
              { zone: 'Zone 4 · Threshold (80–90%)', pct: weightedHrZones.z4, color: '#F59E0B' },
              { zone: 'Zone 5 · VO2 Peak (90–100%)', pct: weightedHrZones.z5, color: '#F43F5E' },
            ].map((item) => (
              <div key={item.zone} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">{item.zone}</span>
                  <span className="font-mono-telemetry font-bold text-white">{item.pct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/8">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${item.pct}%` }}
                    transition={{ duration: 0.85 }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                </div>
              </div>
            ))
          ) : (
            <div className="mt-2 space-y-3 rounded-2xl bg-white/[0.03] p-4">
              <p className="text-xs text-slate-400">
                No wearable heart-rate zone telemetry recorded in the last 7 days. Complete an
                HR-tracked workout with a supported watch or band to unlock real zone balance.
              </p>
              <TactileButton
                type="button"
                onClick={() => navigateTo('19_profile_wearables')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00D9F5]/15 px-3.5 py-2 text-xs font-bold text-[#00D9F5]"
              >
                <Watch className="h-3.5 w-3.5" />
                Connect Wearable
              </TactileButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * SCREEN 15: Recovery & Strain Balance
 */
export const Screen15RecoveryStrain: React.FC = () => {
  const {
    vitalsTelemetry,
    sleepTelemetry,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    isWearableConnected,
    videos,
    startWorkout,
    navigateTo,
  } = useSomatra();
  const [simulatedRecoveryOverride, setSimulatedRecoveryOverride] = useState<number | null>(null);

  const hasHrvSensor = hasSensor('hrv');
  if (!hasTelemetry || !hasHrvSensor || !vitalsTelemetry) {
    const waitingForSync = !isDemoMode && isWearableConnected && hasHrvSensor && !vitalsTelemetry;
    const missingHrvHardware = hasTelemetry && !hasHrvSensor;
    return (
      <div className="space-y-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-amber-400">
            Flow 4 · Autonomic Coaching
          </span>
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
            Recovery &amp; Strain Balance
          </h1>
        </div>
        <Flow4SubNav />
        <div className="rounded-3xl somatra-card p-8 text-center">
          <Watch className="mx-auto h-10 w-10 text-[#00D9F5]" />
          <h2 className="mt-3 text-lg font-extrabold text-white">
            {waitingForSync
              ? 'Waiting for First Wearable Sync'
              : missingHrvHardware
                ? 'Requires Overnight HRV Sensor'
                : 'Readiness & Strain: —'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
            {waitingForSync
              ? 'Your wearable is linked, and no vitals rows have synced to Supabase yet. Readiness and HRV coaching will populate automatically after your first overnight sync.'
              : missingHrvHardware
                ? 'Your selected device does not report overnight HRV (rMSSD / SDNN). Connect an Apple Watch, Fitbit, or Oura Ring to unlock autonomic readiness coaching.'
                : 'Autonomic readiness, overnight HRV, and cardiovascular strain require a connected wearable device. No simulated metrics are shown for signed-in accounts.'}
          </p>
          <TactileButton
            type="button"
            onClick={() => navigateTo('19_profile_wearables')}
            className="mt-5 inline-flex items-center gap-2 rounded-2xl grad-activity px-5 py-3 text-xs font-extrabold text-[#07090E]"
          >
            <Watch className="h-4 w-4" />
            {waitingForSync ? 'Manage Wearable' : 'Connect Wearable'}
          </TactileButton>
        </div>
      </div>
    );
  }

  const readiness = isDemoMode && simulatedRecoveryOverride !== null
    ? simulatedRecoveryOverride
    : vitalsTelemetry.readinessScore;
  const strain = vitalsTelemetry.strainScore;
  const sleepScore = sleepTelemetry?.sleepScore ?? 0;
  const hrv = vitalsTelemetry.hrvMs;
  const hrvDeltaPct =
    vitalsTelemetry.hrvBaselineMs > 0
      ? Math.round(((hrv - vitalsTelemetry.hrvBaselineMs) / vitalsTelemetry.hrvBaselineMs) * 100)
      : 0;

  const recommendation =
    readiness >= 80
      ? {
          verdict: 'Push Hard · High Autonomic Readiness',
          targetStrain: '14.0 – 16.5',
          summary: `Overnight HRV is ${hrv} ms (${hrvDeltaPct >= 0 ? '+' : ''}${hrvDeltaPct}% vs. baseline ${vitalsTelemetry.hrvBaselineMs} ms). Your nervous system is primed for Zone 4 HIIT or heavy compound hypertrophy.`,
          fit: 'Push Hard' as const,
          badgeClass: 'bg-[#00F5A0]/15 text-[#00F5A0] ring-[#00F5A0]/30',
        }
      : readiness >= 60
        ? {
            verdict: 'Moderate Output · Maintain Base',
            targetStrain: '9.5 – 12.5',
            summary:
              'Recovery is balanced. Favor Zone 2–3 aerobic conditioning or controlled bodyweight sculpt without redlining into Zone 5.',
            fit: 'Balanced' as const,
            badgeClass: 'bg-amber-500/15 text-amber-300 ring-amber-400/30',
          }
        : {
            verdict: 'Active Recovery · Protect HRV',
            targetStrain: '4.0 – 7.5',
            summary:
              'Elevated residual fatigue detected. Swap high-impact intervals for nasal-breathing yoga or thoracic mobility to restore parasympathetic tone.',
            fit: 'Active Recovery' as const,
            badgeClass: 'bg-rose-500/15 text-rose-300 ring-rose-400/30',
          };

  const matchedVideo =
    videos.find((v) => v.recoveryFit === recommendation.fit) ?? videos[0];

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-amber-400">
          Flow 4 · Autonomic Coaching
        </span>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          Recovery &amp; Strain Balance
        </h1>
      </div>

      <Flow4SubNav />

      <div className="grid gap-4 md:grid-cols-12">
        <div className="flex flex-col items-center justify-around gap-4 rounded-3xl somatra-card p-6 sm:flex-row md:col-span-5">
          <div className="flex flex-col items-center text-center">
            <GlowingRing
              value={readiness}
              size={116}
              strokeWidth={8}
              domain="readiness"
            />
            <span className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              READINESS
            </span>
            <p className="mt-0.5 text-xs font-semibold text-amber-300">HRV {hrv} ms</p>
          </div>

          <div className="flex flex-col items-center text-center">
            <GlowingRing
              value={Math.round((strain / 21) * 100)}
              size={116}
              strokeWidth={8}
              domain="activity"
              centerContent={
                <span className="font-mono-telemetry text-2xl font-extrabold leading-none text-white">
                  {strain.toFixed(1)}
                </span>
              }
            />
            <span className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              YESTERDAY STRAIN
            </span>
            <p className="mt-0.5 text-xs font-semibold text-[#00F5A0]">Sleep {sleepScore}/100</p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl somatra-card p-6 md:col-span-7">
          <div className="space-y-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ring-1 ${recommendation.badgeClass}`}
            >
              <Zap className="h-3.5 w-3.5" />
              {recommendation.verdict}
            </span>

            <p className="text-sm leading-relaxed text-slate-300">{recommendation.summary}</p>

            <div className="rounded-2xl bg-white/[0.04] p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Optimal Today Strain Target</span>
                <span className="font-mono-telemetry font-extrabold text-[#00F5A0]">
                  {recommendation.targetStrain} / 21.0
                </span>
              </div>
            </div>
          </div>

          {/* Demo-only interactive simulator slider */}
          {isDemoMode && (
            <div className="mt-4 border-t border-white/8 pt-3.5">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Demo Preview · Simulate Readiness State</span>
                <span className="font-mono-telemetry font-bold text-white">{readiness}%</span>
              </div>
              <input
                type="range"
                min={38}
                max={98}
                value={readiness}
                onChange={(e) => setSimulatedRecoveryOverride(Number(e.target.value))}
                className="somatra-range mt-1.5 w-full"
              />
            </div>
          )}
        </div>
      </div>

      {/* Matched Prescription Workout */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#00F5A0]/25 bg-[#111622] p-5">
        <div className="flex items-center gap-4">
          <img
            src={matchedVideo.thumbnailUrl}
            alt={matchedVideo.title}
            className="h-16 w-28 rounded-2xl object-cover"
          />
          <div>
            <span className="text-[11px] font-bold uppercase text-[#00F5A0]">
              Matched Prescription · {matchedVideo.recoveryFit}
            </span>
            <h3 className="text-base font-extrabold text-white">{matchedVideo.title}</h3>
            <p className="text-xs text-slate-400">
              {matchedVideo.channelTitle} · {formatDurationLabel(matchedVideo.durationSec)}
            </p>
          </div>
        </div>
        <TactileButton
          type="button"
          onClick={() => startWorkout(matchedVideo)}
          className="inline-flex items-center gap-2 rounded-2xl grad-activity px-5 py-3 text-xs font-extrabold text-[#07090E]"
        >
          <Play className="h-4 w-4 fill-current" />
          Stream Prescription
        </TactileButton>
      </div>
    </div>
  );
};

/**
 * SCREEN 16: Personal Records & Milestones
 */
export const Screen16Records: React.FC = () => {
  const { streakDays, workoutLogs, hasTelemetry, hasSensor, vitalsTelemetry } = useSomatra();

  const peakCalories =
    workoutLogs.length > 0 ? Math.max(...workoutLogs.map((l) => l.caloriesBurned)) : 0;
  const totalCalories = workoutLogs.reduce((acc, l) => acc + l.caloriesBurned, 0);
  const calorieGoalPct = Math.min(100, Math.round((totalCalories / 10000) * 100));
  const hasRealVo2 =
    hasTelemetry && hasSensor('vo2Max') && vitalsTelemetry !== null && vitalsTelemetry.vo2Max > 0;
  const hasRealHrv =
    hasTelemetry && hasSensor('hrv') && vitalsTelemetry !== null && vitalsTelemetry.hrvMs > 0;

  const badges = [
    {
      title: `${streakDays}-Day Ecosystem Streak`,
      detail: 'Consecutive days with logged movement or restorative mobility',
      progress: Math.min(100, Math.round((streakDays / 7) * 100)),
      accent: '#00F5A0',
    },
    {
      title: '10,000 Active Calorie Club',
      detail: `${totalCalories.toLocaleString()} / 10,000 cumulative workout kcal burned`,
      progress: calorieGoalPct,
      accent: '#FB7185',
    },
    {
      title: 'VO2 Max Cardio Tier',
      detail: hasRealVo2 && vitalsTelemetry
        ? `${vitalsTelemetry.vo2Max.toFixed(1)} mL/kg/min cardio fitness recorded`
        : 'Connect a compatible wearable to track VO2 Max',
      progress:
        hasRealVo2 && vitalsTelemetry
          ? Math.min(100, Math.round((vitalsTelemetry.vo2Max / 55) * 100))
          : 0,
      accent: '#00D9F5',
    },
    {
      title: 'Workout Volume Builder',
      detail: `${workoutLogs.length} / 20 completed sessions logged to Supabase`,
      progress: Math.min(100, Math.round((workoutLogs.length / 20) * 100)),
      accent: '#A855F7',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-amber-400">
          Flow 4 · Achievements
        </span>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          Personal Records &amp; Milestones
        </h1>
      </div>

      <Flow4SubNav />

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="rounded-2xl somatra-card p-3 text-center sm:p-4">
          <Trophy className="mx-auto h-5 w-5 text-amber-400" />
          <p className="mt-2 font-mono-telemetry text-lg font-extrabold text-white sm:text-2xl">
            <AnimatedNumber value={streakDays} />
          </p>
          <p className="text-[10px] text-slate-400 sm:text-[11px]">Current Streak</p>
        </div>
        <div className="rounded-2xl somatra-card p-3 text-center sm:p-4">
          <Flame className="mx-auto h-5 w-5 text-[#00F5A0]" />
          <p className="mt-2 font-mono-telemetry text-lg font-extrabold text-white sm:text-2xl">
            <AnimatedNumber value={peakCalories} />
          </p>
          <p className="text-[10px] text-slate-400 sm:text-[11px]">Peak kcal</p>
        </div>
        <div className="rounded-2xl somatra-card p-3 text-center sm:p-4">
          <Sparkles className="mx-auto h-5 w-5 text-violet-400" />
          <p className="mt-2 font-mono-telemetry text-lg font-extrabold text-white sm:text-2xl">
            {hasRealHrv && vitalsTelemetry ? `${vitalsTelemetry.hrvMs} ms` : '—'}
          </p>
          <p className="text-[10px] text-slate-400 sm:text-[11px]">HRV Peak</p>
        </div>
      </div>

      <StaggerList className="grid grid-cols-1 gap-3.5 md:grid-cols-2 md:gap-4">
        {badges.map((b) => (
          <StaggerItem key={b.title}>
            <div className="rounded-2xl somatra-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: `${b.accent}1F`, color: b.accent }}
                >
                  <Award className="h-5 w-5" />
                </div>
                <span className="font-mono-telemetry text-xs font-extrabold text-white">
                  {b.progress}%
                </span>
              </div>
              <h3 className="mt-3 text-sm font-bold text-white">{b.title}</h3>
              <p className="mt-1 text-xs text-slate-400">{b.detail}</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/8">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${b.progress}%` }}
                  transition={{ duration: 0.9 }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: b.accent }}
                />
              </div>
            </div>
          </StaggerItem>
        ))}
      </StaggerList>
    </div>
  );
};
