import type {
  HrZoneDistribution,
  WorkoutCategory,
  WorkoutEffortLevel,
} from '../types/somatra';

/**
 * Low resting metabolic calorie multiplier (~1.2 kcal/min) used for Meditation sessions
 * instead of an active workout burn estimate.
 */
export const RESTING_MEDITATION_KCAL_PER_MIN = 1.2;

export function getCategoryCaloriesPerMin(category: WorkoutCategory): number {
  switch (category) {
    case 'HIIT':
      return 11;
    case 'Strength':
    case 'Cardio':
      return 8.5;
    case 'Yoga':
    case 'Mobility':
      return 5;
    case 'Meditation':
      return RESTING_MEDITATION_KCAL_PER_MIN;
  }
}

export function computeEstimatedCalories(
  durationSec: number,
  category: WorkoutCategory
): number {
  const safeDuration = Math.max(0, durationSec);
  if (safeDuration === 0) return 0;
  return Math.max(1, Math.round((safeDuration / 60) * getCategoryCaloriesPerMin(category)));
}

export interface EffortLevelMeta {
  level: WorkoutEffortLevel;
  rpe: number;
  segments: 1 | 2 | 3 | 4;
  color: string;
  bg: string;
  ring: string;
}

export const EFFORT_LEVEL_LIST: EffortLevelMeta[] = [
  {
    level: 'Easy',
    rpe: 3,
    segments: 1,
    color: '#00D9F5',
    bg: 'rgba(0,217,245,0.20)',
    ring: 'rgba(0,217,245,0.45)',
  },
  {
    level: 'Moderate',
    rpe: 5,
    segments: 2,
    color: '#00F5A0',
    bg: 'rgba(0,245,160,0.20)',
    ring: 'rgba(0,245,160,0.45)',
  },
  {
    level: 'Hard',
    rpe: 8,
    segments: 3,
    color: '#F59E0B',
    bg: 'rgba(245,158,11,0.22)',
    ring: 'rgba(245,158,11,0.50)',
  },
  {
    level: 'Max',
    rpe: 10,
    segments: 4,
    color: '#F43F5E',
    bg: 'rgba(244,63,94,0.24)',
    ring: 'rgba(244,63,94,0.55)',
  },
];

export const EFFORT_LEVEL_META: Record<WorkoutEffortLevel, EffortLevelMeta> = {
  Easy: EFFORT_LEVEL_LIST[0],
  Moderate: EFFORT_LEVEL_LIST[1],
  Hard: EFFORT_LEVEL_LIST[2],
  Max: EFFORT_LEVEL_LIST[3],
};

export function deriveEffortFromHrZone(zone: 1 | 2 | 3 | 4 | 5): {
  level: WorkoutEffortLevel;
  rpe: number;
} {
  switch (zone) {
    case 1:
      return { level: 'Easy', rpe: 3 };
    case 2:
      return { level: 'Moderate', rpe: 5 };
    case 3:
      return { level: 'Moderate', rpe: 6 };
    case 4:
      return { level: 'Hard', rpe: 8 };
    case 5:
      return { level: 'Max', rpe: 10 };
  }
}

export function deriveEffortLevelFromRpe(rpe: number): WorkoutEffortLevel {
  const clean = Math.max(1, Math.min(10, Math.round(rpe)));
  if (clean <= 3) return 'Easy';
  if (clean <= 6) return 'Moderate';
  if (clean <= 8) return 'Hard';
  return 'Max';
}

/**
 * Monotonic RPE 1–10 calorie burn multiplier used when no live HR sensor is connected.
 * Anchored around RPE 5–6 (~1.0x): RPE 1 = 0.70x, RPE 3 = 0.82x, RPE 5 = 0.94x,
 * RPE 6 = 1.00x, RPE 8 = 1.12x, RPE 10 = 1.24x.
 */
export function getRpeCalorieMultiplier(rpe: number): number {
  const clean = Math.max(1, Math.min(10, Math.round(rpe)));
  return Number((0.7 + (clean - 1) * 0.06).toFixed(2));
}

/**
 * Session-RPE Training Load (Foster method): duration (minutes) × RPE (1–10).
 */
export function computeTrainingLoad(durationSec: number, rpe: number): number {
  const safeMinutes = Math.max(0, durationSec) / 60;
  const cleanRpe = Math.max(1, Math.min(10, Math.round(rpe)));
  return Math.round(safeMinutes * cleanRpe);
}

/**
 * Computes real HR zone percentages summing to 100% from recorded BPM samples.
 * Returns null when no wearable HR samples exist (real-data-first guarantee).
 */
export function computeHrZoneDistribution(hrHistory: number[]): HrZoneDistribution | null {
  if (hrHistory.length === 0) return null;
  const counts = { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };
  for (const bpm of hrHistory) {
    if (bpm < 115) counts.z1 += 1;
    else if (bpm < 135) counts.z2 += 1;
    else if (bpm < 152) counts.z3 += 1;
    else if (bpm < 169) counts.z4 += 1;
    else counts.z5 += 1;
  }
  const total = hrHistory.length;
  const z1 = Math.round((counts.z1 / total) * 100);
  const z2 = Math.round((counts.z2 / total) * 100);
  const z3 = Math.round((counts.z3 / total) * 100);
  const z4 = Math.round((counts.z4 / total) * 100);
  const z5 = Math.max(0, 100 - z1 - z2 - z3 - z4);
  return { z1, z2, z3, z4, z5 };
}

export function computeWorkoutTimeMetrics(elapsedSec: number, totalDurationSec: number): {
  elapsedSec: number;
  totalSec: number;
  remainingSec: number;
  progressPct: number;
} {
  const safeElapsed = Math.max(0, Math.floor(elapsedSec));
  const safeTotal = Math.max(60, Math.floor(totalDurationSec));
  const remainingSec = Math.max(0, safeTotal - safeElapsed);
  const progressPct = Math.min(100, Math.round((safeElapsed / safeTotal) * 100));
  return {
    elapsedSec: safeElapsed,
    totalSec: safeTotal,
    remainingSec,
    progressPct,
  };
}
