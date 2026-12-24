import type {
  ManualSleepLog,
  SleepPatternFlag,
  SleepSessionTelemetry,
  SleepTag,
} from '../types/somatra';
import { getLocalDateKey } from './youtubeCatalog';

export const DEFAULT_SLEEP_GOAL_MIN = 480; // 8h 00m

export const SLEEP_QUICK_TAGS: SleepTag[] = [
  'Late Caffeine',
  'High Stress',
  'Workout Recovery',
  'Alcohol',
  'Cool Room',
];

export interface ResolvedNightSleep {
  dateKey: string;
  source: 'wearable' | 'manual';
  score: number;
  isEstimated: boolean;
  totalDurationMin: number;
  bedtimeLabel: string;
  wakeTimeLabel: string;
  efficiencyPct: number | null;
  subjectiveRating: (1 | 2 | 3 | 4 | 5) | null;
  tags: SleepTag[];
  wearable: SleepSessionTelemetry | null;
  manual: ManualSleepLog | null;
}

export interface SleepScoreTier {
  label: 'Optimal' | 'Good' | 'Fair';
  ringColor: string;
  pillClass: string;
}

export interface SleepDebtSummary {
  trackedDays: number;
  totalLoggedMin: number;
  totalGoalMin: number;
  balanceMin: number; // negative = debt, positive = surplus
  avgDurationMin: number;
  goalMin: number;
}

export interface CircadianSummary {
  ready: boolean;
  trackedNights: number;
  requiredNights: number;
  consistencyPct: number | null;
  avgBedtimeLabel: string | null;
  windDownStartLabel: string | null;
  windDownEndLabel: string | null;
  stdDevMin: number | null;
}

export interface OvernightDiagnosticItem {
  id: string;
  title: string;
  severity: 'optimal' | 'watch' | 'elevated';
  metricValue: string;
  explanation: string;
  tonightAction: string;
}

export function computeEstimatedSleepScore(
  durationMin: number,
  subjectiveRating: 1 | 2 | 3 | 4 | 5
): number {
  const safeDuration = Math.max(0, durationMin);
  // 8h (480m) = 100 duration score; slight taper above 10h
  let durationScore: number;
  if (safeDuration <= DEFAULT_SLEEP_GOAL_MIN) {
    durationScore = (safeDuration / DEFAULT_SLEEP_GOAL_MIN) * 100;
  } else if (safeDuration <= 600) {
    durationScore = 100;
  } else {
    durationScore = Math.max(70, 100 - ((safeDuration - 600) / 180) * 30);
  }
  const qualityScore = subjectiveRating * 20;
  const combined = Math.round(durationScore * 0.65 + qualityScore * 0.35);
  return Math.max(15, Math.min(99, combined));
}

export function getSleepScoreTier(score: number): SleepScoreTier {
  if (score >= 85) {
    return {
      label: 'Optimal',
      ringColor: '#10B981',
      pillClass: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
    };
  }
  if (score >= 70) {
    return {
      label: 'Good',
      ringColor: '#E2E8F0',
      pillClass: 'bg-white/10 text-white ring-1 ring-white/15',
    };
  }
  return {
    label: 'Fair',
    ringColor: '#EF233C',
    pillClass: 'bg-[#EF233C]/15 text-[#EF233C] ring-1 ring-[#EF233C]/30',
  };
}

export function formatMinutesToHm(totalMin: number): string {
  const safe = Math.max(0, Math.round(totalMin));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatSignedMinutesToHm(deltaMin: number): string {
  const sign = deltaMin > 0 ? '+' : deltaMin < 0 ? '-' : '';
  return `${sign}${formatMinutesToHm(Math.abs(deltaMin))}`;
}

export function formatTime24To12(timeStr: string): string {
  const trimmed = timeStr.trim();
  if (!trimmed || trimmed === '—') return '—';
  if (/\b(AM|PM)\b/i.test(trimmed)) return trimmed;
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return trimmed;
  const h24 = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h24) || !Number.isFinite(min)) return trimmed;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(min).padStart(2, '0')} ${suffix}`;
}

/**
 * Parses a 12h or 24h time string into minutes elapsed since 12:00 PM (noon),
 * so evening bedtimes (e.g. 10:30 PM = 630) and post-midnight bedtimes (12:30 AM = 750)
 * sit continuously on the same axis without midnight wraparound artifacts.
 */
export function parseBedtimeMinutesFromNoon(timeStr: string): number | null {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(timeStr.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const meridiem = m[3]?.toUpperCase();
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  if (meridiem === 'PM' && h < 12) h += 12;
  if (meridiem === 'AM' && h === 12) h = 0;
  const totalFromMidnight = h * 60 + min;
  return (totalFromMidnight - 720 + 1440) % 1440;
}

function formatMinutesFromNoonTo12(minFromNoon: number): string {
  const normalized = ((Math.round(minFromNoon) + 720) % 1440 + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function resolveNightSleep(
  dateKey: string,
  wearableSessions: Record<string, SleepSessionTelemetry>,
  manualLogs: Record<string, ManualSleepLog>,
  hasWearableTelemetry: boolean
): ResolvedNightSleep | null {
  const wearable = hasWearableTelemetry ? wearableSessions[dateKey] ?? null : null;
  const manual = manualLogs[dateKey] ?? null;

  if (wearable && wearable.totalDurationMin > 0) {
    return {
      dateKey,
      source: 'wearable',
      score: Math.max(0, Math.min(100, Math.round(wearable.sleepScore))),
      isEstimated: false,
      totalDurationMin: wearable.totalDurationMin,
      bedtimeLabel: formatTime24To12(wearable.bedtimeLabel),
      wakeTimeLabel: formatTime24To12(wearable.wakeTimeLabel),
      efficiencyPct: wearable.efficiencyPct > 0 ? wearable.efficiencyPct : null,
      subjectiveRating: manual?.subjectiveRating ?? null,
      tags: manual?.tags ?? [],
      wearable,
      manual,
    };
  }

  if (manual && manual.totalDurationMin > 0) {
    return {
      dateKey,
      source: 'manual',
      score: computeEstimatedSleepScore(manual.totalDurationMin, manual.subjectiveRating),
      isEstimated: true,
      totalDurationMin: manual.totalDurationMin,
      bedtimeLabel: formatTime24To12(manual.bedtime),
      wakeTimeLabel: formatTime24To12(manual.wakeTime),
      efficiencyPct: null,
      subjectiveRating: manual.subjectiveRating,
      tags: manual.tags ?? [],
      wearable: null,
      manual,
    };
  }

  return null;
}

export function computeSleepDebt7d(
  wearableSessions: Record<string, SleepSessionTelemetry>,
  manualLogs: Record<string, ManualSleepLog>,
  hasWearableTelemetry: boolean,
  goalMin = DEFAULT_SLEEP_GOAL_MIN
): SleepDebtSummary | null {
  const today = new Date();
  let trackedDays = 0;
  let totalLoggedMin = 0;

  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = getLocalDateKey(d);
    const resolved = resolveNightSleep(key, wearableSessions, manualLogs, hasWearableTelemetry);
    if (resolved) {
      trackedDays += 1;
      totalLoggedMin += resolved.totalDurationMin;
    }
  }

  if (trackedDays === 0) return null;
  const totalGoalMin = trackedDays * goalMin;
  return {
    trackedDays,
    totalLoggedMin,
    totalGoalMin,
    balanceMin: totalLoggedMin - totalGoalMin,
    avgDurationMin: Math.round(totalLoggedMin / trackedDays),
    goalMin,
  };
}

export function computeCircadianConsistency(
  wearableSessions: Record<string, SleepSessionTelemetry>,
  manualLogs: Record<string, ManualSleepLog>,
  hasWearableTelemetry: boolean
): CircadianSummary {
  const today = new Date();
  const bedtimesFromNoon: number[] = [];

  for (let i = 0; i < 14; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = getLocalDateKey(d);
    const resolved = resolveNightSleep(key, wearableSessions, manualLogs, hasWearableTelemetry);
    if (!resolved) continue;
    const parsed = parseBedtimeMinutesFromNoon(resolved.bedtimeLabel);
    if (parsed !== null) {
      bedtimesFromNoon.push(parsed);
    }
  }

  const requiredNights = 3;
  if (bedtimesFromNoon.length < requiredNights) {
    return {
      ready: false,
      trackedNights: bedtimesFromNoon.length,
      requiredNights,
      consistencyPct: null,
      avgBedtimeLabel: null,
      windDownStartLabel: null,
      windDownEndLabel: null,
      stdDevMin: null,
    };
  }

  const mean = bedtimesFromNoon.reduce((acc, v) => acc + v, 0) / bedtimesFromNoon.length;
  const variance =
    bedtimesFromNoon.reduce((acc, v) => acc + (v - mean) ** 2, 0) / bedtimesFromNoon.length;
  const stdDevMin = Math.round(Math.sqrt(variance));
  // 0 min stdDev -> 100%, 90+ min stdDev -> ~30%
  const consistencyPct = Math.max(25, Math.min(100, Math.round(100 - stdDevMin * 0.78)));

  return {
    ready: true,
    trackedNights: bedtimesFromNoon.length,
    requiredNights,
    consistencyPct,
    avgBedtimeLabel: formatMinutesFromNoonTo12(mean),
    windDownStartLabel: formatMinutesFromNoonTo12(mean - 45),
    windDownEndLabel: formatMinutesFromNoonTo12(mean),
    stdDevMin,
  };
}

export function deriveOvernightDiagnostics(
  resolved: ResolvedNightSleep | null
): OvernightDiagnosticItem[] {
  if (!resolved) return [];

  if (resolved.wearable) {
    const w = resolved.wearable;
    if (w.flags && w.flags.length > 0) {
      return w.flags.map((f: SleepPatternFlag) => ({
        id: f.id,
        title: f.title,
        severity: f.severity,
        metricValue: f.metricValue,
        explanation: f.explanation,
        tonightAction: f.tonightAction,
      }));
    }

    const derived: OvernightDiagnosticItem[] = [];
    if (w.hrDipMinuteOffset > 150) {
      derived.push({
        id: 'delayed-hr-dip',
        title: 'Delayed HR Dip',
        severity: 'watch',
        metricValue: `${Math.round(w.hrDipMinuteOffset)}m after onset`,
        explanation: 'Your resting heart rate reached its overnight low later than ideal.',
        tonightAction: 'Finish dinner and high-intensity training 2–3 hours before bed.',
      });
    }
    if (w.avgSpo2 > 0 && w.avgSpo2 < 95) {
      derived.push({
        id: 'spo2-dip-watch',
        title: 'SpO2 Dip Watch',
        severity: 'elevated',
        metricValue: `${w.avgSpo2.toFixed(1)}% avg`,
        explanation: 'Average overnight blood oxygen was below the typical 95–100% range.',
        tonightAction: 'Monitor nasal breathing and keep your sleeping room cool and ventilated.',
      });
    }
    if ((w.efficiencyPct > 0 && w.efficiencyPct < 82) || w.stageTotalsMin.Awake >= 45) {
      derived.push({
        id: 'fragmented-sleep',
        title: 'Fragmented Sleep',
        severity: 'watch',
        metricValue: `${w.stageTotalsMin.Awake}m awake`,
        explanation: 'Extended awake periods reduced continuous restorative cycles.',
        tonightAction: 'Dim screens 45 minutes before bedtime and keep wake time consistent.',
      });
    }
    if (w.sleepScore >= 85 && (w.efficiencyPct === 0 || w.efficiencyPct >= 88)) {
      derived.push({
        id: 'strong-recovery',
        title: 'Strong Recovery Night',
        severity: 'optimal',
        metricValue: `Score ${w.sleepScore}/100`,
        explanation: 'Duration and overnight recovery signals align with high readiness.',
        tonightAction: 'Great window for a challenging strength or conditioning session today.',
      });
    }
    return derived;
  }

  // Manual log diagnostics — strictly derived from actual user inputs
  const items: OvernightDiagnosticItem[] = [];
  if (resolved.totalDurationMin < 390) {
    items.push({
      id: 'short-sleep-window',
      title: 'Short Sleep Window',
      severity: 'watch',
      metricValue: formatMinutesToHm(resolved.totalDurationMin),
      explanation: 'Logged sleep duration was under 6h 30m, adding to your 7-day sleep debt.',
      tonightAction: 'Aim to start your wind-down 30 minutes earlier tonight to recover.',
    });
  } else if (resolved.totalDurationMin >= 450 && (resolved.subjectiveRating ?? 0) >= 4) {
    items.push({
      id: 'strong-recovery-manual',
      title: 'Strong Recovery Night',
      severity: 'optimal',
      metricValue: `${formatMinutesToHm(resolved.totalDurationMin)} · ${resolved.subjectiveRating}/5`,
      explanation: 'Solid logged duration paired with strong subjective sleep quality.',
      tonightAction: 'Maintain this bedtime window to keep circadian alignment steady.',
    });
  }

  if (resolved.tags.includes('Late Caffeine') || resolved.tags.includes('Alcohol')) {
    const trigger = resolved.tags.includes('Late Caffeine') ? 'Late Caffeine' : 'Alcohol';
    items.push({
      id: 'tag-sleep-disruptor',
      title: `${trigger} Logged`,
      severity: 'watch',
      metricValue: 'Behavioral factor',
      explanation: `${trigger} can delay deep sleep onset and elevate overnight resting HR.`,
      tonightAction: 'Try shifting caffeine cutoff 8+ hours before bed for deeper rest.',
    });
  } else if (resolved.tags.includes('High Stress')) {
    items.push({
      id: 'tag-high-stress',
      title: 'High Stress Logged',
      severity: 'watch',
      metricValue: 'Recovery watch',
      explanation: 'Elevated evening stress can fragment sleep architecture.',
      tonightAction: 'Add a 5-minute breathwork or mobility down-regulation routine tonight.',
    });
  }

  if (items.length === 0) {
    items.push({
      id: 'manual-baseline-logged',
      title: 'Manual Sleep Recorded',
      severity: 'optimal',
      metricValue: formatMinutesToHm(resolved.totalDurationMin),
      explanation: 'Your manual sleep log is contributing to your 7-day sleep balance.',
      tonightAction: 'Connect a wearable to unlock HR dip, SpO2, and sleep-stage diagnostics.',
    });
  }

  return items;
}
