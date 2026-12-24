import React, { useEffect, useId, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Brain,
  Calendar,
  ChevronRight,
  Clock,
  Droplets,
  Flame,
  Footprints,
  HeartPulse,
  Info,
  Minus,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Thermometer,
  TrendingUp,
  Watch,
  Wind,
  Zap,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import { useEntitlement } from '../services/entitlement';
import {
  countUnlockedCapabilities,
  SENSOR_CAPABILITY_LABELS,
  WEARABLE_PROVIDERS_CATALOG,
} from '../services/wearableAdapter';
import { formatDurationLabel, getLocalDateKey } from '../services/youtubeCatalog';
import type {
  HealthSubTabId,
  HrZoneDistribution,
  SleepStageType,
  WorkoutLogEntry,
} from '../types/somatra';
import {
  AnimatedNumber,
  AnimatedTelemetryChart,
  GlowingRing,
  SensorCapabilityCard,
  SOMATRA_SPRING,
  TactileButton,
} from '../components/motion/MotionPrimitives';
import { WearableCapabilitySwitcher } from '../components/shared/WearableCapabilityBar';
import { WorkoutBreakdownSheet } from '../components/shared/WorkoutBreakdownSheet';
import { LogSleepSheet } from '../components/shared/LogSleepSheet';
import {
  computeCircadianConsistency,
  computeSleepDebt7d,
  DEFAULT_SLEEP_GOAL_MIN,
  deriveOvernightDiagnostics,
  formatMinutesToHm,
  formatSignedMinutesToHm,
  getSleepScoreTier,
  resolveNightSleep,
} from '../services/sleepAnalytics';

const HEALTH_SEGMENTS: Array<{ id: HealthSubTabId; label: string }> = [
  { id: 'sleep', label: 'Sleep' },
  { id: 'vitals', label: 'Vitals' },
  { id: 'training', label: 'Training' },
];

const STAGE_Y_MAP: Record<SleepStageType, { row: number; color: string }> = {
  Awake: { row: 0, color: '#F59E0B' },
  REM: { row: 1, color: '#A855F7' },
  Core: { row: 2, color: '#6366F1' },
  Deep: { row: 3, color: '#38BDF8' },
};

function toLocalDateKey(isoStr: string): string {
  const parsed = new Date(isoStr);
  return Number.isNaN(parsed.getTime()) ? isoStr.slice(0, 10) : getLocalDateKey(parsed);
}

function formatMidpointTimeLabel(bedtimeLabel: string, totalDurationMin: number): string {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(bedtimeLabel.trim());
  if (!m || totalDurationMin <= 0) return 'Midpoint';
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = m[3]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  const startTotalMin = hour * 60 + minute;
  const midTotalMin = (startTotalMin + Math.round(totalDurationMin / 2)) % 1440;
  const midH24 = Math.floor(midTotalMin / 60);
  const midM = midTotalMin % 60;
  const suffix = midH24 >= 12 ? 'PM' : 'AM';
  const midH12 = midH24 % 12 || 12;
  return `${midH12}:${String(midM).padStart(2, '0')} ${suffix}`;
}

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

const ConnectedDeviceBadge: React.FC = () => {
  const { activeWearableId, navigateTo } = useSomatra();
  const meta = WEARABLE_PROVIDERS_CATALOG[activeWearableId];
  const counts = countUnlockedCapabilities(activeWearableId);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#11141B] px-4 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EF233C]/15 text-[#EF233C]">
          <Watch className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-white">{meta.name} · Connected</p>
          <p className="truncate text-[11px] text-slate-400">
            {meta.bridgeLabel} · {counts.unlocked}/{counts.total} sensors active
          </p>
        </div>
      </div>
      <TactileButton
        type="button"
        onClick={() => navigateTo('20_settings_pro')}
        className="shrink-0 rounded-xl bg-white/8 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/14"
      >
        Manage Device
      </TactileButton>
    </div>
  );
};

/* ──────────────────────────────────────────────────────────────────────────
 * SEGMENT 1: SLEEP (Calendar Rings, Hero Score, Hypnogram, Biometrics & Bank)
 * ────────────────────────────────────────────────────────────────────────── */
const MiniSleepDayRing: React.FC<{
  dayNumber: number;
  score: number | null;
  isSelected: boolean;
}> = ({ dayNumber, score, isSelected }) => {
  const size = 34;
  const strokeWidth = 2.75;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const hasScore = score !== null;
  const clamped = hasScore ? Math.max(0, Math.min(100, score)) : 0;
  const dashOffset = circumference * (1 - clamped / 100);
  const strokeColor = hasScore ? getSleepScoreTier(clamped).ringColor : 'transparent';

  return (
    <div className="relative flex h-[34px] w-[34px] items-center justify-center">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.10)"
          strokeWidth={strokeWidth}
        />
        {hasScore && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
      <span
        className={`absolute font-mono-telemetry text-[11px] font-extrabold leading-none ${
          isSelected ? 'text-white' : hasScore ? 'text-slate-100' : 'text-slate-400'
        }`}
      >
        {dayNumber}
      </span>
    </div>
  );
};

const HeroSleepScoreRing: React.FC<{
  score: number | null;
  isEstimated: boolean;
}> = ({ score, isEstimated }) => {
  const glowId = useId();
  const size = 136;
  const strokeWidth = 10;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const hasScore = score !== null;
  const clamped = hasScore ? Math.max(0, Math.min(100, score)) : 0;
  const dashOffset = circumference * (1 - clamped / 100);
  const tier = hasScore ? getSleepScoreTier(clamped) : null;

  return (
    <div
      className="relative inline-flex aspect-square w-full items-center justify-center select-none"
      style={{ maxWidth: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90 overflow-visible">
        <defs>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={strokeWidth}
        />
        {hasScore && tier && (
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={tier.ringColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
            filter={`url(#${glowId})`}
          />
        )}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        {hasScore ? (
          <>
            <AnimatedNumber
              value={clamped}
              className="text-3xl font-extrabold leading-none tracking-tight text-white"
            />
            <span className="mt-1 text-[9px] font-bold uppercase tracking-widest text-slate-400">
              Sleep Score
            </span>
            {isEstimated && (
              <span className="mt-1 rounded-full bg-white/8 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-slate-300 ring-1 ring-white/10">
                Estimated
              </span>
            )}
          </>
        ) : (
          <>
            <span className="font-mono-telemetry text-3xl font-extrabold leading-none text-slate-500">
              —
            </span>
            <span className="mt-1 text-[9px] font-bold uppercase tracking-widest text-slate-500">
              Sleep Score
            </span>
          </>
        )}
      </div>
    </div>
  );
};

const HeroSleepDebtRing: React.FC<{
  sleepDebt: ReturnType<typeof computeSleepDebt7d>;
}> = ({ sleepDebt }) => {
  const glowId = useId();
  const size = 136;
  const strokeWidth = 10;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;

  const hasDebtData = sleepDebt !== null;
  const pct = hasDebtData
    ? Math.max(
        6,
        Math.min(
          100,
          Math.round((sleepDebt.totalLoggedMin / Math.max(1, sleepDebt.totalGoalMin)) * 100)
        )
      )
    : 0;
  const dashOffset = circumference * (1 - pct / 100);
  const isDebt = hasDebtData && sleepDebt.balanceMin < -15;
  const isSurplus = hasDebtData && sleepDebt.balanceMin > 15;
  const ringColor = isDebt ? '#EF233C' : isSurplus ? '#10B981' : '#E2E8F0';
  const trackColor = isDebt
    ? 'rgba(239,35,60,0.14)'
    : isSurplus
      ? 'rgba(16,185,129,0.14)'
      : 'rgba(255,255,255,0.08)';
  const statusLabel = isDebt ? 'Sleep Debt' : isSurplus ? 'Surplus' : 'On Target';
  const formattedBalance = hasDebtData
    ? isDebt || isSurplus
      ? formatSignedMinutesToHm(sleepDebt.balanceMin)
      : '0m'
    : '—';

  return (
    <div
      className="relative inline-flex aspect-square w-full items-center justify-center select-none"
      style={{ maxWidth: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90 overflow-visible">
        <defs>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        {hasDebtData && (
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
            filter={`url(#${glowId})`}
          />
        )}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        {hasDebtData ? (
          <>
            <span
              className={`font-mono-telemetry text-xl font-extrabold leading-none tracking-tight sm:text-2xl ${
                isDebt ? 'text-[#EF233C]' : isSurplus ? 'text-[#10B981]' : 'text-[#E2E8F0]'
              }`}
            >
              {formattedBalance}
            </span>
            <span
              className={`mt-1.5 text-[9px] font-bold uppercase tracking-widest ${
                isDebt ? 'text-[#EF233C]' : isSurplus ? 'text-[#10B981]' : 'text-[#E2E8F0]'
              }`}
            >
              {statusLabel}
            </span>
            <span className="mt-0.5 font-mono-telemetry text-[9px] font-semibold text-slate-500">
              {sleepDebt.trackedDays}/7 nights
            </span>
          </>
        ) : (
          <>
            <span className="font-mono-telemetry text-3xl font-extrabold leading-none text-slate-500">
              —
            </span>
            <span className="mt-1 text-[9px] font-bold uppercase tracking-widest text-slate-500">
              Sleep Debt
            </span>
          </>
        )}
      </div>
    </div>
  );
};

function formatSelectedDateHeading(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Last Night · Today';
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

const HealthSleepSection: React.FC<{
  logSheetOpen: boolean;
  setLogSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
}> = ({ logSheetOpen, setLogSheetOpen }) => {
  const {
    sleepTelemetry,
    wearableSleepSessions,
    manualSleepLogs,
    saveManualSleepLog,
    vitalsTelemetry,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    isWearableConnected,
    openProPaywall,
    navigateTo,
  } = useSomatra();
  const hasPro = useEntitlement('pro');

  const todayKey = useMemo(() => getLocalDateKey(), []);
  const [calendarMode, setCalendarMode] = useState<'week' | 'month'>('week');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  // Combine latest wearable sleep telemetry into the session map (strictly keyed by its real sessionDate)
  const effectiveWearableMap = useMemo(() => {
    if (!hasTelemetry) return {};
    const map: Record<string, typeof sleepTelemetry extends infer T ? NonNullable<T> : never> = {
      ...wearableSleepSessions,
    };
    if (sleepTelemetry && sleepTelemetry.sessionDate) {
      map[sleepTelemetry.sessionDate] = sleepTelemetry;
    }
    return map;
  }, [hasTelemetry, wearableSleepSessions, sleepTelemetry]);

  // Build 28-day Sleep Calendar ending today
  const calendarDays = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 28 }, (_, i) => {
      const offsetFromToday = 27 - i;
      const d = new Date(today);
      d.setDate(today.getDate() - offsetFromToday);
      const dateKey = getLocalDateKey(d);
      const resolved = resolveNightSleep(
        dateKey,
        effectiveWearableMap,
        manualSleepLogs,
        hasTelemetry
      );
      return {
        dateKey,
        dayNumber: d.getDate(),
        weekdayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
        isToday: dateKey === todayKey,
        resolved,
      };
    });
  }, [effectiveWearableMap, manualSleepLogs, hasTelemetry, todayKey]);

  const displayedDays = calendarMode === 'week' ? calendarDays.slice(-7) : calendarDays;

  const selectedNight = useMemo(
    () =>
      resolveNightSleep(selectedDateKey, effectiveWearableMap, manualSleepLogs, hasTelemetry),
    [selectedDateKey, effectiveWearableMap, manualSleepLogs, hasTelemetry]
  );

  const selectedWearable = selectedNight?.wearable ?? null;
  const hasWearableStages = Boolean(
    selectedWearable &&
      hasSensor('sleepStages') &&
      selectedWearable.hypnogram.length > 0
  );

  const sleepDebt = useMemo(
    () =>
      computeSleepDebt7d(
        effectiveWearableMap,
        manualSleepLogs,
        hasTelemetry,
        DEFAULT_SLEEP_GOAL_MIN
      ),
    [effectiveWearableMap, manualSleepLogs, hasTelemetry]
  );

  const circadian = useMemo(
    () => computeCircadianConsistency(effectiveWearableMap, manualSleepLogs, hasTelemetry),
    [effectiveWearableMap, manualSleepLogs, hasTelemetry]
  );

  const diagnostics = useMemo(() => deriveOvernightDiagnostics(selectedNight), [selectedNight]);

  // Hypnogram SVG geometry (only populated when real wearable stages exist)
  const svgWidth = 560;
  const rowY = [22, 56, 90, 124];
  const { segmentsSvg, connectorPath, stageTotals, totalStageMin, midpointLabel } = useMemo(() => {
    if (!hasWearableStages || !selectedWearable) {
      return {
        segmentsSvg: [] as Array<{
          x: number;
          w: number;
          y: number;
          stage: SleepStageType;
          color: string;
        }>,
        connectorPath: '',
        stageTotals: { Awake: 0, REM: 0, Core: 0, Deep: 0 } as Record<SleepStageType, number>,
        totalStageMin: 0,
        midpointLabel: '—',
      };
    }

    const total = selectedWearable.hypnogram.reduce((acc, s) => acc + s.durationMin, 0);
    let cursorX = 0;
    const segs: Array<{
      x: number;
      w: number;
      y: number;
      stage: SleepStageType;
      color: string;
    }> = [];

    if (total > 0) {
      for (const seg of selectedWearable.hypnogram) {
        const w = (seg.durationMin / total) * svgWidth;
        const meta = STAGE_Y_MAP[seg.stage];
        segs.push({
          x: cursorX,
          w,
          y: rowY[meta.row],
          stage: seg.stage,
          color: meta.color,
        });
        cursorX += w;
      }
    }

    const path = segs
      .map((s, idx) => {
        const startCmd = idx === 0 ? `M ${s.x.toFixed(1)} ${s.y}` : `L ${s.x.toFixed(1)} ${s.y}`;
        return `${startCmd} L ${(s.x + s.w).toFixed(1)} ${s.y}`;
      })
      .join(' ');

    return {
      segmentsSvg: segs,
      connectorPath: path,
      stageTotals: selectedWearable.stageTotalsMin,
      totalStageMin: total,
      midpointLabel: formatMidpointTimeLabel(
        selectedWearable.bedtimeLabel,
        selectedWearable.totalDurationMin
      ),
    };
  }, [hasWearableStages, selectedWearable]);

  // Real wearable biometrics for the selected night (never fabricated; manual-only stays null -> '—')
  const selectedVitalsForDate =
    hasTelemetry && vitalsTelemetry && vitalsTelemetry.recordedDate === selectedDateKey
      ? vitalsTelemetry
      : null;

  const overnightAvgHr =
    selectedWearable && hasSensor('continuousHr') && selectedWearable.avgHr > 0
      ? selectedWearable.avgHr
      : null;
  const overnightLowHr =
    selectedWearable && hasSensor('continuousHr') && selectedWearable.lowestHr > 0
      ? selectedWearable.lowestHr
      : null;
  const overnightHrv =
    selectedWearable && hasSensor('hrv')
      ? selectedWearable.avgHrvMs && selectedWearable.avgHrvMs > 0
        ? selectedWearable.avgHrvMs
        : selectedVitalsForDate && selectedVitalsForDate.hrvMs > 0
          ? selectedVitalsForDate.hrvMs
          : null
      : null;
  const overnightSpo2 =
    selectedWearable && hasSensor('spo2') && selectedWearable.avgSpo2 > 0
      ? selectedWearable.avgSpo2
      : null;
  const overnightRespRate =
    selectedWearable && hasSensor('respiratoryRate')
      ? selectedWearable.respiratoryRate && selectedWearable.respiratoryRate > 0
        ? selectedWearable.respiratoryRate
        : selectedVitalsForDate && selectedVitalsForDate.respiratoryRate > 0
          ? selectedVitalsForDate.respiratoryRate
          : null
      : null;

  const restorativePct =
    hasWearableStages && totalStageMin > 0
      ? Math.round(((stageTotals.Deep + stageTotals.REM) / totalStageMin) * 100)
      : null;

  const scoreTier = selectedNight ? getSleepScoreTier(selectedNight.score) : null;
  const waitingForSync = !isDemoMode && isWearableConnected && !sleepTelemetry;

  return (
    <div className="w-full max-w-full space-y-4 overflow-x-hidden">
      {waitingForSync && (
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#11141B] px-4 py-3 text-xs text-slate-200">
          <Watch className="h-4 w-4 shrink-0 text-[#EF233C]" />
          <span>
            <strong>Waiting for wearable sync:</strong> No overnight sleep session has synced yet.
            Use <strong>+ Log</strong> to record sleep manually.
          </span>
        </div>
      )}

      {/* 1. Hero Sleep Score Ring + Sleep Debt Ring & Nightly Summary Card (Very Top) */}
      <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {formatSelectedDateHeading(selectedDateKey, todayKey)}
            </p>
            <h2 className="mt-0.5 text-sm font-extrabold text-white">Nightly Breakdown</h2>
          </div>

          <div className="flex shrink-0 items-center">
            {selectedNight && scoreTier ? (
              <span
                className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${scoreTier.pillClass}`}
              >
                {scoreTier.label}
              </span>
            ) : (
              <span className="rounded-full bg-white/[0.05] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 ring-1 ring-white/8">
                Untracked
              </span>
            )}
          </div>
        </div>

        {/* Dual Hero Rings: Night's Sleep Score + 7-Day Sleep Debt */}
        <div className="mt-4 grid grid-cols-2 items-start gap-3">
          <div className="flex flex-col items-center text-center">
            <HeroSleepScoreRing
              score={selectedNight ? selectedNight.score : null}
              isEstimated={Boolean(selectedNight?.isEstimated)}
            />
            <p className="mt-2.5 font-mono-telemetry text-[11px] font-semibold text-slate-300">
              {selectedNight
                ? `${selectedNight.bedtimeLabel} → ${selectedNight.wakeTimeLabel}`
                : 'No sleep logged'}
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            <HeroSleepDebtRing sleepDebt={sleepDebt} />
            <p className="mt-2.5 font-mono-telemetry text-[11px] font-semibold text-slate-400">
              {sleepDebt
                ? `Avg ${formatMinutesToHm(sleepDebt.avgDurationMin)} · Goal ${formatMinutesToHm(DEFAULT_SLEEP_GOAL_MIN)}`
                : `7-day balance · Goal ${formatMinutesToHm(DEFAULT_SLEEP_GOAL_MIN)}`}
            </p>
          </div>
        </div>

        {/* Tags (when tracked) or Inline Empty-State Prompts (when untracked) */}
        {selectedNight ? (
          selectedNight.tags.length > 0 && (
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {selectedNight.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-white/10 bg-[#0A0C10] px-2.5 py-0.5 text-[10px] font-bold text-slate-300"
                >
                  {tag}
                </span>
              ))}
            </div>
          )
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <TactileButton
              type="button"
              onClick={() => setLogSheetOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#0A0C10]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              Log Sleep
            </TactileButton>
            <TactileButton
              type="button"
              onClick={() => navigateTo('20_settings_pro')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/12 bg-[#0A0C10] px-3.5 py-1.5 text-xs font-bold text-slate-200 hover:border-white/25 hover:text-white"
            >
              <Watch className="h-3.5 w-3.5 text-[#EF233C]" />
              Connect Wearable
            </TactileButton>
          </div>
        )}

        {/* 3 Nightly Summary Stats */}
        <div className="mt-4 grid grid-cols-3 gap-2.5 border-t border-white/8 pt-4">
          <div className="rounded-xl bg-[#0A0C10]/80 p-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Time Asleep
            </p>
            <p className="mt-1 font-mono-telemetry text-sm font-extrabold text-white sm:text-base">
              {selectedNight ? formatMinutesToHm(selectedNight.totalDurationMin) : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-[#0A0C10]/80 p-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Efficiency
            </p>
            <p className="mt-1 font-mono-telemetry text-sm font-extrabold text-white sm:text-base">
              {selectedNight && selectedNight.efficiencyPct !== null
                ? `${selectedNight.efficiencyPct}%`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-[#0A0C10]/80 p-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {selectedNight?.source === 'manual' ? 'Quality' : 'Restorative'}
            </p>
            <p className="mt-1 font-mono-telemetry text-sm font-extrabold text-white sm:text-base">
              {restorativePct !== null
                ? `${restorativePct}%`
                : selectedNight?.subjectiveRating != null
                  ? `${selectedNight.subjectiveRating}/5`
                  : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* 3. Sleep Stages Hypnogram Card (Structured & Ready, Empty Until Wearable Stages Exist) */}
      <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Sleep Stages</h3>
            <p className="text-[11px] text-slate-400">
              {hasWearableStages && selectedWearable
                ? `${selectedWearable.bedtimeLabel} → ${selectedWearable.wakeTimeLabel}`
                : 'Awake · REM · Core · Deep timeline'}
            </p>
          </div>
          {!hasPro ? (
            <button
              type="button"
              onClick={() => openProPaywall('Sleep Stages & Hypnogram')}
              className="rounded-full bg-[#EF233C]/15 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#EF233C] ring-1 ring-[#EF233C]/35 transition hover:bg-[#EF233C]/25"
            >
              Pro · Unlock Stages
            </button>
          ) : (
            <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-bold text-slate-400 ring-1 ring-white/8">
              {hasWearableStages ? 'Wearable Synced' : 'Wearable Sensor'}
            </span>
          )}
        </div>

        {/* Hypnogram Timeline Grid */}
        <div className="relative flex items-center gap-2 sm:gap-3">
          <div className="flex w-10 shrink-0 flex-col justify-between space-y-4 text-[10px] font-bold text-slate-500">
            <span>Awake</span>
            <span>REM</span>
            <span>Core</span>
            <span>Deep</span>
          </div>

          <div className="relative min-w-0 flex-1">
            <svg viewBox={`0 0 ${svgWidth} 148`} className="h-32 w-full overflow-visible sm:h-36">
              {rowY.map((y) => (
                <line
                  key={y}
                  x1={0}
                  x2={svgWidth}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeDasharray="4 4"
                />
              ))}
              {hasWearableStages && (
                <>
                  <motion.path
                    d={connectorPath}
                    fill="none"
                    stroke="rgba(226, 232, 240, 0.35)"
                    strokeWidth="2"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                  />
                  {segmentsSvg.map((seg, i) => (
                    <motion.rect
                      key={`${seg.stage}-${i}`}
                      x={seg.x + 1}
                      y={seg.y - 8}
                      width={Math.max(4, seg.w - 2)}
                      height={16}
                      rx={6}
                      fill={seg.color}
                      initial={{ scaleX: 0, opacity: 0 }}
                      animate={{ scaleX: 1, opacity: 0.92 }}
                      transition={{ delay: i * 0.025, duration: 0.25 }}
                    />
                  ))}
                </>
              )}
            </svg>

            {!hasWearableStages && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="rounded-full border border-white/12 bg-[#0A0C10]/90 px-3 py-1.5 text-[11px] font-bold text-slate-300 shadow-lg backdrop-blur-sm">
                  Requires wearable sleep stages
                </span>
              </div>
            )}

            <div className="mt-1 flex justify-between font-mono-telemetry text-[10px] text-slate-500">
              <span>{hasWearableStages && selectedWearable ? selectedWearable.bedtimeLabel : '—'}</span>
              <span>{hasWearableStages ? midpointLabel : '—'}</span>
              <span>{hasWearableStages && selectedWearable ? selectedWearable.wakeTimeLabel : '—'}</span>
            </div>
          </div>
        </div>

        {/* 4-Row Stage Breakdown Bars */}
        <div className="mt-4 space-y-2.5 border-t border-white/8 pt-4">
          {(['Awake', 'REM', 'Core', 'Deep'] as SleepStageType[]).map((stage) => {
            const mins = hasWearableStages ? stageTotals[stage] : 0;
            const pct =
              hasWearableStages && totalStageMin > 0 ? Math.round((mins / totalStageMin) * 100) : 0;
            return (
              <div key={stage} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 font-semibold text-slate-300">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: STAGE_Y_MAP[stage].color }}
                    />
                    {stage}
                  </span>
                  <span className="font-mono-telemetry text-[11px] font-bold text-slate-300">
                    {hasWearableStages ? `${formatMinutesToHm(mins)} · ${pct}%` : '0m / —'}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: hasWearableStages ? `${pct}%` : '0%' }}
                    transition={SOMATRA_SPRING}
                    className="h-full rounded-full"
                    style={{ backgroundColor: STAGE_Y_MAP[stage].color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Overnight Biometrics Grid (grid-cols-2 gap-3 — Always Clean '—' Until Wearable Synced) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-400">Overnight HR</span>
            <HeartPulse className="h-4 w-4 text-[#EF233C]" />
          </div>
          <p className="my-2 font-mono-telemetry text-xl font-extrabold text-white sm:text-2xl">
            {overnightAvgHr !== null ? (
              <>
                <AnimatedNumber value={overnightAvgHr} />{' '}
                <span className="text-xs font-semibold text-slate-400">bpm</span>
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="text-[11px] text-slate-500">
            {overnightLowHr !== null ? `Lowest ${overnightLowHr} bpm · Optical HR` : 'Optical HR'}
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-400">Overnight HRV</span>
            <Activity className="h-4 w-4 text-white" />
          </div>
          <p className="my-2 font-mono-telemetry text-xl font-extrabold text-white sm:text-2xl">
            {overnightHrv !== null ? (
              <>
                <AnimatedNumber value={overnightHrv} />{' '}
                <span className="text-xs font-semibold text-slate-400">ms</span>
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="text-[11px] text-slate-500">Optical HRV</p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-400">Blood Oxygen (SpO2)</span>
            <Wind className="h-4 w-4 text-sky-400" />
          </div>
          <p className="my-2 font-mono-telemetry text-xl font-extrabold text-white sm:text-2xl">
            {overnightSpo2 !== null ? (
              <AnimatedNumber value={overnightSpo2} decimals={1} suffix="%" />
            ) : (
              '—'
            )}
          </p>
          <p className="text-[11px] text-slate-500">Pulse Oximeter</p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-400">Respiratory Rate</span>
            <Wind className="h-4 w-4 text-slate-300" />
          </div>
          <p className="my-2 font-mono-telemetry text-xl font-extrabold text-white sm:text-2xl">
            {overnightRespRate !== null ? (
              <>
                <AnimatedNumber value={overnightRespRate} decimals={1} />{' '}
                <span className="text-xs font-semibold text-slate-400">br/min</span>
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="text-[11px] text-slate-500">Optical Resp</p>
        </div>
      </div>

      {/* 4. Sleep Calendar (Week / Month) & Circadian Consistency */}
      <div className="grid gap-4 md:grid-cols-12">
        {/* Sleep Calendar with Per-Day Mini Sleep Rings */}
        <div className="w-full max-w-full min-w-0 overflow-x-hidden rounded-2xl border border-white/10 bg-[#11141B] p-4 md:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-sm font-bold text-white">
              <Calendar className="h-4 w-4 shrink-0 text-[#EF233C]" />
              <span className="truncate">Sleep Calendar</span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="flex rounded-lg border border-white/10 bg-[#0A0C10] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setCalendarMode('week')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    calendarMode === 'week'
                      ? 'bg-white text-[#0A0C10]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Week
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarMode('month')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    calendarMode === 'month'
                      ? 'bg-white text-[#0A0C10]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Month
                </button>
              </div>
            </div>
          </div>

          <div className="grid w-full grid-cols-7 gap-1 sm:gap-1.5">
            {displayedDays.map((day) => {
              const isSelected = day.dateKey === selectedDateKey;
              const dayScore = day.resolved ? day.resolved.score : null;
              return (
                <TactileButton
                  key={day.dateKey}
                  type="button"
                  onClick={() => setSelectedDateKey(day.dateKey)}
                  aria-label={`${day.weekdayShort} ${day.dayNumber}, ${
                    dayScore !== null ? `Sleep score ${dayScore}` : 'No sleep logged'
                  }`}
                  className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border py-1.5 transition ${
                    isSelected
                      ? 'border-[#EF233C] bg-[#EF233C]/12 text-white'
                      : dayScore !== null
                        ? 'border-white/10 bg-white/[0.03] text-white hover:border-white/20'
                        : 'border-white/[0.05] bg-[#0A0C10]/60 text-slate-400 hover:border-white/12'
                  }`}
                >
                  <span
                    className={`text-[9px] font-bold uppercase ${
                      day.isToday ? 'text-[#EF233C]' : 'text-slate-500'
                    }`}
                  >
                    {day.weekdayShort.slice(0, 3)}
                  </span>
                  <MiniSleepDayRing
                    dayNumber={day.dayNumber}
                    score={dayScore}
                    isSelected={isSelected}
                  />
                </TactileButton>
              );
            })}
          </div>
        </div>

        {/* Circadian Consistency & Ideal Wind-Down */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5 md:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Circadian Rhythm
              </p>
              <h3 className="mt-0.5 text-sm font-extrabold text-white">
                Consistency &amp; Ideal Wind-Down
              </h3>
            </div>
            <Clock className="h-4 w-4 text-[#EF233C]" />
          </div>

          {circadian.ready && circadian.consistencyPct !== null ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-mono-telemetry text-2xl font-extrabold text-white">
                  {circadian.consistencyPct}%
                </p>
                <span className="text-xs text-slate-400">
                  Avg bedtime <strong className="text-white">{circadian.avgBedtimeLabel}</strong>{' '}
                  (±{circadian.stdDevMin}m)
                </span>
              </div>

              <div className="rounded-xl border border-white/8 bg-[#0A0C10]/80 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Tonight&apos;s Ideal Wind-Down Window
                </p>
                <p className="mt-1 font-mono-telemetry text-sm font-extrabold text-white">
                  {circadian.windDownStartLabel} — {circadian.windDownEndLabel}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-mono-telemetry text-2xl font-extrabold text-slate-500">—</p>
                <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 font-mono-telemetry text-[10px] font-bold text-slate-400">
                  {circadian.trackedNights} / {circadian.requiredNights} nights
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Track {circadian.requiredNights} nights of sleep to unlock bedtime consistency and
                tonight&apos;s ideal wind-down window.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 6. Overnight Diagnostics & Insights Card */}
      <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#EF233C]" />
            <h3 className="text-sm font-extrabold text-white">
              Overnight Diagnostics &amp; Insights
            </h3>
          </div>
          {!hasPro && (
            <button
              type="button"
              onClick={() => openProPaywall('Overnight Diagnostics & Alerts')}
              className="rounded-full bg-[#EF233C]/15 px-3 py-1 text-[11px] font-extrabold text-[#EF233C] ring-1 ring-[#EF233C]/35 transition hover:bg-[#EF233C]/25"
            >
              Unlock with Pro
            </button>
          )}
        </div>

        {diagnostics.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {diagnostics.map((flag) => {
              const isWatch = flag.severity !== 'optimal';
              return (
                <div
                  key={flag.id}
                  className="flex flex-col justify-between space-y-3 rounded-xl border border-white/8 bg-[#0A0C10]/80 p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                          isWatch
                            ? 'bg-[#EF233C]/15 text-[#EF233C]'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {isWatch ? 'Pattern Watch' : 'Optimal'}
                      </span>
                      {isWatch ? (
                        <AlertTriangle className="h-4 w-4 text-[#EF233C]" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-emerald-400" />
                      )}
                    </div>
                    <h4 className="mt-2 text-sm font-bold text-white">{flag.title}</h4>
                    <p className="mt-0.5 font-mono-telemetry text-xs font-bold text-slate-300">
                      {flag.metricValue}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      {flag.explanation}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/[0.04] p-2.5 text-[11px] text-slate-200">
                    <strong className="text-[#EF233C]">Tonight:</strong> {flag.tonightAction}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.06] bg-[#0A0C10]/70 px-4 py-6 text-center">
            <Moon className="mx-auto h-5 w-5 text-slate-500" />
            <p className="mt-2 text-xs text-slate-400">
              Overnight diagnostics will appear here once sleep is tracked
            </p>
          </div>
        )}
      </div>

      {/* Wellness Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-white/8 bg-[#11141B] p-3.5 text-[11px] text-slate-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <p className="leading-relaxed">
          <strong className="text-slate-200">Wellness Note:</strong> Sleep pattern flags and
          overnight biometric metrics are for general wellness and recovery insights only—not
          medical advice or clinical diagnosis.
        </p>
      </div>

      {/* Sleek Bottom Sheet / Modal for Manual Sleep Logging */}
      <LogSleepSheet
        open={logSheetOpen}
        initialDate={selectedDateKey}
        existingLog={null}
        onClose={() => setLogSheetOpen(false)}
        onSave={(input) => {
          saveManualSleepLog(input);
          setSelectedDateKey(input.sessionDate);
        }}
      />
    </div>
  );
};

/* ──────────────────────────────────────────────────────────────────────────
 * SEGMENT 2: VITALS (7 Biomarkers + Daily Wellness Trackers)
 * ────────────────────────────────────────────────────────────────────────── */
const HealthVitalsSection: React.FC = () => {
  const {
    vitalsTelemetry,
    dailyWellness,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    isWearableConnected,
    addHydrationMl,
    addMindfulMinutes,
    setManualSteps,
    setManualWeightKg,
    navigateTo,
  } = useSomatra();

  const [stepsInput, setStepsInput] = useState('');
  const [weightInput, setWeightInput] = useState('');

  const handleSaveSteps = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(stepsInput);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      setManualSteps(parsed);
      setStepsInput('');
    }
  };

  const handleSaveWeight = (e: React.FormEvent) => {
    e.preventDefault();
    if (!weightInput.trim()) {
      setManualWeightKg(null);
      return;
    }
    const parsed = Number(weightInput);
    if (!Number.isNaN(parsed) && parsed >= 20 && parsed <= 400) {
      setManualWeightKg(parsed);
      setWeightInput('');
    }
  };

  const waitingForSync = !isDemoMode && isWearableConnected && !vitalsTelemetry;
  const stepPct = dailyWellness
    ? Math.min(100, Math.round((dailyWellness.steps / dailyWellness.stepGoal) * 100))
    : 0;
  const hydrationPct = dailyWellness
    ? Math.min(100, Math.round((dailyWellness.hydrationMl / dailyWellness.hydrationGoalMl) * 100))
    : 0;
  const mindfulPct = dailyWellness
    ? Math.min(100, Math.round((dailyWellness.mindfulMinutes / dailyWellness.mindfulGoalMin) * 100))
    : 0;

  return (
    <div className="space-y-5">
      {/* 7-Biomarker Vitals Grid */}
      {!hasTelemetry || !vitalsTelemetry ? (
        <div className="space-y-3">
          {waitingForSync && (
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#11141B] px-4 py-3 text-xs text-slate-200">
              <Watch className="h-4 w-4 shrink-0 text-[#EF233C]" />
              <span>
                <strong>Waiting for first wearable sync:</strong> Biomarkers will populate once your
                connected wearable syncs its first snapshot.
              </span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {[
              'Heart Rate Variability (HRV)',
              'Blood Oxygen (SpO2)',
              'Wrist Temp Delta',
              'VO2 Max',
              'Respiratory Rate',
              'Stress (cEDA)',
              'ECG & Rhythm',
            ].map((label) => (
              <div
                key={label}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4"
              >
                <span className="text-[11px] font-bold text-slate-400">{label}</span>
                <p className="my-2 font-mono-telemetry text-2xl font-extrabold text-white">—</p>
                <button
                  type="button"
                  onClick={() => navigateTo('20_settings_pro')}
                  className="w-fit text-[11px] font-bold text-[#EF233C] hover:underline"
                >
                  {waitingForSync ? 'Syncing…' : 'Connect Device →'}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {/* 1. HRV */}
          <SensorCapabilityCard
            unlocked={hasSensor('hrv')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.hrv.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.hrv.compatibleDevices}
            className="p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">Heart Rate Variability</span>
              <HeartPulse className="h-4 w-4 text-[#EF233C]" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-white">
              <AnimatedNumber value={vitalsTelemetry.hrvMs} suffix=" ms" />
            </p>
            <p className="mt-0.5 text-[11px] text-slate-300">
              Baseline {vitalsTelemetry.hrvBaselineMs} ms · Optimal rebound
            </p>
            <div className="mt-2.5">
              <AnimatedTelemetryChart
                points={vitalsTelemetry.hrvTrend7d}
                domain="crimson"
                height={48}
              />
            </div>
          </SensorCapabilityCard>

          {/* 2. SpO2 */}
          <SensorCapabilityCard
            unlocked={hasSensor('spo2')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.spo2.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.spo2.compatibleDevices}
            className="p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">Blood Oxygen (SpO2)</span>
              <Wind className="h-4 w-4 text-sky-400" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-white">
              <AnimatedNumber value={vitalsTelemetry.spo2Pct} decimals={1} suffix="%" />
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Normal range (95–100%)</p>
          </SensorCapabilityCard>

          {/* 3. Wrist Temp */}
          <SensorCapabilityCard
            unlocked={hasSensor('wristTemp')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.wristTemp.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.wristTemp.compatibleDevices}
            className="p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">Wrist Temp Delta</span>
              <Thermometer className="h-4 w-4 text-indigo-400" />
            </div>
            <p className="mt-1.5 font-mono-telemetry text-2xl font-extrabold text-white">
              {vitalsTelemetry.wristTempDeltaC >= 0 ? '+' : ''}
              {vitalsTelemetry.wristTempDeltaC.toFixed(2)}°C
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Relative to 14-night baseline</p>
          </SensorCapabilityCard>

          {/* 4. VO2 Max */}
          <SensorCapabilityCard
            unlocked={hasSensor('vo2Max')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.vo2Max.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.vo2Max.compatibleDevices}
            className="p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">VO2 Max</span>
              <Activity className="h-4 w-4 text-[#EF233C]" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-white">
              <AnimatedNumber value={vitalsTelemetry.vo2Max} decimals={1} />{' '}
              <span className="text-xs font-normal text-slate-400">mL/kg/min</span>
            </p>
            <p className="mt-1 text-[11px] font-semibold text-white/80">High Athletic Tier</p>
          </SensorCapabilityCard>

          {/* 5. Respiratory Rate */}
          <SensorCapabilityCard
            unlocked={hasSensor('respiratoryRate')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.respiratoryRate.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.respiratoryRate.compatibleDevices}
            className="p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">Respiratory Rate</span>
              <Wind className="h-4 w-4 text-slate-300" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-white">
              <AnimatedNumber value={vitalsTelemetry.respiratoryRate} decimals={1} />{' '}
              <span className="text-xs font-normal text-slate-400">brpm</span>
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Calm nocturnal range (12–16 brpm)</p>
          </SensorCapabilityCard>

          {/* 6. Stress / cEDA */}
          <SensorCapabilityCard
            unlocked={hasSensor('stressEda')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.stressEda.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.stressEda.compatibleDevices}
            className="p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">Stress / cEDA</span>
              <Zap className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-white">
              <AnimatedNumber value={vitalsTelemetry.stressEdaScore} suffix=" / 100" />
            </p>
            <p className="mt-1 text-[11px] text-amber-300">Low sympathetic arousal</p>
          </SensorCapabilityCard>

          {/* 7. ECG / AFib */}
          <SensorCapabilityCard
            unlocked={hasSensor('ecgAfib')}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.ecgAfib.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.ecgAfib.compatibleDevices}
            className="p-4 sm:col-span-2 xl:col-span-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-slate-400">
                  Single-Lead ECG &amp; AFib Rhythm
                </span>
                <p className="mt-0.5 text-base font-extrabold text-white">
                  {vitalsTelemetry.ecgStatus}
                </p>
                <p className="text-xs text-slate-400">
                  Resting HR: {vitalsTelemetry.restingHr} BPM
                </p>
              </div>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white ring-1 ring-white/15">
                Sinus Verified
              </span>
            </div>
          </SensorCapabilityCard>
        </div>
      )}

      {/* Daily Wellness Trackers (Steps, Hydration, Mindful Minutes, Weight) */}
      {dailyWellness && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold text-white">Daily Wellness Trackers</h3>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Steps */}
            <div className="space-y-3.5 rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Daily Steps
                  </span>
                  <p className="mt-1 text-2xl font-extrabold text-white">
                    <AnimatedNumber value={dailyWellness.steps} />
                    <span className="ml-1.5 text-xs font-normal text-slate-400">
                      / {dailyWellness.stepGoal.toLocaleString()}
                    </span>
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EF233C]/15 text-[#EF233C]">
                  <Footprints className="h-5 w-5" />
                </div>
              </div>

              <div className="h-2.5 overflow-hidden rounded-full bg-white/8">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${stepPct}%` }}
                  transition={SOMATRA_SPRING}
                  className="h-full rounded-full bg-[#EF233C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-white/[0.04] p-2.5">
                  <p className="font-mono-telemetry font-extrabold text-white">
                    {dailyWellness.distanceKm.toFixed(2)} km
                  </p>
                  <p className="text-[10px] text-slate-400">Distance</p>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-2.5">
                  <p className="font-mono-telemetry font-extrabold text-white">
                    {dailyWellness.activeCalories} kcal
                  </p>
                  <p className="text-[10px] text-slate-400">Active Burn</p>
                </div>
              </div>

              <form onSubmit={handleSaveSteps} className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={stepsInput}
                  onChange={(e) => setStepsInput(e.target.value)}
                  placeholder="Update steps (e.g. 8500)"
                  className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0A0C10] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EF233C] focus:outline-none"
                />
                <TactileButton
                  type="submit"
                  className="min-h-[42px] shrink-0 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-[#0A0C10]"
                >
                  Save
                </TactileButton>
              </form>
            </div>

            {/* Hydration */}
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
              <div className="relative z-10 flex h-full flex-col justify-between space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                      Hydration
                    </span>
                    <p className="mt-1 text-2xl font-extrabold text-white">
                      <AnimatedNumber value={dailyWellness.hydrationMl} suffix=" ml" />
                    </p>
                    <p className="text-xs text-slate-300">
                      {hydrationPct}% of {dailyWellness.hydrationGoalMl} ml target
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                    <Droplets className="h-5 w-5" />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <TactileButton
                    type="button"
                    onClick={() => addHydrationMl(250)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl bg-white py-2.5 text-xs font-extrabold text-[#0A0C10]"
                  >
                    <Plus className="h-3.5 w-3.5 stroke-[3]" />
                    +250 ml
                  </TactileButton>
                  <TactileButton
                    type="button"
                    onClick={() => addHydrationMl(500)}
                    className="min-h-[44px] shrink-0 rounded-xl bg-white/12 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-white/20"
                  >
                    +500 ml
                  </TactileButton>
                  <TactileButton
                    type="button"
                    onClick={() => addHydrationMl(-250)}
                    aria-label="Subtract 250ml"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/16"
                  >
                    <Minus className="h-4 w-4" />
                  </TactileButton>
                </div>
              </div>

              <motion.div
                initial={{ height: '0%' }}
                animate={{ height: `${hydrationPct}%` }}
                transition={SOMATRA_SPRING}
                className="pointer-events-none absolute inset-x-0 bottom-0 z-0 overflow-hidden bg-gradient-to-t from-sky-500/25 via-sky-400/12 to-transparent"
              >
                <div className="somatra-liquid-wave h-2.5 w-[200%] bg-gradient-to-r from-transparent via-sky-400/30 to-transparent" />
              </motion.div>
            </div>
          </div>

          {/* Mindful Minutes + Body Weight */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                    Mindful Minutes
                  </span>
                  <Brain className="h-4 w-4 text-indigo-400" />
                </div>
                <p className="mt-1.5 text-2xl font-extrabold text-white">
                  <AnimatedNumber value={dailyWellness.mindfulMinutes} /> /{' '}
                  {dailyWellness.mindfulGoalMin} min
                </p>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/8">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${mindfulPct}%` }}
                    transition={SOMATRA_SPRING}
                    className="h-full rounded-full bg-indigo-500"
                  />
                </div>
              </div>
              <TactileButton
                type="button"
                onClick={() => addMindfulMinutes(5)}
                className="mt-3.5 min-h-[42px] w-full rounded-xl bg-white/8 py-2 text-xs font-bold text-white ring-1 ring-white/10 hover:bg-white/14"
              >
                + Log 5m Breathwork
              </TactileButton>
            </div>

            <form
              onSubmit={handleSaveWeight}
              className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141B] p-4"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Body Weight
                  </span>
                  <Scale className="h-4 w-4 text-slate-300" />
                </div>
                <p className="mt-1.5 font-mono-telemetry text-2xl font-extrabold text-white">
                  {dailyWellness.weightKg != null ? `${dailyWellness.weightKg} kg` : '—'}
                </p>
              </div>
              <div className="mt-3.5 flex gap-2">
                <input
                  type="number"
                  step="0.1"
                  min={20}
                  max={400}
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  placeholder="e.g. 72.5 kg"
                  className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0A0C10] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EF233C] focus:outline-none"
                />
                <TactileButton
                  type="submit"
                  className="min-h-[42px] shrink-0 rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/16"
                >
                  Save
                </TactileButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

/* ──────────────────────────────────────────────────────────────────────────
 * SEGMENT 3: TRAINING (Migrated Analytics: Trends, HR Zones, Strain, History)
 * ────────────────────────────────────────────────────────────────────────── */
const HealthTrainingSection: React.FC = () => {
  const {
    workoutLogs,
    dailyWellness,
    vitalsTelemetry,
    sleepTelemetry,
    hasTelemetry,
    hasSensor,
    videos,
    startWorkout,
    navigateTo,
  } = useSomatra();

  const [metric, setMetric] = useState<'activeMin' | 'kcal'>('activeMin');
  const [calendarMode, setCalendarMode] = useState<'week' | 'month'>('week');
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);
  const [selectedLog, setSelectedLog] = useState<WorkoutLogEntry | null>(null);

  const { weeklyData, last7DayLogs } = useMemo(() => {
    const today = new Date();
    const collectedLogs: WorkoutLogEntry[] = [];
    const data = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const dateKey = getLocalDateKey(d);
      const dayLogs = workoutLogs.filter((l) => toLocalDateKey(l.completedAt) === dateKey);
      collectedLogs.push(...dayLogs);
      const activeMin = Math.round(dayLogs.reduce((acc, l) => acc + l.durationSec, 0) / 60);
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
        kcal,
        avgHr,
      };
    });
    return { weeklyData: data, last7DayLogs: collectedLogs };
  }, [workoutLogs]);

  const calendarDays = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 28 }, (_, i) => {
      const offsetFromToday = 27 - i;
      const d = new Date(today);
      d.setDate(today.getDate() - offsetFromToday);
      const localDate = getLocalDateKey(d);
      const dayLogs = workoutLogs.filter((l) => toLocalDateKey(l.completedAt) === localDate);
      return {
        offsetFromToday,
        dayNumber: d.getDate(),
        weekdayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
        isoDate: localDate,
        logs: dayLogs,
      };
    });
  }, [workoutLogs]);

  const displayedDays = calendarMode === 'week' ? calendarDays.slice(-7) : calendarDays;
  const activeDay =
    selectedOffset !== null
      ? calendarDays.find((d) => d.offsetFromToday === selectedOffset) ?? null
      : null;
  const visibleHistoryLogs =
    activeDay && activeDay.logs.length > 0 ? activeDay.logs : workoutLogs.slice(0, 8);

  const totalMin = weeklyData.reduce((acc, d) => acc + d.activeMin, 0);
  const totalKcal = weeklyData.reduce((acc, d) => acc + d.kcal, 0);
  const whoPct = Math.round((totalMin / 150) * 100);
  const hrPoints = weeklyData.map((d) => d.avgHr).filter((v): v is number => v !== null);
  const overallAvgHr =
    hrPoints.length > 0
      ? Math.round(hrPoints.reduce((acc, v) => acc + v, 0) / hrPoints.length)
      : null;
  const weightedHrZones = useMemo(() => aggregateWeightedHrZones(last7DayLogs), [last7DayLogs]);
  const maxBar = Math.max(
    metric === 'activeMin' ? 45 : 400,
    ...weeklyData.map((d) => (metric === 'activeMin' ? d.activeMin : d.kcal))
  );

  const hasReadiness = hasTelemetry && hasSensor('hrv') && vitalsTelemetry !== null;
  const readiness = vitalsTelemetry?.readinessScore ?? 0;
  const strain = vitalsTelemetry?.strainScore ?? 0;
  const sleepScore = sleepTelemetry?.sleepScore ?? 0;
  const matchedVideo =
    videos.find((v) =>
      readiness >= 80
        ? v.recoveryFit === 'Push Hard'
        : readiness >= 60
          ? v.recoveryFit === 'Balanced'
          : v.recoveryFit === 'Active Recovery'
    ) ?? videos[0];

  return (
    <div className="w-full max-w-full space-y-4 overflow-x-hidden">
      {/* Weekly KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <TrendingUp className="h-4 w-4 text-[#EF233C]" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            <AnimatedNumber value={totalMin} suffix=" min" />
          </p>
          <p className="text-[11px] text-slate-400">Weekly Active Min</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <Flame className="h-4 w-4 text-amber-400" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            <AnimatedNumber value={totalKcal} suffix=" kcal" />
          </p>
          <p className="text-[11px] text-slate-400">Weekly Active Burn</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <HeartPulse className="h-4 w-4 text-[#EF233C]" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">
            {overallAvgHr !== null ? <AnimatedNumber value={overallAvgHr} suffix=" BPM" /> : '—'}
          </p>
          <p className="text-[11px] text-slate-400">7-Day Avg HR</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <Activity className="h-4 w-4 text-white" />
          <p className="mt-1.5 text-lg font-extrabold text-white sm:text-xl">{whoPct}%</p>
          <p className="text-[11px] text-slate-400">
            WHO 150m Target{dailyWellness ? ` · ${dailyWellness.mindfulMinutes}m mindful` : ''}
          </p>
        </div>
      </div>

      {/* 7-Day Training Load Bar Chart */}
      <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-white">7-Day Training Load</h3>
          <div className="flex rounded-xl border border-white/10 bg-[#0A0C10] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMetric('activeMin')}
              className={`min-h-[36px] rounded-lg px-3 py-1 transition ${
                metric === 'activeMin' ? 'bg-[#EF233C] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Active Min
            </button>
            <button
              type="button"
              onClick={() => setMetric('kcal')}
              className={`min-h-[36px] rounded-lg px-3 py-1 transition ${
                metric === 'kcal' ? 'bg-[#EF233C] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Calories
            </button>
          </div>
        </div>

        <div className="grid h-40 grid-cols-7 items-end gap-1.5 pt-2 sm:gap-3">
          {weeklyData.map((d) => {
            const val = metric === 'activeMin' ? d.activeMin : d.kcal;
            const pct = val > 0 ? Math.max(10, Math.min(100, Math.round((val / maxBar) * 100))) : 0;
            return (
              <div key={d.dateKey} className="flex h-full flex-col items-center justify-end gap-1">
                <span className="font-mono-telemetry text-[10px] font-bold text-slate-300">
                  {val}
                </span>
                <div className="flex h-24 w-full max-w-[34px] items-end rounded-xl bg-white/[0.05] p-1">
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${pct}%` }}
                    transition={SOMATRA_SPRING}
                    className="w-full rounded-lg bg-[#EF233C]"
                  />
                </div>
                <span className="text-[11px] font-semibold text-slate-400">{d.day}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* HR Zone Breakdown + Recovery/Strain Card */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
          <h3 className="text-sm font-bold text-white">Heart-Rate Zone Breakdown</h3>
          {weightedHrZones ? (
            [
              { zone: 'Zone 1 · Warmup', pct: weightedHrZones.z1, color: '#94A3B8' },
              { zone: 'Zone 2 · Aerobic Base', pct: weightedHrZones.z2, color: '#38BDF8' },
              { zone: 'Zone 3 · Tempo', pct: weightedHrZones.z3, color: '#FFFFFF' },
              { zone: 'Zone 4 · Threshold', pct: weightedHrZones.z4, color: '#F59E0B' },
              { zone: 'Zone 5 · Peak', pct: weightedHrZones.z5, color: '#EF233C' },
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
                    transition={{ duration: 0.75 }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-xl bg-white/[0.03] p-4 text-xs text-slate-400">
              Complete a workout with a connected wearable or via Track to see your weekly HR zone
              breakdown.
            </div>
          )}
        </div>

        {/* Recovery vs Strain Card */}
        <div className="flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Recovery &amp; Strain</h3>
            {hasReadiness && (
              <span className="rounded-full bg-[#EF233C]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#EF233C]">
                Sleep {sleepScore}/100
              </span>
            )}
          </div>

          {hasReadiness ? (
            <>
              <div className="my-3 flex items-center justify-around gap-3">
                <div className="flex flex-col items-center text-center">
                  <GlowingRing value={readiness} size={96} strokeWidth={8} domain="readiness" />
                  <span className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Readiness
                  </span>
                </div>
                <div className="flex flex-col items-center text-center">
                  <GlowingRing
                    value={Math.round((strain / 21) * 100)}
                    size={96}
                    strokeWidth={8}
                    domain="crimson"
                    centerContent={
                      <span className="font-mono-telemetry text-xl font-extrabold text-white">
                        {strain.toFixed(1)}
                      </span>
                    }
                  />
                  <span className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Strain / 21
                  </span>
                </div>
              </div>

              {matchedVideo && (
                <div className="flex min-w-0 items-center justify-between gap-2.5 rounded-xl bg-white/[0.04] p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10px] font-bold uppercase text-[#EF233C]">
                      Suggested · {matchedVideo.recoveryFit}
                    </p>
                    <p className="truncate text-xs font-bold text-white">{matchedVideo.title}</p>
                  </div>
                  <TactileButton
                    type="button"
                    onClick={() => startWorkout(matchedVideo)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#0A0C10]"
                    aria-label="Start suggested workout"
                  >
                    <Play className="h-4 w-4 fill-current" />
                  </TactileButton>
                </div>
              )}
            </>
          ) : (
            <div className="my-auto py-4 text-center">
              <p className="text-xs text-slate-400">
                Connect a wearable with overnight HRV to unlock Readiness &amp; Strain coaching.
              </p>
              <TactileButton
                type="button"
                onClick={() => navigateTo('20_settings_pro')}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#0A0C10]"
              >
                <Watch className="h-3.5 w-3.5" />
                Connect Device
              </TactileButton>
            </div>
          )}
        </div>
      </div>

      {/* Activity Calendar + Workout History */}
      <div className="grid w-full max-w-full gap-4 md:grid-cols-12">
        <div className="w-full max-w-full min-w-0 overflow-x-hidden rounded-2xl border border-white/10 bg-[#11141B] p-4 md:col-span-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-sm font-bold text-white">
              <Calendar className="h-4 w-4 shrink-0 text-[#EF233C]" />
              <span className="truncate">Activity Calendar</span>
            </div>
            <div className="flex shrink-0 rounded-lg border border-white/10 bg-[#0A0C10] p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setCalendarMode('week')}
                className={`rounded-md px-2.5 py-1 transition ${
                  calendarMode === 'week' ? 'bg-white text-[#0A0C10]' : 'text-slate-400 hover:text-white'
                }`}
              >
                Week
              </button>
              <button
                type="button"
                onClick={() => setCalendarMode('month')}
                className={`rounded-md px-2.5 py-1 transition ${
                  calendarMode === 'month' ? 'bg-white text-[#0A0C10]' : 'text-slate-400 hover:text-white'
                }`}
              >
                Month
              </button>
            </div>
          </div>

          <div className="grid w-full grid-cols-7 gap-1 sm:gap-1.5">
            {displayedDays.map((day) => {
              const hasWorkout = day.logs.length > 0;
              const isSelected = activeDay !== null && day.offsetFromToday === activeDay.offsetFromToday;
              return (
                <TactileButton
                  key={day.isoDate}
                  type="button"
                  onClick={() =>
                    setSelectedOffset((prev) =>
                      prev === day.offsetFromToday ? null : day.offsetFromToday
                    )
                  }
                  className={`flex min-h-[46px] min-w-0 flex-col items-center justify-center rounded-xl border py-1.5 transition ${
                    isSelected
                      ? 'border-[#EF233C] bg-[#EF233C]/15 text-white'
                      : hasWorkout
                        ? 'border-white/12 bg-white/[0.04] text-white'
                        : 'border-white/5 bg-white/[0.015] text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span className="text-[9px] font-semibold uppercase">{day.weekdayShort}</span>
                  <span className="font-mono-telemetry text-xs font-extrabold">{day.dayNumber}</span>
                  <span
                    className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                      hasWorkout ? 'bg-[#EF233C]' : 'bg-transparent'
                    }`}
                  />
                </TactileButton>
              );
            })}
          </div>
        </div>

        {/* Workout History List */}
        <div className="w-full max-w-full min-w-0 space-y-2.5 overflow-x-hidden rounded-2xl border border-white/10 bg-[#11141B] p-4 md:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-white">Workout History</h3>
              <p className="truncate text-[11px] text-slate-400">
                {activeDay && activeDay.logs.length > 0
                  ? `${activeDay.logs.length} session(s) on ${activeDay.isoDate}`
                  : `Recent sessions (${workoutLogs.length} total)`}
              </p>
            </div>
          </div>

          <div className="w-full space-y-2">
            {visibleHistoryLogs.map((log) => (
              <button
                key={log.id}
                type="button"
                onClick={() => setSelectedLog(log)}
                className="group flex w-full min-w-0 cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-white/8 bg-[#0A0C10]/70 px-3.5 py-2.5 text-left transition hover:border-white/15 hover:bg-white/5 active:scale-[0.99]"
              >
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block max-w-full truncate rounded-md bg-white/8 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                      {log.category}
                    </span>
                    {log.sourceType === 'freestyle' && (
                      <span className="truncate rounded-md bg-[#EF233C]/12 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#EF233C]">
                        Freestyle
                      </span>
                    )}
                    {log.sourceType === 'session' && log.videos && log.videos.length > 1 && (
                      <span className="truncate rounded-md bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-200">
                        {log.videos.length} Videos
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs font-bold text-white">{log.workoutTitle}</p>
                  <p className="text-[10px] text-slate-500">{toLocalDateKey(log.completedAt)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right font-mono-telemetry text-xs tabular-nums">
                    <p className="font-bold text-white">{formatDurationLabel(log.durationSec)}</p>
                    <p className="text-[11px] text-[#EF233C]">{log.caloriesBurned} kcal</p>
                    {log.avgHr !== null && (
                      <p className="text-[10px] text-slate-400">{log.avgHr} BPM</p>
                    )}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-white" />
                </div>
              </button>
            ))}
            {workoutLogs.length === 0 && (
              <p className="py-4 text-center text-xs text-slate-400">
                No workouts logged yet. Start a freestyle workout in Track or a guided video in
                Workouts.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Workout Breakdown Detail Sheet */}
      <WorkoutBreakdownSheet log={selectedLog} onClose={() => setSelectedLog(null)} />
    </div>
  );
};

/* ──────────────────────────────────────────────────────────────────────────
 * MAIN UNIFIED HEALTH HUB SCREEN
 * ────────────────────────────────────────────────────────────────────────── */
export const UnifiedHealthScreen: React.FC = () => {
  const {
    healthSubTab,
    setHealthSubTab,
    isDemoMode,
    hasTelemetry,
    setQuickLogSheetOpen,
    healthConnectAvailable,
    healthConnectSyncing,
    healthConnectLastSyncedAt,
    healthConnectStatusMessage,
    syncHealthConnect,
  } = useSomatra();
  const [sleepLogSheetOpen, setSleepLogSheetOpen] = useState(false);

  const lastSyncedLabel = useMemo(() => {
    if (healthConnectSyncing) return 'Syncing Health Connect...';
    if (!healthConnectLastSyncedAt) return null;
    const diffMin = Math.max(
      0,
      Math.round((Date.now() - Date.parse(healthConnectLastSyncedAt)) / 60000)
    );
    if (Number.isNaN(diffMin)) return null;
    if (diffMin < 1) return 'Synced just now';
    if (diffMin < 60) return `Last synced ${diffMin}m ago`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `Last synced ${diffHr}h ago`;
    return `Last synced ${Math.round(diffHr / 24)}d ago`;
  }, [healthConnectSyncing, healthConnectLastSyncedAt]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [healthSubTab]);

  const showHeaderLogButton = healthSubTab === 'sleep' || healthSubTab === 'training';
  const handleHeaderLogClick = () => {
    if (healthSubTab === 'sleep') {
      setSleepLogSheetOpen(true);
    } else if (healthSubTab === 'training') {
      setQuickLogSheetOpen(true);
    }
  };

  return (
    <div className="w-full max-w-full space-y-4 overflow-x-hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">Health</h1>
          <p className="text-xs text-slate-400">
            Unified sleep, biometrics, and training load telemetry.
          </p>
          {(healthConnectSyncing || lastSyncedLabel || healthConnectStatusMessage) && (
            <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  healthConnectSyncing
                    ? 'animate-pulse bg-[#00F5A0]'
                    : healthConnectStatusMessage
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
              />
              <span>{healthConnectStatusMessage ?? lastSyncedLabel}</span>
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {healthConnectAvailable && (
            <TactileButton
              type="button"
              disabled={healthConnectSyncing}
              onClick={() => {
                void syncHealthConnect({ requestPermissionsIfNeeded: true });
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#11141B] px-3 py-2 text-xs font-bold text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${healthConnectSyncing ? 'animate-spin text-[#00F5A0]' : 'text-slate-300'}`}
              />
              {healthConnectSyncing ? 'Syncing…' : 'Sync Now'}
            </TactileButton>
          )}

          {showHeaderLogButton && (
            <TactileButton
              type="button"
              onClick={handleHeaderLogClick}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-[#EF233C] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm shadow-[#EF233C]/30"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              Log
            </TactileButton>
          )}
        </div>
      </div>

      {/* Pinned 3-Way Segmented Control */}
      <div
        role="tablist"
        aria-label="Health sections"
        className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#11141B] p-1"
      >
        {HEALTH_SEGMENTS.map((seg) => {
          const active = healthSubTab === seg.id;
          return (
            <button
              key={seg.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setHealthSubTab(seg.id)}
              className={`relative min-h-[40px] rounded-lg px-2 py-2 text-xs font-extrabold transition sm:text-sm ${
                active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {active && (
                <motion.div
                  layoutId="health-segmented-pill"
                  transition={SOMATRA_SPRING}
                  className="absolute inset-0 rounded-lg bg-[#EF233C] shadow-[0_4px_14px_rgba(239,35,60,0.35)]"
                />
              )}
              <span className="relative z-10">{seg.label}</span>
            </button>
          );
        })}
      </div>

      {/* Connected Wearable Switcher / Badge */}
      {isDemoMode ? (
        <WearableCapabilitySwitcher />
      ) : hasTelemetry ? (
        <ConnectedDeviceBadge />
      ) : null}

      {/* Active Segment Content */}
      {healthSubTab === 'sleep' && (
        <HealthSleepSection
          logSheetOpen={sleepLogSheetOpen}
          setLogSheetOpen={setSleepLogSheetOpen}
        />
      )}
      {healthSubTab === 'vitals' && <HealthVitalsSection />}
      {healthSubTab === 'training' && <HealthTrainingSection />}
    </div>
  );
};
