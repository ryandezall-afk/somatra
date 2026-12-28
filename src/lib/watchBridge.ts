import { registerPlugin } from '@capacitor/core';
import { isIosNativePlatform } from './platform';

export interface StartWatchWorkoutOptions {
  activityType?: string | null;
  title?: string | null;
}

export interface StartWatchWorkoutResult {
  launched: boolean;
  reason?: string;
}

interface SomatraWatchPluginInterface {
  startWatchWorkout(options: { activityType: string; title?: string }): Promise<StartWatchWorkoutResult>;
  pauseWatchWorkout(): Promise<{ sent: boolean }>;
  resumeWatchWorkout(): Promise<{ sent: boolean }>;
  endWatchWorkout(): Promise<{ sent: boolean }>;
}

const SomatraWatch = registerPlugin<SomatraWatchPluginInterface>('SomatraWatch');

/**
 * Normalizes Somatra workout categories and freestyle activity IDs into a
 * canonical token understood by `WatchSessionBridge.workoutConfiguration(for:)`.
 */
export function normalizeWatchActivityType(input?: string | null): string {
  const raw = (input ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!raw) return 'hiit';
  if (raw.includes('treadmill') || raw === 'indoor_run') return 'indoor_run';
  if (raw.includes('run') || raw.includes('jog')) return 'run';
  if (raw.includes('walk') || raw.includes('hike')) return 'walk';
  if (raw.includes('spin') || raw === 'indoor_cycle' || raw === 'indoor_cycling') return 'indoor_cycle';
  if (raw.includes('cycl') || raw.includes('bike') || raw.includes('ride')) return 'cycling';
  if (raw.includes('strength') || raw.includes('weight') || raw.includes('lift') || raw.includes('upper') || raw.includes('lower')) {
    return 'strength';
  }
  if (raw.includes('yoga') || raw.includes('pilates') || raw.includes('meditation') || raw.includes('mindful')) {
    return 'yoga';
  }
  if (raw.includes('mobility') || raw.includes('stretch') || raw.includes('flex') || raw.includes('recovery')) {
    return 'mobility';
  }
  if (raw.includes('core') || raw.includes('abs')) return 'core';
  return 'hiit';
}

/**
 * Non-blocking iOS helper that asks the paired Apple Watch to wake up and start
 * a live HKWorkoutSession via `HKHealthStore.startWatchApp(with:)`.
 * Gracefully no-ops on Web/Android or when no Apple Watch is paired.
 */
export async function startWatchWorkout(
  options: StartWatchWorkoutOptions = {}
): Promise<StartWatchWorkoutResult> {
  if (!isIosNativePlatform()) {
    return { launched: false, reason: 'not_ios' };
  }

  try {
    const activityType = normalizeWatchActivityType(options.activityType);
    const title = options.title?.trim() || undefined;
    return await SomatraWatch.startWatchWorkout({ activityType, title });
  } catch (err) {
    return {
      launched: false,
      reason: err instanceof Error ? err.message : 'watch_bridge_unavailable',
    };
  }
}

export async function pauseWatchWorkout(): Promise<void> {
  if (!isIosNativePlatform()) return;
  try {
    await SomatraWatch.pauseWatchWorkout();
  } catch {
    // Non-blocking: ignore if no Apple Watch is paired or reachable
  }
}

export async function resumeWatchWorkout(): Promise<void> {
  if (!isIosNativePlatform()) return;
  try {
    await SomatraWatch.resumeWatchWorkout();
  } catch {
    // Non-blocking
  }
}

export async function endWatchWorkout(): Promise<void> {
  if (!isIosNativePlatform()) return;
  try {
    await SomatraWatch.endWatchWorkout();
  } catch {
    // Non-blocking
  }
}
