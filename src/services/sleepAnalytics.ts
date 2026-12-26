import type {
  ManualSleepLog,
  SensorCapabilityKey,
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
  meanBedtimeFromNoon?: number | null;
}

export interface OvernightDiagnosticsContext {
  goalMin?: number;
  sleepDebt?: SleepDebtSummary | null;
  circadian?: CircadianSummary | null;
  wearableHistory?: SleepSessionTelemetry[];
  vitalsSnapshot?: {
    restingHr?: number;
    hrvMs?: number;
    hrvBaselineMs?: number;
    respiratoryRate?: number;
  } | null;
  hasSensor?: (capability: SensorCapabilityKey) => boolean;
}

export interface OvernightDiagnosticItem {
  id: string;
  title: string;
  severity: 'optimal' | 'watch' | 'elevated';
  metricValue: string;
  explanation: string;
  tonightAction: string;
  source?: 'sleep_log' | 'wearable';
}

export function formatSleepQualityLabel(rating: 1 | 2 | 3 | 4 | 5): string {
  switch (rating) {
    case 5:
      return 'Refreshed';
    case 4:
      return 'Rested';
    case 3:
      return 'Steady';
    case 2:
      return 'Light';
    default:
      return 'Restless';
  }
}

/**
 * Computes a unified 0–100 Sleep Score for manual sleep logs by combining:
 * - Duration vs. the 8h (480 min) target (up to 70 pts, with a gentle taper past 10h)
 * - Subjective morning quality rating (1–5 scaled up to 30 pts)
 * Clamped strictly to [0, 100] so manual and wearable nights share the exact same scale.
 */
export function computeEstimatedSleepScore(
  durationMin: number,
  subjectiveRating: 1 | 2 | 3 | 4 | 5
): number {
  const safeDuration = Math.max(0, Number.isFinite(durationMin) ? durationMin : 0);
  if (safeDuration === 0) return 0;

  let durationPts: number;
  if (safeDuration <= DEFAULT_SLEEP_GOAL_MIN) {
    durationPts = (safeDuration / DEFAULT_SLEEP_GOAL_MIN) * 70;
  } else if (safeDuration <= 600) {
    durationPts = 70;
  } else {
    durationPts = Math.max(50, 70 - ((safeDuration - 600) / 180) * 20);
  }

  const clampedRating = Math.max(1, Math.min(5, Math.round(subjectiveRating)));
  const qualityPts = (clampedRating / 5) * 30;
  return Math.max(0, Math.min(100, Math.round(durationPts + qualityPts)));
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
      meanBedtimeFromNoon: null,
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
    meanBedtimeFromNoon: mean,
  };
}

const SEVERITY_PRIORITY: Record<OvernightDiagnosticItem['severity'], number> = {
  elevated: 0,
  watch: 1,
  optimal: 2,
};

export function deriveOvernightDiagnostics(
  resolved: ResolvedNightSleep | null,
  context: OvernightDiagnosticsContext = {}
): OvernightDiagnosticItem[] {
  if (!resolved) return [];

  const goalMin = context.goalMin ?? DEFAULT_SLEEP_GOAL_MIN;
  const canUseSensor = context.hasSensor ?? (() => true);
  const items: OvernightDiagnosticItem[] = [];

  // ── 1. Wearable Biometric Insights (strictly gated on real present metrics & sensor support) ──
  if (resolved.wearable) {
    const w = resolved.wearable;
    const priorSessions = (context.wearableHistory ?? []).filter(
      (s) => s.sessionDate !== resolved.dateKey
    );

    // 1a. Delayed HR Dip (only when continuous HR is supported and a real nadir offset > 150m was computed)
    if (canUseSensor('continuousHr') && w.hrDipMinuteOffset > 150) {
      const nadirSuffix = w.lowestHr > 0 ? ` · Low ${w.lowestHr} bpm` : '';
      items.push({
        id: 'delayed-hr-dip',
        title: 'Delayed HR Dip',
        severity: 'watch',
        metricValue: `${formatMinutesToHm(w.hrDipMinuteOffset)} after onset${nadirSuffix}`,
        explanation:
          'Your overnight heart rate reached its lowest point later in the night than typical, which can follow a late meal or evening training.',
        tonightAction:
          'Finish dinner and high-intensity workouts 2–3 hours before bed to help your heart rate settle earlier.',
        source: 'wearable',
      });
    }

    // 1b. Elevated Overnight HR vs. Personal Baseline (requires >= 2 prior wearable nights with HR)
    const currentNightHr = w.lowestHr > 0 ? w.lowestHr : w.avgHr > 0 ? w.avgHr : 0;
    if (canUseSensor('continuousHr') && currentNightHr > 0) {
      const priorHrs = priorSessions
        .map((s) => (w.lowestHr > 0 ? s.lowestHr : s.avgHr))
        .filter((v) => v > 0);
      if (priorHrs.length >= 2) {
        const baselineHr = Math.round(priorHrs.reduce((a, b) => a + b, 0) / priorHrs.length);
        const deltaHr = currentNightHr - baselineHr;
        if (deltaHr >= 4) {
          items.push({
            id: 'elevated-rhr-baseline',
            title: 'Elevated Overnight HR',
            severity: deltaHr >= 7 ? 'elevated' : 'watch',
            metricValue: `${currentNightHr} bpm (+${deltaHr} vs ${baselineHr} bpm avg)`,
            explanation:
              'Overnight heart rate sat above your recent personal baseline, a common wellness signal of extra training load or recovery demand.',
            tonightAction:
              'Favor lighter Zone 2 or mobility movement today, hydrate well, and aim for an earlier bedtime.',
            source: 'wearable',
          });
        }
      }
    }

    // 1c. Overnight HRV Dip vs. Baseline (only when HRV is present and a real baseline exists)
    const currentHrv =
      w.avgHrvMs && w.avgHrvMs > 0
        ? w.avgHrvMs
        : context.vitalsSnapshot?.hrvMs && context.vitalsSnapshot.hrvMs > 0
          ? context.vitalsSnapshot.hrvMs
          : 0;
    if (canUseSensor('hrv') && currentHrv > 0) {
      const priorHrvs = priorSessions
        .map((s) => s.avgHrvMs ?? 0)
        .filter((v) => v > 0);
      const baselineHrv =
        context.vitalsSnapshot?.hrvBaselineMs && context.vitalsSnapshot.hrvBaselineMs > 0
          ? context.vitalsSnapshot.hrvBaselineMs
          : priorHrvs.length >= 2
            ? Math.round(priorHrvs.reduce((a, b) => a + b, 0) / priorHrvs.length)
            : 0;
      if (baselineHrv > 0 && currentHrv <= baselineHrv * 0.85) {
        const pctDiff = Math.round(((currentHrv - baselineHrv) / baselineHrv) * 100);
        items.push({
          id: 'hrv-below-baseline',
          title: 'Lower Overnight HRV',
          severity: 'watch',
          metricValue: `${currentHrv} ms (${pctDiff}% vs ${baselineHrv} ms baseline)`,
          explanation:
            'Overnight heart rate variability dipped below your usual baseline, suggesting your body is still absorbing recent stress or training load.',
          tonightAction:
            'Keep intensity moderate today and add 5–10 minutes of slow nasal breathing before bed.',
          source: 'wearable',
        });
      }
    }

    // 1d. SpO2 Dip Flag (only when SpO2 sensor is supported and real SpO2 values exist)
    const validSpo2Curve = w.overnightSpo2Curve.filter((v) => v > 0);
    const minSpo2 = validSpo2Curve.length > 0 ? Math.min(...validSpo2Curve) : w.avgSpo2;
    if (canUseSensor('spo2') && (w.avgSpo2 > 0 || minSpo2 > 0)) {
      if ((w.avgSpo2 > 0 && w.avgSpo2 < 95) || (minSpo2 > 0 && minSpo2 < 94)) {
        const isElevated =
          (w.avgSpo2 > 0 && w.avgSpo2 < 94) || (minSpo2 > 0 && minSpo2 < 92);
        const metricLabel =
          w.avgSpo2 > 0 && minSpo2 > 0 && minSpo2 < w.avgSpo2
            ? `${w.avgSpo2.toFixed(1)}% avg · Low ${minSpo2.toFixed(1)}%`
            : `${(w.avgSpo2 || minSpo2).toFixed(1)}% avg`;
        items.push({
          id: 'spo2-dip-flag',
          title: 'SpO2 Dip Observed',
          severity: isElevated ? 'elevated' : 'watch',
          metricValue: metricLabel,
          explanation:
            'Overnight blood oxygen briefly dipped below the typical 95–100% general wellness range.',
          tonightAction:
            'Keep your bedroom cool and well-ventilated, and consider side-sleeping posture tonight.',
          source: 'wearable',
        });
      }
    }

    // 1e. Respiratory Rate Shift (only when respiratoryRate sensor is supported and value is present)
    const currentResp =
      w.respiratoryRate && w.respiratoryRate > 0
        ? w.respiratoryRate
        : context.vitalsSnapshot?.respiratoryRate && context.vitalsSnapshot.respiratoryRate > 0
          ? context.vitalsSnapshot.respiratoryRate
          : 0;
    if (canUseSensor('respiratoryRate') && currentResp > 0) {
      const priorResps = priorSessions
        .map((s) => s.respiratoryRate ?? 0)
        .filter((v) => v > 0);
      if (priorResps.length >= 2) {
        const baselineResp = priorResps.reduce((a, b) => a + b, 0) / priorResps.length;
        const deltaResp = currentResp - baselineResp;
        if (Math.abs(deltaResp) >= 1.5) {
          items.push({
            id: 'resp-rate-shift',
            title: 'Respiratory Rate Shift',
            severity: Math.abs(deltaResp) >= 2.5 ? 'elevated' : 'watch',
            metricValue: `${currentResp.toFixed(1)} br/min (${deltaResp > 0 ? '+' : ''}${deltaResp.toFixed(1)} vs ${baselineResp.toFixed(1)} avg)`,
            explanation:
              'Overnight breathing rate shifted away from your recent resting baseline, which can accompany higher recovery demand.',
            tonightAction:
              'Prioritize rest and hydration today, and see whether your breathing rate settles over the next couple of nights.',
            source: 'wearable',
          });
        }
      } else if (currentResp > 18 || currentResp < 10) {
        items.push({
          id: 'resp-rate-shift',
          title: 'Respiratory Rate Outside Typical Range',
          severity: 'watch',
          metricValue: `${currentResp.toFixed(1)} br/min`,
          explanation:
            'Overnight breathing rate sat outside the typical calm adult wellness range (12–18 br/min).',
          tonightAction:
            'Give yourself extra wind-down time tonight and track a few more nights to establish your personal baseline.',
          source: 'wearable',
        });
      }
    }

    // 1f. Low Deep/REM Restorative Ratio (only when sleep stages are present)
    const totalStageMin =
      w.stageTotalsMin.Awake +
      w.stageTotalsMin.REM +
      w.stageTotalsMin.Core +
      w.stageTotalsMin.Deep;
    const hasStages = canUseSensor('sleepStages') && totalStageMin > 0 && w.hypnogram.length > 0;
    if (hasStages) {
      const deepPct = Math.round((w.stageTotalsMin.Deep / totalStageMin) * 100);
      const remPct = Math.round((w.stageTotalsMin.REM / totalStageMin) * 100);
      const restorativePct = Math.round(
        ((w.stageTotalsMin.Deep + w.stageTotalsMin.REM) / totalStageMin) * 100
      );
      if (restorativePct < 30 || deepPct < 13 || remPct < 15) {
        items.push({
          id: 'low-restorative-stages',
          title: 'Low Deep & REM Ratio',
          severity: 'watch',
          metricValue: `${restorativePct}% restorative (${deepPct}% Deep · ${remPct}% REM)`,
          explanation:
            'Deep and REM sleep made up a smaller share of your night than typical restorative wellness targets (around 35–45% combined).',
          tonightAction:
            'Keep your bedroom cool (65–68°F), limit late caffeine or alcohol, and protect a steady wake time.',
          source: 'wearable',
        });
      }
    }

    // 1g. Fragmented Sleep (efficiency or awake time when present)
    if (
      (w.efficiencyPct > 0 && w.efficiencyPct < 82) ||
      (hasStages && w.stageTotalsMin.Awake >= 45)
    ) {
      const metricLabel =
        hasStages && w.stageTotalsMin.Awake > 0
          ? `${w.stageTotalsMin.Awake}m awake${w.efficiencyPct > 0 ? ` · ${w.efficiencyPct}% eff` : ''}`
          : `${w.efficiencyPct}% efficiency`;
      items.push({
        id: 'fragmented-sleep',
        title: 'Fragmented Sleep',
        severity: 'watch',
        metricValue: metricLabel,
        explanation: 'Extended wakeful periods interrupted continuous overnight recovery cycles.',
        tonightAction: 'Dim screens 45 minutes before bed and keep light and noise minimal.',
        source: 'wearable',
      });
    }
  }

  // ── 2. Universal Sleep Insights (Work for Manual Sleep Logs AND Wearable Sessions) ──

  // 2a. Sleep Target vs. Actual
  const durationDeltaMin = resolved.totalDurationMin - goalMin;
  if (durationDeltaMin <= -90) {
    items.push({
      id: 'sleep-target-shortfall',
      title: 'Below Sleep Target',
      severity: durationDeltaMin <= -150 ? 'elevated' : 'watch',
      metricValue: `${formatMinutesToHm(resolved.totalDurationMin)} (${formatSignedMinutesToHm(durationDeltaMin)} vs ${formatMinutesToHm(goalMin)})`,
      explanation:
        'Logged sleep fell notably short of your nightly target, which can weigh on next-day energy and recovery.',
      tonightAction: 'Aim to start your wind-down 30–45 minutes earlier tonight to close the gap.',
      source: 'sleep_log',
    });
  } else if (durationDeltaMin < -30) {
    items.push({
      id: 'sleep-target-mild-shortfall',
      title: 'Slightly Under Sleep Target',
      severity: 'watch',
      metricValue: `${formatMinutesToHm(resolved.totalDurationMin)} (${formatSignedMinutesToHm(durationDeltaMin)} vs ${formatMinutesToHm(goalMin)})`,
      explanation:
        'You finished just shy of your nightly sleep goal; small shortfalls can accumulate over the week.',
      tonightAction: 'Aim for lights out 20–30 minutes earlier tonight to stay on target.',
      source: 'sleep_log',
    });
  } else {
    const lowQualityNote =
      resolved.subjectiveRating !== null && resolved.subjectiveRating <= 2;
    items.push({
      id: 'sleep-target-met',
      title: 'Sleep Target Achieved',
      severity: 'optimal',
      metricValue: `${formatMinutesToHm(resolved.totalDurationMin)} (${durationDeltaMin >= 0 ? `+${formatMinutesToHm(durationDeltaMin)}` : formatSignedMinutesToHm(durationDeltaMin)} vs goal)`,
      explanation: lowQualityNote
        ? 'You met your duration target, though your morning quality rating was low—worth tracking any evening recovery disruptors.'
        : 'Your sleep duration aligned well with your nightly recovery goal.',
      tonightAction: 'Keep a similar bedtime and wake window tonight to reinforce this rhythm.',
      source: 'sleep_log',
    });
  }

  // 2b. 7-Day Sleep Debt Trend (requires >= 2 tracked nights)
  const debt = context.sleepDebt;
  if (debt && debt.trackedDays >= 2) {
    if (debt.balanceMin <= -90) {
      items.push({
        id: 'sleep-debt-building',
        title: 'Sleep Debt Building',
        severity: debt.balanceMin <= -180 ? 'elevated' : 'watch',
        metricValue: `${formatSignedMinutesToHm(debt.balanceMin)} over ${debt.trackedDays} nights`,
        explanation: `Your recent ${debt.trackedDays}-night average (${formatMinutesToHm(debt.avgDurationMin)}) is trailing your ${formatMinutesToHm(debt.goalMin)} nightly goal.`,
        tonightAction:
          'Protect an extra 30 minutes of sleep tonight and consider lighter recovery work if energy feels low.',
        source: 'sleep_log',
      });
    } else if (debt.balanceMin >= 30 && debt.trackedDays >= 3) {
      items.push({
        id: 'sleep-bank-surplus',
        title: 'Sleep Bank in Surplus',
        severity: 'optimal',
        metricValue: `${formatSignedMinutesToHm(debt.balanceMin)} over ${debt.trackedDays} nights`,
        explanation: `You have averaged ${formatMinutesToHm(debt.avgDurationMin)} per night recently, maintaining a steady recovery buffer.`,
        tonightAction:
          'Maintain your current sleep schedule—great foundation for consistent training.',
        source: 'sleep_log',
      });
    }
  }

  // 2c. Bedtime Consistency / Circadian Drift (requires >= 3 tracked nights)
  const circadian = context.circadian;
  if (circadian?.ready && circadian.avgBedtimeLabel && circadian.consistencyPct !== null) {
    const nightBedFromNoon = parseBedtimeMinutesFromNoon(resolved.bedtimeLabel);
    const meanBedFromNoon =
      circadian.meanBedtimeFromNoon ?? parseBedtimeMinutesFromNoon(circadian.avgBedtimeLabel);
    const signedDriftMin =
      nightBedFromNoon !== null && meanBedFromNoon !== null
        ? Math.round(nightBedFromNoon - meanBedFromNoon)
        : null;
    const absDriftMin = signedDriftMin !== null ? Math.abs(signedDriftMin) : 0;

    if (signedDriftMin !== null && absDriftMin >= 45) {
      const direction = signedDriftMin > 0 ? 'later' : 'earlier';
      items.push({
        id: 'circadian-bedtime-drift',
        title: 'Bedtime Drift Detected',
        severity: 'watch',
        metricValue: `${absDriftMin}m ${direction} than ${circadian.avgBedtimeLabel} avg`,
        explanation:
          'Going to bed well outside your usual window can shift your circadian rhythm and affect next-day alertness.',
        tonightAction: `Begin winding down near ${circadian.windDownStartLabel ?? circadian.avgBedtimeLabel} to anchor your sleep schedule.`,
        source: 'sleep_log',
      });
    } else if (circadian.stdDevMin !== null && circadian.stdDevMin >= 45) {
      items.push({
        id: 'circadian-variable-schedule',
        title: 'Variable Bedtime Schedule',
        severity: 'watch',
        metricValue: `${circadian.consistencyPct}% consistency (±${circadian.stdDevMin}m)`,
        explanation: `Your bedtimes over the last ${circadian.trackedNights} nights varied by ±${circadian.stdDevMin} minutes around ${circadian.avgBedtimeLabel}.`,
        tonightAction: `Anchor tonight's wind-down between ${circadian.windDownStartLabel} and ${circadian.windDownEndLabel}.`,
        source: 'sleep_log',
      });
    } else if (circadian.consistencyPct >= 80 && circadian.stdDevMin !== null) {
      items.push({
        id: 'circadian-steady-rhythm',
        title: 'Steady Bedtime Rhythm',
        severity: 'optimal',
        metricValue: `${circadian.consistencyPct}% consistency (±${circadian.stdDevMin}m)`,
        explanation: `Your recent bedtimes stay closely grouped around ${circadian.avgBedtimeLabel}, supporting reliable circadian alignment.`,
        tonightAction: `Keep starting wind-down near ${circadian.windDownStartLabel} to sustain this rhythm.`,
        source: 'sleep_log',
      });
    }
  }

  // 2d. Subjective Quality & Behavioral Tags (when logged)
  if (resolved.subjectiveRating !== null && resolved.subjectiveRating <= 2) {
    items.push({
      id: 'low-subjective-quality',
      title: 'Low Morning Freshness',
      severity: 'watch',
      metricValue: `Sleep Score ${resolved.score}/100 · ${formatSleepQualityLabel(resolved.subjectiveRating)}`,
      explanation:
        'You rated this night low on subjective restfulness, a helpful recovery cue even when hours look fine.',
      tonightAction: 'Prioritize a cool, dark room and gentle recovery movement today.',
      source: 'sleep_log',
    });
  }

  if (resolved.tags.includes('Late Caffeine')) {
    items.push({
      id: 'tag-late-caffeine',
      title: 'Late Caffeine Logged',
      severity: 'watch',
      metricValue: 'Behavioral factor',
      explanation:
        'Caffeine late in the day can delay sleep onset and reduce perceived overnight recovery.',
      tonightAction: 'Try shifting your caffeine cutoff 8+ hours before bedtime for smoother rest.',
      source: 'sleep_log',
    });
  }

  if (resolved.tags.includes('Alcohol')) {
    items.push({
      id: 'tag-alcohol',
      title: 'Alcohol Logged',
      severity: 'watch',
      metricValue: 'Behavioral factor',
      explanation:
        'Evening alcohol can fragment second-half sleep cycles and keep overnight heart rate slightly elevated.',
      tonightAction:
        'Finish drinks 3+ hours before bed and pair with extra water to support steadier recovery.',
      source: 'sleep_log',
    });
  }

  if (resolved.tags.includes('High Stress')) {
    items.push({
      id: 'tag-high-stress',
      title: 'High Stress Logged',
      severity: 'watch',
      metricValue: 'Recovery watch',
      explanation:
        'Elevated evening stress can make it harder to wind down and stay in continuous restorative sleep.',
      tonightAction:
        'Add a 5–10 minute breathwork or light mobility down-regulation routine before bed tonight.',
      source: 'sleep_log',
    });
  }

  // Sort elevated -> watch -> optimal so actionable recovery signals surface first
  return items.sort((a, b) => SEVERITY_PRIORITY[a.severity] - SEVERITY_PRIORITY[b.severity]);
}
