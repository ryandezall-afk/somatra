import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Check,
  Droplets,
  Flame,
  Footprints,
  HeartPulse,
  Moon,
  Plus,
  Timer,
  Wind,
  X,
} from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import { HOME_METRICS_MAX, HOME_METRICS_MIN } from '../../services/fitnessSync';
import {
  computeEstimatedSleepScore,
  formatMinutesToHm,
  resolveNightSleep,
} from '../../services/sleepAnalytics';
import { getLocalDateKey } from '../../services/youtubeCatalog';
import type { HomeMetricId } from '../../types/somatra';
import {
  AnimatedNumber,
  GlassBottomSheet,
  GlowingRing,
  SOMATRA_SPRING,
  TactileButton,
  type SomatraDomain,
} from '../motion/MotionPrimitives';

const LONG_PRESS_DURATION_MS = 500;
const SCROLL_CANCEL_THRESHOLD_PX = 10;

interface MetricDefinition {
  id: HomeMetricId;
  shortLabel: string;
  pickerTitle: string;
  pickerSubtitle: string;
  domain: SomatraDomain;
  accentClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

const HOME_METRIC_CATALOG: MetricDefinition[] = [
  {
    id: 'move',
    shortLabel: 'MOVE',
    pickerTitle: 'Move (kcal)',
    pickerSubtitle: 'Active calories burned today vs. 650 kcal target',
    domain: 'activity',
    accentClass: 'text-[#00F5A0]',
    icon: Flame,
  },
  {
    id: 'sleep',
    shortLabel: 'SLEEP',
    pickerTitle: 'Sleep Score (/100)',
    pickerSubtitle: 'Unified 0–100 score from wearable or manual sleep log',
    domain: 'sleep',
    accentClass: 'text-violet-300',
    icon: Moon,
  },
  {
    id: 'hrv',
    shortLabel: 'HRV',
    pickerTitle: 'HRV',
    pickerSubtitle: 'Heart rate variability & autonomic readiness',
    domain: 'vitals',
    accentClass: 'text-rose-300',
    icon: Activity,
  },
  {
    id: 'active_minutes',
    shortLabel: 'ACTIVE',
    pickerTitle: 'Active Minutes',
    pickerSubtitle: 'Today’s logged workout duration vs. 30m daily goal',
    domain: 'readiness',
    accentClass: 'text-amber-300',
    icon: Timer,
  },
  {
    id: 'resting_hr',
    shortLabel: 'RHR',
    pickerTitle: 'Resting HR',
    pickerSubtitle: 'Resting heart rate from your connected wearable',
    domain: 'crimson',
    accentClass: 'text-[#FF6B7E]',
    icon: HeartPulse,
  },
  {
    id: 'hydration',
    shortLabel: 'WATER',
    pickerTitle: 'Hydration',
    pickerSubtitle: 'Daily water intake progress toward your ml target',
    domain: 'hydration',
    accentClass: 'text-sky-300',
    icon: Droplets,
  },
  {
    id: 'steps',
    shortLabel: 'STEPS',
    pickerTitle: 'Steps',
    pickerSubtitle: 'Daily step count vs. your daily step goal',
    domain: 'activity',
    accentClass: 'text-[#00F5A0]',
    icon: Footprints,
  },
  {
    id: 'spo2',
    shortLabel: 'SPO2',
    pickerTitle: 'SpO2',
    pickerSubtitle: 'Blood oxygen saturation from your wearable sensor',
    domain: 'hydration',
    accentClass: 'text-sky-300',
    icon: Wind,
  },
];

const METRIC_DEF_MAP: Record<HomeMetricId, MetricDefinition> = HOME_METRIC_CATALOG.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<HomeMetricId, MetricDefinition>
);

function toLocalDateKey(isoStr: string): string {
  const parsed = new Date(isoStr);
  return Number.isNaN(parsed.getTime()) ? isoStr.slice(0, 10) : getLocalDateKey(parsed);
}

function triggerSubtleHaptic(): void {
  if (typeof window === 'undefined') return;
  try {
    const cap = (
      window as unknown as {
        Capacitor?: {
          Plugins?: {
            Haptics?: {
              impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
            };
          };
        };
      }
    ).Capacitor;
    const hapticsImpact = cap?.Plugins?.Haptics?.impact;
    if (typeof hapticsImpact === 'function') {
      void hapticsImpact({ style: 'LIGHT' });
      return;
    }
  } catch {
    // ignore Capacitor plugin absence
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(14);
    }
  } catch {
    // ignore unsupported vibration
  }
}

interface ComputedMetricDisplay {
  ringValue: number;
  centerContent?: React.ReactNode;
  sublabel: React.ReactNode;
  pickerPreview: string;
  onTap: () => void;
}

export const HomeMetricsGrid: React.FC<{ className?: string }> = ({ className = '' }) => {
  const {
    homeMetrics,
    removeHomeMetric,
    toggleHomeMetric,
    sleepTelemetry,
    wearableSleepSessions,
    manualSleepLog,
    manualSleepLogs,
    vitalsTelemetry,
    dailyWellness,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    workoutLogs,
    navigateTo,
  } = useSomatra();

  const [isEditing, setIsEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const didLongPressRef = useRef(false);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      globalThis.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    startPointRef.current = null;
  }, []);

  useEffect(() => {
    return () => clearLongPress();
  }, [clearLongPress]);

  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pickerOpen) {
        setIsEditing(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditing, pickerOpen]);

  const startLongPress = useCallback(
    (clientX: number, clientY: number) => {
      clearLongPress();
      didLongPressRef.current = false;
      startPointRef.current = { x: clientX, y: clientY };
      longPressTimerRef.current = globalThis.setTimeout(() => {
        longPressTimerRef.current = null;
        didLongPressRef.current = true;
        triggerSubtleHaptic();
        setIsEditing((prev) => !prev);
      }, LONG_PRESS_DURATION_MS);
    },
    [clearLongPress]
  );

  const handleMoveCheck = useCallback(
    (clientX: number, clientY: number) => {
      const start = startPointRef.current;
      if (!start || longPressTimerRef.current === null) return;
      const dx = clientX - start.x;
      const dy = clientY - start.y;
      if (Math.hypot(dx, dy) > SCROLL_CANCEL_THRESHOLD_PX) {
        clearLongPress();
      }
    },
    [clearLongPress]
  );

  const todayKey = useMemo(() => getLocalDateKey(), []);

  // Unified 0–100 Sleep Score resolution (wearable or manual — includes cloud-synced sleep even without local wearable)
  const hasEffectiveWearableSleep =
    hasTelemetry ||
    (!isDemoMode && (Boolean(sleepTelemetry) || Object.keys(wearableSleepSessions).length > 0));

  const resolvedSleep = useMemo(() => {
    const wearableMap = { ...wearableSleepSessions };
    if (hasEffectiveWearableSleep && sleepTelemetry && sleepTelemetry.sessionDate) {
      wearableMap[sleepTelemetry.sessionDate] = sleepTelemetry;
    }
    const manualMap = { ...manualSleepLogs };
    if (manualSleepLog && manualSleepLog.sessionDate && !manualMap[manualSleepLog.sessionDate]) {
      manualMap[manualSleepLog.sessionDate] = manualSleepLog;
    }

    const todayResolved = resolveNightSleep(
      todayKey,
      wearableMap,
      manualMap,
      hasEffectiveWearableSleep
    );
    if (todayResolved) {
      return {
        score: todayResolved.score,
        durationMin: todayResolved.totalDurationMin,
      };
    }

    if (hasEffectiveWearableSleep && sleepTelemetry && sleepTelemetry.totalDurationMin > 0) {
      return {
        score: Math.max(0, Math.min(100, Math.round(sleepTelemetry.sleepScore))),
        durationMin: sleepTelemetry.totalDurationMin,
      };
    }

    if (manualSleepLog && manualSleepLog.totalDurationMin > 0) {
      return {
        score: computeEstimatedSleepScore(
          manualSleepLog.totalDurationMin,
          manualSleepLog.subjectiveRating
        ),
        durationMin: manualSleepLog.totalDurationMin,
      };
    }

    return null;
  }, [
    hasEffectiveWearableSleep,
    sleepTelemetry,
    wearableSleepSessions,
    manualSleepLog,
    manualSleepLogs,
    todayKey,
  ]);

  const todayActiveCalories = useMemo(() => {
    if (hasTelemetry && dailyWellness) return dailyWellness.activeCalories;
    return workoutLogs
      .filter((l) => toLocalDateKey(l.completedAt) === todayKey)
      .reduce((acc, l) => acc + (l.caloriesBurned ?? 0), 0);
  }, [hasTelemetry, dailyWellness, workoutLogs, todayKey]);

  const todayActiveMinutes = useMemo(() => {
    const totalSec = workoutLogs
      .filter((l) => toLocalDateKey(l.completedAt) === todayKey)
      .reduce((acc, l) => acc + Math.max(0, l.durationSec), 0);
    return Math.round(totalSec / 60);
  }, [workoutLogs, todayKey]);

  const metricsData = useMemo<Record<HomeMetricId, ComputedMetricDisplay>>(() => {
    const movePct = Math.min(100, Math.round((todayActiveCalories / 650) * 100));
    const activeMinPct = Math.min(100, Math.round((todayActiveMinutes / 30) * 100));

    const readiness = hasTelemetry ? (vitalsTelemetry?.readinessScore ?? null) : null;
    const hrv =
      hasTelemetry && vitalsTelemetry && vitalsTelemetry.hrvMs > 0
        ? Math.round(vitalsTelemetry.hrvMs)
        : null;
    const restingHr =
      hasTelemetry && vitalsTelemetry && vitalsTelemetry.restingHr > 0
        ? Math.round(vitalsTelemetry.restingHr)
        : null;
    const spo2Raw =
      (hasTelemetry || !isDemoMode) && (hasSensor('spo2') || !isDemoMode)
        ? vitalsTelemetry?.spo2Pct && vitalsTelemetry.spo2Pct > 0
          ? vitalsTelemetry.spo2Pct
          : sleepTelemetry?.avgSpo2 && sleepTelemetry.avgSpo2 > 0
            ? sleepTelemetry.avgSpo2
            : null
        : null;

    const hydrationMl = dailyWellness?.hydrationMl ?? 0;
    const hydrationGoalMl = dailyWellness?.hydrationGoalMl ?? 2500;
    const hydrationPct = Math.min(
      100,
      Math.round((hydrationMl / Math.max(1, hydrationGoalMl)) * 100)
    );
    const hydrationFormatted =
      hydrationMl >= 1000 ? `${(hydrationMl / 1000).toFixed(1)} L` : `${hydrationMl} ml`;

    const steps = dailyWellness?.steps ?? 0;
    const stepGoal = dailyWellness?.stepGoal ?? 10000;
    const stepsPct = Math.min(100, Math.round((steps / Math.max(1, stepGoal)) * 100));

    const rhrRingVal =
      restingHr !== null
        ? Math.max(25, Math.min(100, Math.round(100 - Math.max(0, restingHr - 45) * 1.1)))
        : 0;

    return {
      move: {
        ringValue: movePct,
        sublabel: <AnimatedNumber value={todayActiveCalories} suffix=" kcal" />,
        pickerPreview: `${todayActiveCalories.toLocaleString()} kcal`,
        onTap: () => navigateTo('14_performance'),
      },
      sleep: {
        ringValue: resolvedSleep ? resolvedSleep.score : 0,
        centerContent:
          resolvedSleep === null ? (
            <span className="font-mono-telemetry text-lg font-extrabold leading-none text-white">
              —
            </span>
          ) : undefined,
        sublabel: resolvedSleep ? formatMinutesToHm(resolvedSleep.durationMin) : 'Log Sleep',
        pickerPreview: resolvedSleep
          ? `${resolvedSleep.score}/100 · ${formatMinutesToHm(resolvedSleep.durationMin)}`
          : 'Not logged',
        onTap: () => navigateTo('21_sleep_overview'),
      },
      hrv: {
        ringValue: hrv !== null ? (readiness ?? Math.min(100, hrv)) : 0,
        centerContent:
          hrv === null ? (
            <span className="font-mono-telemetry text-lg font-extrabold leading-none text-white">
              —
            </span>
          ) : undefined,
        sublabel: hrv !== null ? <AnimatedNumber value={hrv} suffix=" ms" /> : 'Watch',
        pickerPreview: hrv !== null ? `${hrv} ms` : 'Wearable',
        onTap: () => navigateTo(hasTelemetry ? '23_vitals_hub' : '20_settings_pro'),
      },
      active_minutes: {
        ringValue: activeMinPct,
        centerContent: (
          <AnimatedNumber
            value={todayActiveMinutes}
            className="text-lg font-extrabold leading-none tracking-tight text-white"
          />
        ),
        sublabel: `${todayActiveMinutes} / 30m`,
        pickerPreview: `${todayActiveMinutes} min`,
        onTap: () => navigateTo('14_performance'),
      },
      resting_hr: {
        ringValue: rhrRingVal,
        centerContent:
          restingHr !== null ? (
            <AnimatedNumber
              value={restingHr}
              className="text-lg font-extrabold leading-none tracking-tight text-white"
            />
          ) : (
            <span className="font-mono-telemetry text-lg font-extrabold leading-none text-white">
              —
            </span>
          ),
        sublabel: restingHr !== null ? `${restingHr} bpm` : 'Watch',
        pickerPreview: restingHr !== null ? `${restingHr} bpm` : 'Wearable',
        onTap: () => navigateTo(hasTelemetry ? '23_vitals_hub' : '20_settings_pro'),
      },
      hydration: {
        ringValue: hydrationPct,
        centerContent: (
          <AnimatedNumber
            value={hydrationPct}
            suffix="%"
            className="text-base font-extrabold leading-none tracking-tight text-white"
          />
        ),
        sublabel: hydrationFormatted,
        pickerPreview: hydrationFormatted,
        onTap: () => navigateTo('24_daily_wellness'),
      },
      steps: {
        ringValue: stepsPct,
        centerContent: (
          <AnimatedNumber
            value={stepsPct}
            suffix="%"
            className="text-base font-extrabold leading-none tracking-tight text-white"
          />
        ),
        sublabel: <AnimatedNumber value={steps} />,
        pickerPreview: `${steps.toLocaleString()} steps`,
        onTap: () => navigateTo('24_daily_wellness'),
      },
      spo2: {
        ringValue: spo2Raw !== null ? Math.max(0, Math.min(100, Math.round(spo2Raw))) : 0,
        centerContent:
          spo2Raw !== null ? (
            <AnimatedNumber
              value={spo2Raw}
              decimals={spo2Raw % 1 !== 0 ? 1 : 0}
              className="text-lg font-extrabold leading-none tracking-tight text-white"
            />
          ) : (
            <span className="font-mono-telemetry text-lg font-extrabold leading-none text-white">
              —
            </span>
          ),
        sublabel:
          spo2Raw !== null
            ? `${spo2Raw % 1 !== 0 ? spo2Raw.toFixed(1) : Math.round(spo2Raw)}% O₂`
            : 'Watch',
        pickerPreview:
          spo2Raw !== null
            ? `${spo2Raw % 1 !== 0 ? spo2Raw.toFixed(1) : Math.round(spo2Raw)}%`
            : 'Wearable',
        onTap: () => navigateTo(hasTelemetry ? '23_vitals_hub' : '20_settings_pro'),
      },
    };
  }, [
    todayActiveCalories,
    todayActiveMinutes,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    vitalsTelemetry,
    sleepTelemetry,
    dailyWellness,
    resolvedSleep,
    navigateTo,
  ]);

  const canRemove = homeMetrics.length > HOME_METRICS_MIN;
  const canAddMore = homeMetrics.length < HOME_METRICS_MAX;

  return (
    <div className={`min-w-0 w-full space-y-3 ${className}`}>
      {/* Edit Mode Section Bar */}
      {isEditing && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SOMATRA_SPRING}
          className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-2"
        >
          <div className="min-w-0">
            <p className="truncate text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-200">
              Customize Metrics · {homeMetrics.length}/{HOME_METRICS_MAX}
            </p>
            <p className="text-[10px] text-slate-400">
              Tap × to remove or add up to {HOME_METRICS_MAX} rings
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!canAddMore && (
              <TactileButton
                type="button"
                onClick={() => setPickerOpen(true)}
                className="min-h-[34px] rounded-full border border-white/12 bg-white/8 px-3 py-1 text-xs font-bold text-slate-200 hover:bg-white/14"
              >
                Edit List
              </TactileButton>
            )}
            <TactileButton
              type="button"
              onClick={() => setIsEditing(false)}
              className="min-h-[34px] rounded-full bg-white px-3.5 py-1 text-xs font-extrabold text-[#0A0C10] shadow-sm hover:bg-slate-200"
            >
              Done
            </TactileButton>
          </div>
        </motion.div>
      )}

      {/* Frameless 3-Column Metric Rings Grid directly on #0A0C10 */}
      <div className="grid w-full min-w-0 grid-cols-3 gap-x-2 gap-y-4 sm:gap-4">
        {homeMetrics.map((metricId) => {
          const def = METRIC_DEF_MAP[metricId];
          const computed = metricsData[metricId];
          if (!def || !computed) return null;

          return (
            <motion.div
              key={metricId}
              layout
              transition={SOMATRA_SPRING}
              className="relative flex min-w-0 flex-col items-center"
            >
              <button
                type="button"
                aria-label={`${def.pickerTitle}${isEditing ? ' (editing)' : ''}`}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  startLongPress(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => handleMoveCheck(e.clientX, e.clientY)}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                onPointerLeave={clearLongPress}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) startLongPress(t.clientX, t.clientY);
                }}
                onTouchMove={(e) => {
                  const t = e.touches[0];
                  if (t) handleMoveCheck(t.clientX, t.clientY);
                }}
                onTouchEnd={clearLongPress}
                onTouchCancel={clearLongPress}
                onClick={() => {
                  if (didLongPressRef.current) {
                    didLongPressRef.current = false;
                    return;
                  }
                  if (isEditing) return;
                  computed.onTap();
                }}
                className={`flex w-full min-w-0 select-none flex-col items-center justify-center rounded-2xl px-1 py-2 transition active:scale-[0.97] sm:px-2 sm:py-2.5 ${
                  isEditing
                    ? 'border border-dashed border-white/15 bg-white/[0.02]'
                    : 'bg-transparent hover:bg-white/[0.03]'
                }`}
              >
                <GlowingRing
                  value={computed.ringValue}
                  size={84}
                  strokeWidth={6}
                  domain={def.domain}
                  centerContent={computed.centerContent}
                />
                <span className="mt-2 max-w-full truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {def.shortLabel}
                </span>
                <p
                  className={`mt-0.5 max-w-full truncate font-mono-telemetry text-[11px] font-bold sm:text-xs ${def.accentClass}`}
                >
                  {computed.sublabel}
                </p>
              </button>

              {/* Remove Badge in Edit Mode */}
              {isEditing && canRemove && (
                <motion.button
                  type="button"
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.5, opacity: 0 }}
                  transition={SOMATRA_SPRING}
                  aria-label={`Remove ${def.pickerTitle}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerSubtleHaptic();
                    removeHomeMetric(metricId);
                  }}
                  className="absolute right-0.5 top-0.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-[#EF233C] text-white shadow-md ring-2 ring-[#0A0C10] transition hover:bg-[#dc1e35] active:scale-90"
                >
                  <X className="h-3.5 w-3.5 stroke-[2.75]" />
                </motion.button>
              )}
            </motion.div>
          );
        })}

        {/* + Add Metric Dashed Tile in Edit Mode */}
        {isEditing && canAddMore && (
          <motion.button
            layout
            type="button"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={SOMATRA_SPRING}
            onClick={() => setPickerOpen(true)}
            className="flex min-h-[132px] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-white/[0.02] px-2 py-3 text-center transition hover:border-[#00F5A0]/50 hover:bg-[#00F5A0]/[0.05] active:scale-[0.97]"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-white/25 bg-white/[0.04] text-[#00F5A0]">
              <Plus className="h-5 w-5" />
            </span>
            <span className="text-[11px] font-bold text-slate-200">Add Metric</span>
          </motion.button>
        )}
      </div>

      {/* Compact Metric Picker Bottom Sheet */}
      <GlassBottomSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Customize Home Metrics"
        subtitle={`Choose ${HOME_METRICS_MIN}–${HOME_METRICS_MAX} rings to pin on Today's Training Hub (${homeMetrics.length}/${HOME_METRICS_MAX} active)`}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-2">
          {HOME_METRIC_CATALOG.map((def) => {
            const Icon = def.icon;
            const isSelected = homeMetrics.includes(def.id);
            const isDisabled =
              (isSelected && homeMetrics.length <= HOME_METRICS_MIN) ||
              (!isSelected && homeMetrics.length >= HOME_METRICS_MAX);
            const preview = metricsData[def.id]?.pickerPreview ?? '—';

            return (
              <button
                key={def.id}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  triggerSubtleHaptic();
                  toggleHomeMetric(def.id);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                  isSelected
                    ? 'border-[#00F5A0]/40 bg-[#00F5A0]/[0.07]'
                    : 'border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
                } ${isDisabled ? 'cursor-not-allowed opacity-45' : ''}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] ${def.accentClass}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{def.pickerTitle}</p>
                    <p className="truncate text-[11px] text-slate-400">{def.pickerSubtitle}</p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="font-mono-telemetry text-[11px] font-semibold text-slate-300">
                    {preview}
                  </span>
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full border transition ${
                      isSelected
                        ? 'border-[#00F5A0] bg-[#00F5A0] text-[#07090E]'
                        : 'border-white/20 bg-white/[0.04] text-slate-400'
                    }`}
                  >
                    {isSelected ? (
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end">
          <TactileButton
            type="button"
            onClick={() => setPickerOpen(false)}
            className="min-h-[42px] rounded-xl bg-white px-5 py-2 text-xs font-extrabold text-[#0A0C10] hover:bg-slate-200"
          >
            Done
          </TactileButton>
        </div>
      </GlassBottomSheet>
    </div>
  );
};
