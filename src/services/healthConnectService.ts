import { Capacitor } from '@capacitor/core';
import type {
  HealthDataType,
  HealthPlugin,
  HealthSample,
  SleepState,
  Workout,
  WorkoutType,
} from '@capgo/capacitor-health';
import { getEcosystemClient, getSession } from '../lib/ecosystem';
import type {
  DailyWellnessSnapshot,
  HealthVitalsSnapshot,
  HrZoneDistribution,
  SleepSessionTelemetry,
  SleepStageSegment,
  SleepStageType,
  WearableProviderId,
  WorkoutCategory,
  WorkoutLogEntry,
} from '../types/somatra';
import { computeHrZoneDistribution } from './workoutMetrics';
import {
  fetchDailyWellnessFromSupabase,
  fetchLatestHealthVitalsFromSupabase,
  fetchWearableSleepSessionsFromSupabase,
  getLocalDailyWellness,
  mergeDailyWellnessSnapshots,
  mergeHealthVitalsSnapshots,
  mergeSleepSessionTelemetry,
  saveLocalDailyWellness,
  syncDailyWellnessToSupabase,
  syncHealthVitalsToSupabase,
  syncWearableSleepToSupabase,
  syncWorkoutLogToSupabase,
} from './fitnessSync';
import { getLocalDateKey } from './youtubeCatalog';

export const HEALTH_CONNECT_READ_TYPES: HealthDataType[] = [
  'sleep',
  'heartRate',
  'restingHeartRate',
  'heartRateVariability',
  'oxygenSaturation',
  'respiratoryRate',
  'vo2Max',
  'steps',
  'workouts',
  'calories',
  'totalCalories',
];

export const HEALTH_SLEEP_SAMPLE_LIMIT = 2000;
export const HEALTH_HR_SAMPLE_LIMIT = 10000;
export const WORKOUT_HR_WINDOW_SAMPLE_LIMIT = 3000;

export const IOS_HEALTHKIT_PERMISSIONS_HELP =
  'No Apple Health data was found. On iOS, open Settings → Health → Data Access & Devices → Somatra and enable read access for Sleep, Heart Rate, HRV, and Workouts, then sync again.';

export const WORKOUT_SYNC_BUFFER_MS = 2 * 60 * 1000; // ±2 minute buffer around workout window

export interface WorkoutWindowSyncResult {
  available: boolean;
  foundData: boolean;
  avgHr: number | null;
  maxHr: number | null;
  hrZones: HrZoneDistribution | null;
  caloriesBurned: number | null;
  hrSampleCount: number;
  calorieSampleCount: number;
  error?: string;
}

const LAST_SYNC_STORAGE_KEY = 'somatra_health_connect_last_sync_v1';
const SYNCED_WORKOUT_IDS_STORAGE_KEY = 'somatra_health_connect_workout_ids_v1';

export interface HealthConnectAvailability {
  available: boolean;
  platform: 'android' | 'ios' | 'web';
  reason?: string;
}

export interface HealthConnectPermissionResult {
  available: boolean;
  granted: boolean;
  readAuthorized: HealthDataType[];
  readDenied: HealthDataType[];
  reason?: string;
}

export interface HealthConnectSyncResult {
  available: boolean;
  synced: boolean;
  syncedAt: string | null;
  sleepSessions: Record<string, SleepSessionTelemetry>;
  latestSleep: SleepSessionTelemetry | null;
  latestVitals: HealthVitalsSnapshot | null;
  todayWellness: DailyWellnessSnapshot | null;
  newWorkouts: WorkoutLogEntry[];
  hrSamples?: HealthSample[];
  activeCalorieSamples?: HealthSample[];
  counts: {
    sleepNights: number;
    wellnessDays: number;
    newWorkouts: number;
    skippedWorkouts: number;
  };
  error?: string;
}

/**
 * Computes the Health Connect query window `[startedAt - 2m, endedAt + 2m]`
 * around a completed workout session.
 */
export function buildWorkoutHealthConnectWindow(
  startedAtIso: string,
  endedAtIso: string,
  bufferMs: number = WORKOUT_SYNC_BUFFER_MS
): { startDate: string; endDate: string; startMs: number; endMs: number } | null {
  const rawStart = Date.parse(startedAtIso);
  const rawEnd = Date.parse(endedAtIso);
  if (Number.isNaN(rawStart) || Number.isNaN(rawEnd)) return null;
  const startMs = Math.min(rawStart, rawEnd) - Math.max(0, bufferMs);
  const endMs = Math.max(rawStart, rawEnd) + Math.max(0, bufferMs);
  return {
    startDate: new Date(startMs).toISOString(),
    endDate: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };
}

/**
 * Computes real workout telemetry (`avgHr`, `maxHr`, `hrZones`, `caloriesBurned`)
 * strictly from Health Connect `HeartRate` and `ActiveCaloriesBurned` samples
 * falling within the requested window. Returns `null` for any missing metric
 * instead of guessing.
 */
export function computeWorkoutWindowTelemetry(
  hrSamples: HealthSample[],
  activeCalorieSamples: HealthSample[],
  window?: { startMs: number; endMs: number }
): {
  foundData: boolean;
  avgHr: number | null;
  maxHr: number | null;
  hrZones: HrZoneDistribution | null;
  caloriesBurned: number | null;
  hrSampleCount: number;
  calorieSampleCount: number;
} {
  const inWindow = (s: HealthSample): boolean => {
    if (!window) return true;
    const sStart = Date.parse(s.startDate);
    const sEnd = Date.parse(s.endDate || s.startDate);
    if (Number.isNaN(sStart)) return false;
    const effectiveEnd = Number.isNaN(sEnd) ? sStart : sEnd;
    return effectiveEnd >= window.startMs && sStart <= window.endMs;
  };

  const validHr = hrSamples
    .filter((s) => inWindow(s) && Number.isFinite(s.value) && s.value > 25 && s.value < 230)
    .map((s) => Math.round(s.value));

  const validCals = activeCalorieSamples
    .filter((s) => inWindow(s) && Number.isFinite(s.value) && s.value > 0)
    .map((s) => s.value);

  const avgHr =
    validHr.length > 0
      ? Math.round(validHr.reduce((sum, v) => sum + v, 0) / validHr.length)
      : null;
  const maxHr = validHr.length > 0 ? Math.max(...validHr) : null;
  const hrZones = validHr.length > 0 ? computeHrZoneDistribution(validHr) : null;
  const caloriesBurned =
    validCals.length > 0
      ? Math.max(1, Math.round(validCals.reduce((sum, v) => sum + v, 0)))
      : null;

  return {
    foundData: avgHr !== null || caloriesBurned !== null,
    avgHr,
    maxHr,
    hrZones,
    caloriesBurned,
    hrSampleCount: validHr.length,
    calorieSampleCount: validCals.length,
  };
}

/**
 * Queries Android Health Connect for real `HeartRate` and `ActiveCaloriesBurned`
 * records between `startedAt` and `endedAt` (with a ±2 minute buffer).
 */
export async function syncWorkoutTelemetryFromHealthConnect(params: {
  startedAt: string;
  endedAt: string;
  requestPermissionsIfNeeded?: boolean;
}): Promise<WorkoutWindowSyncResult> {
  const empty: WorkoutWindowSyncResult = {
    available: false,
    foundData: false,
    avgHr: null,
    maxHr: null,
    hrZones: null,
    caloriesBurned: null,
    hrSampleCount: 0,
    calorieSampleCount: 0,
  };

  const window = buildWorkoutHealthConnectWindow(params.startedAt, params.endedAt);
  if (!window) {
    return { ...empty, error: 'Invalid workout timestamps.' };
  }

  const availability = await checkHealthConnectAvailability();
  if (!availability.available) {
    return { ...empty, available: false, error: availability.reason };
  }

  try {
    const { plugin: Health } = await getHealthPlugin();
    const authStatus = await Health.checkAuthorization({
      read: ['heartRate', 'calories'],
    });
    let authorized = authStatus.readAuthorized ?? [];

    if (authorized.length === 0 && params.requestPermissionsIfNeeded) {
      const req = await requestHealthConnectPermissions();
      authorized = req.readAuthorized;
      if (!req.granted) {
        return {
          ...empty,
          available: true,
          error:
            req.reason ??
            (availability.platform === 'ios'
              ? IOS_HEALTHKIT_PERMISSIONS_HELP
              : 'Health Connect permissions were not granted.'),
        };
      }
    }

    if (authorized.length === 0) {
      return {
        ...empty,
        available: true,
        error:
          availability.platform === 'ios'
            ? IOS_HEALTHKIT_PERMISSIONS_HELP
            : 'Grant Health Connect permissions to check watch workout data.',
      };
    }

    const [hrSamples, activeCalorieSamples] = await Promise.all([
      safeReadSamples('heartRate', window.startDate, window.endDate, WORKOUT_HR_WINDOW_SAMPLE_LIMIT, false),
      safeReadSamples('calories', window.startDate, window.endDate, 500, false),
    ]);

    const computed = computeWorkoutWindowTelemetry(hrSamples, activeCalorieSamples, window);
    return {
      available: true,
      ...computed,
    };
  } catch (err) {
    return {
      ...empty,
      available: true,
      error:
        err instanceof Error
          ? err.message
          : availability.platform === 'ios'
            ? 'Unable to query Apple Health workout window.'
            : 'Unable to query Health Connect workout window.',
    };
  }
}

export function isNativeHealthPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

let cachedHealthPlugin: HealthPlugin | null = null;
let healthPluginLoader: () => Promise<{ Health: HealthPlugin }> = () =>
  import('@capgo/capacitor-health');

export function _setHealthPluginLoaderForTests(
  loader: (() => Promise<{ Health: HealthPlugin }>) | null
): void {
  cachedHealthPlugin = null;
  healthPluginLoader = loader ?? (() => import('@capgo/capacitor-health'));
}

/**
 * Loads the Capacitor Health plugin wrapped in a plain object so JavaScript's
 * Promise resolution never accesses `.then` on Capacitor's native Proxy
 * (which otherwise throws `"Health.then()" is not implemented on android`).
 */
export async function getHealthPlugin(): Promise<{ plugin: HealthPlugin }> {
  if (cachedHealthPlugin) return { plugin: cachedHealthPlugin };
  const mod = await healthPluginLoader();
  cachedHealthPlugin = mod.Health;
  return { plugin: cachedHealthPlugin };
}

export function getLastHealthConnectSyncIso(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(LAST_SYNC_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLastHealthConnectSyncIso(iso: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LAST_SYNC_STORAGE_KEY, iso);
  } catch {
    // ignore storage quota errors
  }
}

function readSyncedWorkoutKeys(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(SYNCED_WORKOUT_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSyncedWorkoutKeys(keys: Set<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const trimmed = Array.from(keys).slice(-500);
    localStorage.setItem(SYNCED_WORKOUT_IDS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

/**
 * Checks whether native Health Connect (Android) / HealthKit (iOS) is available.
 * On Web, safely returns `{ available: false, platform: 'web' }` without throwing.
 */
export async function checkHealthConnectAvailability(): Promise<HealthConnectAvailability> {
  if (!isNativeHealthPlatform()) {
    return {
      available: false,
      platform: 'web',
      reason: 'Native Apple Health / Health Connect sync is only available in the mobile app.',
    };
  }

  try {
    const { plugin: Health } = await getHealthPlugin();
    const res = await Health.isAvailable();
    const platform =
      res.platform ?? (Capacitor.getPlatform() === 'ios' ? 'ios' : 'android');
    return {
      available: Boolean(res.available),
      platform,
      reason: res.reason,
    };
  } catch (err) {
    const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
    return {
      available: false,
      platform,
      reason:
        err instanceof Error
          ? err.message
          : platform === 'ios'
            ? 'Unable to check Apple Health availability.'
            : 'Unable to check Health Connect availability.',
    };
  }
}

/**
 * Requests read permissions for Sleep, HR, HRV, SpO2, Respiratory Rate, Steps,
 * Exercise/Workouts, and Total Calories from Android Health Connect.
 */
export async function requestHealthConnectPermissions(): Promise<HealthConnectPermissionResult> {
  const availability = await checkHealthConnectAvailability();
  if (!availability.available) {
    return {
      available: false,
      granted: false,
      readAuthorized: [],
      readDenied: [...HEALTH_CONNECT_READ_TYPES],
      reason: availability.reason,
    };
  }

  try {
    const { plugin: Health } = await getHealthPlugin();
    const status = await Health.requestAuthorization({
      read: HEALTH_CONNECT_READ_TYPES,
    });
    const readAuthorized = status.readAuthorized ?? [];
    const readDenied = status.readDenied ?? [];
    return {
      available: true,
      granted: readAuthorized.length > 0,
      readAuthorized,
      readDenied,
      reason:
        readAuthorized.length === 0
          ? availability.platform === 'ios'
            ? IOS_HEALTHKIT_PERMISSIONS_HELP
            : 'No Health Connect permissions were granted.'
          : undefined,
    };
  } catch (err) {
    return {
      available: true,
      granted: false,
      readAuthorized: [],
      readDenied: [...HEALTH_CONNECT_READ_TYPES],
      reason:
        err instanceof Error
          ? err.message
          : availability.platform === 'ios'
            ? 'Apple Health permission request failed.'
            : 'Health Connect permission request failed.',
    };
  }
}

export async function openNativeHealthConnectSettings(): Promise<boolean> {
  if (!isNativeHealthPlatform()) return false;
  // On iOS, Health.openHealthConnectSettings() is a no-op because Apple does not allow
  // apps to deep-link directly into HealthKit permissions; return false so callers can
  // show IOS_HEALTHKIT_PERMISSIONS_HELP.
  if (Capacitor.getPlatform() === 'ios') return false;
  try {
    const { plugin: Health } = await getHealthPlugin();
    await Health.openHealthConnectSettings();
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Data mapping & aggregation helpers
// ---------------------------------------------------------------------------

function mapSleepStateToSomatra(state?: SleepState): SleepStageType {
  switch (state) {
    case 'awake':
      return 'Awake';
    case 'rem':
      return 'REM';
    case 'deep':
      return 'Deep';
    case 'light':
    case 'asleep':
    case 'inBed':
    default:
      return 'Core';
  }
}

function formatClockTimeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function mapWorkoutTypeToCategory(type: WorkoutType): WorkoutCategory {
  switch (type) {
    case 'highIntensityIntervalTraining':
    case 'bootCamp':
    case 'crossTraining':
    case 'jumpRope':
    case 'burpee':
    case 'jumpingJack':
    case 'kickboxing':
    case 'boxing':
      return 'HIIT';
    case 'yoga':
    case 'pilates':
    case 'taiChi':
    case 'barre':
      return 'Yoga';
    case 'stretching':
    case 'flexibility':
    case 'cooldown':
    case 'preparationAndRecovery':
      return 'Mobility';
    case 'meditation':
    case 'guidedBreathing':
    case 'mindAndBody':
      return 'Meditation';
    case 'strengthTraining':
    case 'functionalStrengthTraining':
    case 'traditionalStrengthTraining':
    case 'weightlifting':
    case 'calisthenics':
    case 'coreTraining':
    case 'deadlift':
    case 'benchPress':
    case 'plank':
    case 'lunge':
    case 'crunch':
      return 'Strength';
    default:
      return 'Cardio';
  }
}

function formatWorkoutTitle(type: WorkoutType, sourceName?: string): string {
  const spaced = type
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const cleanTitle = spaced === 'Other' ? 'Wearable Workout' : spaced;
  return sourceName ? `${cleanTitle}` : cleanTitle;
}

function buildWorkoutDedupKey(workout: Workout): string {
  if (workout.platformId && workout.platformId.trim()) {
    return `hc:${workout.platformId.trim()}`;
  }
  const startBucket = Math.round(Date.parse(workout.startDate) / 60000);
  const durBucket = Math.round((workout.duration || 0) / 30);
  return `hc:${workout.workoutType}:${startBucket}:${durBucket}`;
}

function averageOf(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function computeSleepScore(totalDurationMin: number, efficiencyPct: number, deepMin: number, remMin: number): number {
  const durationScore = Math.min(45, (totalDurationMin / 480) * 45);
  const efficiencyScore = Math.min(30, (efficiencyPct / 100) * 30);
  const restorativeRatio = totalDurationMin > 0 ? (deepMin + remMin) / totalDurationMin : 0;
  const restorativeScore = Math.min(25, (restorativeRatio / 0.42) * 25);
  return Math.max(30, Math.min(100, Math.round(durationScore + efficiencyScore + restorativeScore)));
}

function isAsleepStageState(state?: SleepState): boolean {
  return state === 'light' || state === 'deep' || state === 'rem' || state === 'asleep';
}

export function buildSleepSessionsFromSamples(
  sleepSamples: HealthSample[],
  hrSamples: HealthSample[],
  spo2Samples: HealthSample[],
  hrvSamples: HealthSample[],
  respSamples: HealthSample[]
): Record<string, SleepSessionTelemetry> {
  // Group sleep samples by wake date (local date of endDate)
  const grouped = new Map<string, HealthSample[]>();
  for (const sample of sleepSamples) {
    const endMs = Date.parse(sample.endDate || sample.startDate);
    if (Number.isNaN(endMs)) continue;
    const wakeDateKey = getLocalDateKey(new Date(endMs));
    const list = grouped.get(wakeDateKey) ?? [];
    list.push(sample);
    grouped.set(wakeDateKey, list);
  }

  const sessions: Record<string, SleepSessionTelemetry> = {};

  for (const [dateKey, nightSamples] of grouped.entries()) {
    const sorted = [...nightSamples].sort(
      (a, b) => Date.parse(a.startDate) - Date.parse(b.startDate)
    );
    const earliestStartMs = Math.min(...sorted.map((s) => Date.parse(s.startDate)));
    const latestEndMs = Math.max(...sorted.map((s) => Date.parse(s.endDate)));
    if (Number.isNaN(earliestStartMs) || Number.isNaN(latestEndMs) || latestEndMs <= earliestStartMs) {
      continue;
    }

    // Flatten stage segments first so we can detect overlapping Apple Watch `inBed` +
    // granular sleep stage samples (`light` / `deep` / `rem` / `asleep`) for the same night.
    const rawSegments: Array<{
      startMs: number;
      durationMin: number;
      rawState?: SleepState;
    }> = [];

    for (const s of sorted) {
      if (Array.isArray(s.stages) && s.stages.length > 0) {
        for (const st of s.stages) {
          const stStartMs = Date.parse(st.startDate);
          if (Number.isNaN(stStartMs)) continue;
          const durationMin = Math.max(
            1,
            Math.round(
              st.durationMinutes ||
                (Date.parse(st.endDate) - stStartMs) / 60000
            )
          );
          rawSegments.push({
            startMs: stStartMs,
            durationMin,
            rawState: st.stage,
          });
        }
      } else {
        const sStartMs = Date.parse(s.startDate);
        const sEndMs = Date.parse(s.endDate);
        if (Number.isNaN(sStartMs)) continue;
        const durationMin = Math.max(
          1,
          Math.round(s.value > 0 ? s.value : (sEndMs - sStartMs) / 60000)
        );
        rawSegments.push({
          startMs: sStartMs,
          durationMin,
          rawState: s.sleepState,
        });
      }
    }

    const hasStageSamples = rawSegments.some((seg) => isAsleepStageState(seg.rawState));

    const hypnogram: SleepStageSegment[] = [];
    const stageTotalsMin: Record<SleepStageType, number> = {
      Awake: 0,
      REM: 0,
      Core: 0,
      Deep: 0,
    };

    let inBedTotalMin = 0;

    for (const seg of rawSegments) {
      if (seg.rawState === 'inBed') {
        inBedTotalMin += seg.durationMin;
        // On Apple Watch / HealthKit, `inBed` spans the entire night alongside granular
        // sleep stages. Exclude `inBed` from stage totals & hypnogram whenever actual
        // sleep stages exist so duration is never double-counted.
        if (hasStageSamples) {
          continue;
        }
      }

      const stage = mapSleepStateToSomatra(seg.rawState);
      const startHourOffset = Math.max(0, (seg.startMs - earliestStartMs) / 3600000);
      hypnogram.push({ startHourOffset, durationMin: seg.durationMin, stage });
      stageTotalsMin[stage] += seg.durationMin;
    }

    hypnogram.sort((a, b) => a.startHourOffset - b.startHourOffset);

    const asleepMin = stageTotalsMin.Core + stageTotalsMin.Deep + stageTotalsMin.REM;
    const rawWindowMin = Math.max(
      1,
      Math.round((latestEndMs - earliestStartMs) / 60000)
    );
    const totalWindowMin =
      inBedTotalMin > 0 ? Math.max(inBedTotalMin, asleepMin + stageTotalsMin.Awake) : rawWindowMin;
    const totalDurationMin = asleepMin > 0 ? asleepMin : rawWindowMin;
    const efficiencyPct = Math.max(
      50,
      Math.min(100, Math.round((totalDurationMin / Math.max(totalDurationMin, totalWindowMin)) * 100))
    );

    // Filter overnight vitals within [earliestStartMs, latestEndMs] sorted chronologically
    const nightHrSamples = hrSamples
      .filter((h) => {
        const t = Date.parse(h.startDate);
        return t >= earliestStartMs && t <= latestEndMs && h.value > 25 && h.value < 220;
      })
      .map((h) => ({ value: h.value, timestampMs: Date.parse(h.startDate) }))
      .sort((a, b) => a.timestampMs - b.timestampMs);
    const nightHr = nightHrSamples.map((h) => h.value);

    const nightSpo2 = spo2Samples
      .filter((o) => {
        const t = Date.parse(o.startDate);
        return t >= earliestStartMs && t <= latestEndMs && o.value >= 70 && o.value <= 100;
      })
      .map((o) => ({ value: o.value, timestampMs: Date.parse(o.startDate) }))
      .sort((a, b) => a.timestampMs - b.timestampMs)
      .map((o) => o.value);

    const nightHrv = hrvSamples
      .filter((v) => {
        const t = Date.parse(v.startDate);
        return t >= earliestStartMs && t <= latestEndMs && v.value > 0;
      })
      .map((v) => v.value);

    const nightResp = respSamples
      .filter((r) => {
        const t = Date.parse(r.startDate);
        return t >= earliestStartMs && t <= latestEndMs && r.value > 0;
      })
      .map((r) => r.value);

    const avgHr = nightHr.length > 0 ? Math.round(averageOf(nightHr)) : 0;
    const lowestHr = nightHr.length > 0 ? Math.round(Math.min(...nightHr)) : avgHr;
    // Compute actual HR nadir minute offset from real timestamped HR samples (0 if unavailable)
    let hrDipMinuteOffset = 0;
    if (nightHrSamples.length >= 2) {
      let minSample = nightHrSamples[0];
      for (const sample of nightHrSamples) {
        if (sample.value < minSample.value) {
          minSample = sample;
        }
      }
      hrDipMinuteOffset = Math.max(0, Math.round((minSample.timestampMs - earliestStartMs) / 60000));
    }
    const avgSpo2 = nightSpo2.length > 0 ? Number(averageOf(nightSpo2).toFixed(1)) : 0;
    const avgHrvMs = nightHrv.length > 0 ? Math.round(averageOf(nightHrv)) : undefined;
    const respiratoryRate = nightResp.length > 0 ? Number(averageOf(nightResp).toFixed(1)) : undefined;

    const sleepScore = computeSleepScore(
      totalDurationMin,
      efficiencyPct,
      stageTotalsMin.Deep,
      stageTotalsMin.REM
    );

    sessions[dateKey] = {
      sessionDate: dateKey,
      bedtimeLabel: formatClockTimeLabel(new Date(earliestStartMs).toISOString()),
      wakeTimeLabel: formatClockTimeLabel(new Date(latestEndMs).toISOString()),
      sleepScore,
      totalDurationMin,
      efficiencyPct,
      avgHr,
      lowestHr,
      hrDipMinuteOffset,
      avgSpo2,
      avgHrvMs,
      respiratoryRate,
      breathingDisturbancesPerHr: 0,
      stageTotalsMin,
      hypnogram,
      overnightHrCurve: nightHr.slice(0, 24).map((v) => Math.round(v)),
      overnightSpo2Curve: nightSpo2.slice(0, 24).map((v) => Number(v.toFixed(1))),
      flags: [],
    };
  }

  return sessions;
}

async function safeReadSamples(
  dataType: HealthDataType,
  startDate: string,
  endDate: string,
  limit = 500,
  ascending = false
): Promise<HealthSample[]> {
  try {
    const { plugin: Health } = await getHealthPlugin();
    const res = await Health.readSamples({
      dataType,
      startDate,
      endDate,
      limit,
      ascending,
    });
    return res.samples ?? [];
  } catch (err) {
    console.warn(`[HealthSync] Failed to read ${dataType}:`, err);
    return [];
  }
}

async function safeQueryDailySteps(
  startDate: string,
  endDate: string
): Promise<Map<string, number>> {
  const stepsByDate = new Map<string, number>();
  try {
    const { plugin: Health } = await getHealthPlugin();
    const agg = await Health.queryAggregated({
      dataType: 'steps',
      startDate,
      endDate,
      bucket: 'day',
      aggregation: 'sum',
    });
    for (const s of agg.samples ?? []) {
      const dateKey = getLocalDateKey(new Date(s.startDate));
      const count = Math.max(0, Math.round(s.values?.sum ?? s.value ?? 0));
      stepsByDate.set(dateKey, (stepsByDate.get(dateKey) ?? 0) + count);
    }
    if (stepsByDate.size > 0) return stepsByDate;
  } catch {
    // Fallback to raw step samples
  }

  const rawSteps = await safeReadSamples('steps', startDate, endDate, 1000);
  for (const s of rawSteps) {
    const dateKey = getLocalDateKey(new Date(s.startDate));
    stepsByDate.set(dateKey, (stepsByDate.get(dateKey) ?? 0) + Math.max(0, Math.round(s.value || 0)));
  }
  return stepsByDate;
}

async function fetchExistingHealthConnectWorkoutMarkers(sinceIso: string): Promise<{
  markers: Set<string>;
  signatures: Array<{ completedMs: number; durationSec: number }>;
}> {
  const markers = readSyncedWorkoutKeys();
  const signatures: Array<{ completedMs: number; durationSec: number }> = [];

  try {
    const supabase = getEcosystemClient();
    const session = await getSession();
    if (!supabase || !session?.user?.id) {
      return { markers, signatures };
    }

    const { data } = await supabase
      .from('fitness_workout_logs')
      .select('notes, completed_at, duration_sec, source')
      .eq('user_id', session.user.id)
      .gte('completed_at', sinceIso)
      .limit(200);

    for (const row of data ?? []) {
      const notes = typeof row.notes === 'string' ? row.notes : '';
      const match = /\[(hc:[^\]]+)\]/.exec(notes);
      if (match?.[1]) {
        markers.add(match[1]);
      }
      if (row.source === 'wearable' && row.completed_at) {
        const completedMs = Date.parse(String(row.completed_at));
        if (!Number.isNaN(completedMs)) {
          signatures.push({
            completedMs,
            durationSec: Number(row.duration_sec) || 0,
          });
        }
      }
    }
  } catch {
    // Fall back to local marker set
  }

  return { markers, signatures };
}

/**
 * Pulls the last 7 days of Sleep, Vitals (HR, HRV, SpO2, Respiratory Rate, Steps),
 * and Workouts from Android Health Connect and upserts them into Supabase:
 * - `fitness_sleep_sessions` (idempotent on `user_id,session_date`)
 * - `fitness_daily_wellness` (idempotent on `user_id,wellness_date`)
 * - `fitness_health_vitals` (idempotent on `user_id,recorded_date,wearable_provider`)
 * - `fitness_workout_logs` (deduplicated so re-syncing never double-awards XP)
 */
export async function syncHealthConnectData(options: {
  wearableProvider: WearableProviderId;
  days?: number;
  requestPermissionsIfNeeded?: boolean;
}): Promise<HealthConnectSyncResult> {
  const emptyResult = (error?: string, available = false): HealthConnectSyncResult => ({
    available,
    synced: false,
    syncedAt: getLastHealthConnectSyncIso(),
    sleepSessions: {},
    latestSleep: null,
    latestVitals: null,
    todayWellness: null,
    newWorkouts: [],
    counts: { sleepNights: 0, wellnessDays: 0, newWorkouts: 0, skippedWorkouts: 0 },
    error,
  });

  const availability = await checkHealthConnectAvailability();
  if (!availability.available) {
    return emptyResult(availability.reason, false);
  }

  try {
    const { plugin: Health } = await getHealthPlugin();
    const authStatus = await Health.checkAuthorization({
      read: HEALTH_CONNECT_READ_TYPES,
    });
    let authorized = authStatus.readAuthorized ?? [];

    if (authorized.length === 0 && options.requestPermissionsIfNeeded !== false) {
      const req = await requestHealthConnectPermissions();
      authorized = req.readAuthorized;
      if (!req.granted) {
        return emptyResult(
          req.reason ??
            (availability.platform === 'ios'
              ? IOS_HEALTHKIT_PERMISSIONS_HELP
              : 'Health Connect permissions were not granted.'),
          true
        );
      }
    }

    if (authorized.length === 0) {
      return emptyResult(
        availability.platform === 'ios'
          ? IOS_HEALTHKIT_PERMISSIONS_HELP
          : 'Grant Health Connect permissions to sync wearable data.',
        true
      );
    }

    const days = Math.max(1, Math.min(30, options.days ?? 7));
    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
    const startIso = startDate.toISOString();
    const endIso = endDate.toISOString();

    // Fetch all streams in parallel (descending order ensures newest nights/workouts are never truncated)
    const [
      sleepSamples,
      hrSamples,
      restingHrSamples,
      hrvSamples,
      spo2Samples,
      respSamples,
      vo2MaxSamples,
      activeCalorieSamples,
      stepsByDate,
      workoutsRes,
    ] = await Promise.all([
      safeReadSamples('sleep', startIso, endIso, HEALTH_SLEEP_SAMPLE_LIMIT, false),
      safeReadSamples('heartRate', startIso, endIso, HEALTH_HR_SAMPLE_LIMIT, false),
      safeReadSamples('restingHeartRate', startIso, endIso, 400, false),
      safeReadSamples('heartRateVariability', startIso, endIso, 400, false),
      safeReadSamples('oxygenSaturation', startIso, endIso, 400, false),
      safeReadSamples('respiratoryRate', startIso, endIso, 400, false),
      safeReadSamples('vo2Max', startIso, endIso, 200, false),
      safeReadSamples('calories', startIso, endIso, 1500, false),
      safeQueryDailySteps(startIso, endIso),
      Health.queryWorkouts({
        startDate: startIso,
        endDate: endIso,
        limit: 100,
        ascending: false,
      }).catch((err) => {
        console.warn('[HealthSync] Failed to query workouts:', err);
        return { workouts: [] as Workout[] };
      }),
    ]);

    const totalSampleCount =
      sleepSamples.length +
      hrSamples.length +
      restingHrSamples.length +
      hrvSamples.length +
      spo2Samples.length +
      respSamples.length +
      vo2MaxSamples.length +
      activeCalorieSamples.length +
      stepsByDate.size +
      (workoutsRes.workouts?.length ?? 0);

    // Apple HealthKit hides read denial by returning empty sample arrays.
    // Surface actionable iOS Settings guidance when an iOS sync returns zero samples.
    if (availability.platform === 'ios' && totalSampleCount === 0) {
      return emptyResult(IOS_HEALTHKIT_PERMISSIONS_HELP, true);
    }

    // 1. Sleep sessions & stages → merge non-destructively with cloud & upsert into `fitness_sleep_sessions`
    const existingCloudSleepMap =
      (await fetchWearableSleepSessionsFromSupabase(Math.max(days + 2, 14))) ?? {};
    const localSleepSessions = buildSleepSessionsFromSamples(
      sleepSamples,
      hrSamples,
      spo2Samples,
      hrvSamples,
      respSamples
    );
    const sleepSessions: Record<string, SleepSessionTelemetry> = {};
    const sortedSleepDates = Object.keys(localSleepSessions).sort();
    for (const dateKey of sortedSleepDates) {
      const mergedSleep =
        mergeSleepSessionTelemetry(existingCloudSleepMap[dateKey], localSleepSessions[dateKey]) ??
        localSleepSessions[dateKey];
      sleepSessions[dateKey] = mergedSleep;
      await syncWearableSleepToSupabase(mergedSleep, options.wearableProvider);
    }
    const latestSleep =
      sortedSleepDates.length > 0
        ? sleepSessions[sortedSleepDates[sortedSleepDates.length - 1]]
        : null;

    // 2. Daily Vitals & Wellness → non-destructively merge & upsert into `fitness_health_vitals` & `fitness_daily_wellness`
    const existingCloudVitals = await fetchLatestHealthVitalsFromSupabase();
    const dailyVitalsDates = new Set<string>();
    const hrByDate = new Map<string, number[]>();
    const rhrByDate = new Map<string, number[]>();
    const hrvByDate = new Map<string, number[]>();
    const spo2ByDate = new Map<string, number[]>();
    const respByDate = new Map<string, number[]>();
    const vo2ByDate = new Map<string, number[]>();

    for (const s of hrSamples) {
      if (s.value <= 25 || s.value >= 230) continue;
      const d = getLocalDateKey(new Date(s.startDate));
      dailyVitalsDates.add(d);
      const list = hrByDate.get(d) ?? [];
      list.push(s.value);
      hrByDate.set(d, list);
    }
    for (const s of restingHrSamples) {
      if (s.value <= 25 || s.value >= 180) continue;
      const d = getLocalDateKey(new Date(s.startDate));
      dailyVitalsDates.add(d);
      const list = rhrByDate.get(d) ?? [];
      list.push(s.value);
      rhrByDate.set(d, list);
    }
    for (const s of hrvSamples) {
      if (s.value <= 0) continue;
      const d = getLocalDateKey(new Date(s.startDate));
      dailyVitalsDates.add(d);
      const list = hrvByDate.get(d) ?? [];
      list.push(s.value);
      hrvByDate.set(d, list);
    }
    for (const s of spo2Samples) {
      if (s.value < 70 || s.value > 100) continue;
      const d = getLocalDateKey(new Date(s.startDate));
      dailyVitalsDates.add(d);
      const list = spo2ByDate.get(d) ?? [];
      list.push(s.value);
      spo2ByDate.set(d, list);
    }
    for (const s of respSamples) {
      if (s.value <= 0) continue;
      const d = getLocalDateKey(new Date(s.startDate));
      dailyVitalsDates.add(d);
      const list = respByDate.get(d) ?? [];
      list.push(s.value);
      respByDate.set(d, list);
    }
    for (const s of vo2MaxSamples) {
      if (s.value < 10 || s.value > 100) continue;
      const d = getLocalDateKey(new Date(s.startDate));
      dailyVitalsDates.add(d);
      const list = vo2ByDate.get(d) ?? [];
      list.push(s.value);
      vo2ByDate.set(d, list);
    }
    for (const d of stepsByDate.keys()) {
      dailyVitalsDates.add(d);
    }

    const sortedVitalsDates = Array.from(dailyVitalsDates).sort();
    const hrvTrend7d: number[] = [];
    for (const d of sortedVitalsDates.slice(-7)) {
      const vals = hrvByDate.get(d) ?? [];
      if (vals.length > 0) {
        hrvTrend7d.push(Math.round(averageOf(vals)));
      }
    }

    let latestVitals: HealthVitalsSnapshot | null = null;
    let todayWellness: DailyWellnessSnapshot | null = null;
    let carryForwardVo2Max = 0;
    const todayKey = getLocalDateKey(endDate);
    let wellnessDays = 0;
    const sourcePlatformLabel = availability.platform === 'ios' ? 'Apple Health' : 'Health Connect';

    for (const dateKey of sortedVitalsDates) {
      const dayHr = hrByDate.get(dateKey) ?? [];
      const dayRhr = rhrByDate.get(dateKey) ?? [];
      const dayHrv = hrvByDate.get(dateKey) ?? [];
      const daySpo2 = spo2ByDate.get(dateKey) ?? [];
      const dayResp = respByDate.get(dateKey) ?? [];
      const dayVo2 = vo2ByDate.get(dateKey) ?? [];
      const daySteps = stepsByDate.get(dateKey) ?? 0;

      if (dayVo2.length > 0) {
        carryForwardVo2Max = Number(averageOf(dayVo2).toFixed(1));
      }

      if (
        dayHr.length > 0 ||
        dayRhr.length > 0 ||
        dayHrv.length > 0 ||
        daySpo2.length > 0 ||
        dayResp.length > 0 ||
        dayVo2.length > 0
      ) {
        const hrvMs = dayHrv.length > 0 ? Math.round(averageOf(dayHrv)) : 0;
        const restingHr =
          dayRhr.length > 0
            ? Math.round(averageOf(dayRhr))
            : dayHr.length > 0
              ? Math.round(Math.min(...dayHr))
              : 0;
        const spo2Pct = daySpo2.length > 0 ? Number(averageOf(daySpo2).toFixed(1)) : 0;
        const respiratoryRate = dayResp.length > 0 ? Number(averageOf(dayResp).toFixed(1)) : 0;
        const vo2Max = carryForwardVo2Max;
        const hrvBaselineMs =
          hrvTrend7d.length > 0 ? Math.round(averageOf(hrvTrend7d)) : hrvMs;

        const vitalsSnapshot: HealthVitalsSnapshot = {
          recordedDate: dateKey,
          readinessScore: hrvMs > 0 ? Math.max(45, Math.min(98, Math.round(55 + hrvMs * 0.45))) : 0,
          strainScore: daySteps > 0 ? Number(Math.min(20, (daySteps / 10000) * 11).toFixed(1)) : 0,
          hrvMs,
          hrvBaselineMs,
          restingHr,
          spo2Pct,
          wristTempDeltaC: 0,
          vo2Max,
          respiratoryRate,
          stressEdaScore: 0,
          ecgStatus: sourcePlatformLabel,
          hrvTrend7d: hrvTrend7d.length >= 2 ? hrvTrend7d : hrvMs > 0 ? [hrvMs] : [],
        };

        const mergedVitals =
          existingCloudVitals && existingCloudVitals.recordedDate === dateKey
            ? mergeHealthVitalsSnapshots(existingCloudVitals, vitalsSnapshot) ?? vitalsSnapshot
            : vitalsSnapshot;

        await syncHealthVitalsToSupabase(mergedVitals, options.wearableProvider);
        latestVitals = mergedVitals;
      }

      if (daySteps > 0 || dayHr.length > 0) {
        const existingRemote = await fetchDailyWellnessFromSupabase(dateKey);
        const existingLocal = getLocalDailyWellness(dateKey);
        const base = mergeDailyWellnessSnapshots(existingLocal, existingRemote);

        const mergedSteps = Math.max(daySteps, base?.steps ?? 0);
        const computedDistanceKm = Number((mergedSteps * 0.00076).toFixed(2));
        const wellnessSnapshot: DailyWellnessSnapshot = {
          wellnessDate: dateKey,
          steps: mergedSteps,
          stepGoal: base?.stepGoal ?? 10000,
          distanceKm: Math.max(base?.distanceKm ?? 0, computedDistanceKm),
          activeCalories: base?.activeCalories ?? 0,
          hydrationMl: base?.hydrationMl ?? 0,
          hydrationGoalMl: base?.hydrationGoalMl ?? 2500,
          mindfulMinutes: base?.mindfulMinutes ?? 0,
          mindfulGoalMin: base?.mindfulGoalMin ?? 15,
          weightKg: base?.weightKg ?? null,
          hrAlerts: base?.hrAlerts ?? [],
        };

        // Avoid pushing a zero-step local snapshot over an already-populated cloud row
        if (daySteps > 0 || !existingRemote) {
          await syncDailyWellnessToSupabase(wellnessSnapshot);
        }
        wellnessDays += 1;
        if (dateKey === todayKey) {
          saveLocalDailyWellness(wellnessSnapshot);
          todayWellness = wellnessSnapshot;
        }
      }
    }

    // 3. Workouts → deduplicated upsert into `fitness_workout_logs` (never double-awards XP)
    const sinceForDedupIso = new Date(startDate.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const { markers: existingMarkers, signatures: existingSignatures } =
      await fetchExistingHealthConnectWorkoutMarkers(sinceForDedupIso);

    const newWorkouts: WorkoutLogEntry[] = [];
    let skippedWorkouts = 0;

    for (const workout of workoutsRes.workouts ?? []) {
      const durationSec = Math.max(60, Math.round(workout.duration || 0));
      const startMs = Date.parse(workout.startDate);
      const endMs = Date.parse(workout.endDate || workout.startDate);
      if (Number.isNaN(startMs)) continue;

      const dedupKey = buildWorkoutDedupKey(workout);
      const duplicateByMarker = existingMarkers.has(dedupKey);
      const duplicateBySignature = existingSignatures.some(
        (sig) =>
          Math.abs(sig.completedMs - endMs) < 60_000 &&
          Math.abs(sig.durationSec - durationSec) < 30
      );

      if (duplicateByMarker || duplicateBySignature) {
        skippedWorkouts += 1;
        continue;
      }

      const workoutHr = hrSamples
        .filter((h) => {
          const t = Date.parse(h.startDate);
          return t >= startMs && t <= endMs && h.value > 35 && h.value < 230;
        })
        .map((h) => h.value);

      const avgHr = workoutHr.length > 0 ? Math.round(averageOf(workoutHr)) : null;
      const maxHr = workoutHr.length > 0 ? Math.round(Math.max(...workoutHr)) : null;
      const caloriesBurned =
        typeof workout.totalEnergyBurned === 'number' && workout.totalEnergyBurned > 0
          ? Math.round(workout.totalEnergyBurned)
          : null;

      const entry: WorkoutLogEntry = {
        id: `hc-${dedupKey}`,
        workoutTitle: formatWorkoutTitle(workout.workoutType, workout.sourceName),
        category: mapWorkoutTypeToCategory(workout.workoutType),
        source: 'wearable',
        sourceType: 'freestyle',
        activityType: workout.workoutType,
        startedAt: workout.startDate,
        endedAt: workout.endDate || workout.startDate,
        durationSec,
        caloriesBurned,
        avgHr,
        maxHr,
        hrZones: null,
        rpe: 6,
        wearableProvider: options.wearableProvider,
        notes: `Synced via ${sourcePlatformLabel}${workout.sourceName ? ` (${workout.sourceName})` : ''} [${dedupKey}]`,
        completedAt: workout.endDate || workout.startDate,
      };

      const insertedId = await syncWorkoutLogToSupabase(entry);
      if (insertedId) {
        entry.id = insertedId;
      }
      existingMarkers.add(dedupKey);
      newWorkouts.push(entry);
    }

    saveSyncedWorkoutKeys(existingMarkers);

    const syncedAt = new Date().toISOString();
    saveLastHealthConnectSyncIso(syncedAt);

    return {
      available: true,
      synced: true,
      syncedAt,
      sleepSessions,
      latestSleep,
      latestVitals,
      todayWellness,
      newWorkouts,
      hrSamples,
      activeCalorieSamples,
      counts: {
        sleepNights: sortedSleepDates.length,
        wellnessDays,
        newWorkouts: newWorkouts.length,
        skippedWorkouts,
      },
    };
  } catch (err) {
    return emptyResult(
      err instanceof Error
        ? err.message
        : availability.platform === 'ios'
          ? 'Apple Health sync failed.'
          : 'Health Connect sync failed.',
      true
    );
  }
}
