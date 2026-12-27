import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { HealthPlugin, HealthSample } from '@capgo/capacitor-health';
import type {
  DailyWellnessSnapshot,
  HealthVitalsSnapshot,
  SleepSessionTelemetry,
} from '../types/somatra';
import {
  mapWearableSleepRow,
  mergeDailyWellnessSnapshots,
  mergeHealthVitalsSnapshots,
  mergeSleepSessionTelemetry,
  mergeWearableSleepSessionMaps,
  pickLatestWearableSleep,
  serializeWearableSleepForSupabase,
} from './fitnessSync';
import {
  _setHealthPluginLoaderForTests,
  buildSleepSessionsFromSamples,
  buildWorkoutHealthConnectWindow,
  computeWorkoutWindowTelemetry,
  getHealthPlugin,
  HEALTH_CONNECT_READ_TYPES,
  HEALTH_HR_SAMPLE_LIMIT,
  HEALTH_SLEEP_SAMPLE_LIMIT,
  WORKOUT_HR_WINDOW_SAMPLE_LIMIT,
  WORKOUT_SYNC_BUFFER_MS,
} from './healthConnectService';

test('getHealthPlugin wraps Capacitor Proxy so Promise resolution never accesses .then', async () => {
  let thenAccessed = false;
  let loaderCalls = 0;

  // Mimics Capacitor Android native plugin Proxy behavior where accessing `.then`
  // throws `"Health.then()" is not implemented on android`.
  const androidHealthProxy = new Proxy({} as HealthPlugin, {
    get(_target, prop) {
      if (prop === 'then') {
        thenAccessed = true;
        return () => Promise.reject(new Error('"Health.then()" is not implemented on android'));
      }
      if (prop === 'isAvailable') {
        return async () => ({ available: true, platform: 'android' as const });
      }
      return undefined;
    },
  });

  _setHealthPluginLoaderForTests(async () => {
    loaderCalls += 1;
    return { Health: androidHealthProxy };
  });

  try {
    const first = await getHealthPlugin();
    assert.equal(thenAccessed, false);
    assert.equal(first.plugin, androidHealthProxy);
    assert.equal(loaderCalls, 1);

    const availability = await first.plugin.isAvailable();
    assert.equal(availability.available, true);

    // Cached retrieval must also wrap the proxy and never trigger `.then`
    const second = await getHealthPlugin();
    assert.equal(thenAccessed, false);
    assert.equal(second.plugin, androidHealthProxy);
    assert.equal(loaderCalls, 1);
  } finally {
    _setHealthPluginLoaderForTests(null);
  }
});

test('buildWorkoutHealthConnectWindow applies +/- 2 minute buffer and computeWorkoutWindowTelemetry computes real HR & ActiveCalories', () => {
  const startedAt = '2026-12-26T10:00:00.000Z';
  const endedAt = '2026-12-26T10:30:00.000Z';
  const win = buildWorkoutHealthConnectWindow(startedAt, endedAt);
  assert.ok(win);
  assert.equal(WORKOUT_SYNC_BUFFER_MS, 2 * 60 * 1000);
  assert.equal(win.startDate, '2026-12-26T09:58:00.000Z');
  assert.equal(win.endDate, '2026-12-26T10:32:00.000Z');

  const hrSamples: HealthSample[] = [
    // Outside window (too early)
    {
      dataType: 'heartRate',
      value: 62,
      unit: 'bpm',
      startDate: '2026-12-26T09:40:00.000Z',
      endDate: '2026-12-26T09:40:00.000Z',
    },
    // Inside buffered window
    {
      dataType: 'heartRate',
      value: 132,
      unit: 'bpm',
      startDate: '2026-12-26T10:05:00.000Z',
      endDate: '2026-12-26T10:05:00.000Z',
    },
    {
      dataType: 'heartRate',
      value: 158,
      unit: 'bpm',
      startDate: '2026-12-26T10:18:00.000Z',
      endDate: '2026-12-26T10:18:00.000Z',
    },
    {
      dataType: 'heartRate',
      value: 145,
      unit: 'bpm',
      startDate: '2026-12-26T10:31:00.000Z',
      endDate: '2026-12-26T10:31:00.000Z',
    },
  ];

  const calorieSamples: HealthSample[] = [
    {
      dataType: 'calories',
      value: 142.4,
      unit: 'kilocalorie',
      startDate: '2026-12-26T10:00:00.000Z',
      endDate: '2026-12-26T10:15:00.000Z',
    },
    {
      dataType: 'calories',
      value: 168.2,
      unit: 'kilocalorie',
      startDate: '2026-12-26T10:15:00.000Z',
      endDate: '2026-12-26T10:30:00.000Z',
    },
  ];

  const synced = computeWorkoutWindowTelemetry(hrSamples, calorieSamples, win);
  assert.equal(synced.foundData, true);
  assert.equal(synced.avgHr, 145);
  assert.equal(synced.maxHr, 158);
  assert.equal(synced.caloriesBurned, 311);
  assert.ok(synced.hrZones);

  // When watch hasn't synced yet, return null metrics (never guess)
  const pending = computeWorkoutWindowTelemetry([], [], win);
  assert.equal(pending.foundData, false);
  assert.equal(pending.avgHr, null);
  assert.equal(pending.maxHr, null);
  assert.equal(pending.caloriesBurned, null);
  assert.equal(pending.hrZones, null);
});

test('Live workout screens and SomatraContext never call simulateLiveWorkoutBpm', () => {
  const files = [
    new URL('../state/SomatraContext.tsx', import.meta.url),
    new URL('../screens/Flow3ActiveWorkout.tsx', import.meta.url),
    new URL('../screens/TrackScreen.tsx', import.meta.url),
  ];
  for (const fileUrl of files) {
    const src = readFileSync(fileUrl, 'utf8');
    assert.equal(
      /\bsimulateLiveWorkoutBpm\b/.test(src),
      false,
      `Live workout code must never simulate fake HR in ${fileUrl.pathname}`
    );
  }
});

test('buildSleepSessionsFromSamples excludes overlapping Apple Watch inBed samples when stage samples exist', () => {
  const sleepSamples: HealthSample[] = [
    // Overlapping Apple Health inBed sample spanning the full 8h night
    {
      dataType: 'sleep',
      value: 480,
      unit: 'minute',
      startDate: '2026-12-26T05:00:00.000Z',
      endDate: '2026-12-26T13:00:00.000Z',
      sleepState: 'inBed',
      stages: [
        {
          startDate: '2026-12-26T05:00:00.000Z',
          endDate: '2026-12-26T13:00:00.000Z',
          stage: 'inBed',
          durationMinutes: 480,
        },
      ],
    },
    // Individual Apple Watch sleep stage samples (total asleep = 440 min, awake = 20 min)
    {
      dataType: 'sleep',
      value: 240,
      unit: 'minute',
      startDate: '2026-12-26T05:10:00.000Z',
      endDate: '2026-12-26T09:10:00.000Z',
      sleepState: 'light',
      stages: [
        {
          startDate: '2026-12-26T05:10:00.000Z',
          endDate: '2026-12-26T09:10:00.000Z',
          stage: 'light',
          durationMinutes: 240,
        },
      ],
    },
    {
      dataType: 'sleep',
      value: 90,
      unit: 'minute',
      startDate: '2026-12-26T09:10:00.000Z',
      endDate: '2026-12-26T10:40:00.000Z',
      sleepState: 'deep',
      stages: [
        {
          startDate: '2026-12-26T09:10:00.000Z',
          endDate: '2026-12-26T10:40:00.000Z',
          stage: 'deep',
          durationMinutes: 90,
        },
      ],
    },
    {
      dataType: 'sleep',
      value: 110,
      unit: 'minute',
      startDate: '2026-12-26T10:40:00.000Z',
      endDate: '2026-12-26T12:30:00.000Z',
      sleepState: 'rem',
      stages: [
        {
          startDate: '2026-12-26T10:40:00.000Z',
          endDate: '2026-12-26T12:30:00.000Z',
          stage: 'rem',
          durationMinutes: 110,
        },
      ],
    },
    {
      dataType: 'sleep',
      value: 20,
      unit: 'minute',
      startDate: '2026-12-26T12:30:00.000Z',
      endDate: '2026-12-26T12:50:00.000Z',
      sleepState: 'awake',
      stages: [
        {
          startDate: '2026-12-26T12:30:00.000Z',
          endDate: '2026-12-26T12:50:00.000Z',
          stage: 'awake',
          durationMinutes: 20,
        },
      ],
    },
  ];

  const sessions = buildSleepSessionsFromSamples(sleepSamples, [], [], [], []);
  const keys = Object.keys(sessions);
  assert.equal(keys.length, 1);
  const night = sessions[keys[0]];
  assert.equal(night.totalDurationMin, 440);
  assert.deepEqual(night.stageTotalsMin, { Awake: 20, Core: 240, Deep: 90, REM: 110 });
  assert.equal(night.efficiencyPct, Math.round((440 / 480) * 100));

  // Fallback: iPhone-only inBed night with no granular stage samples still yields duration
  const inBedOnly = buildSleepSessionsFromSamples([sleepSamples[0]], [], [], [], []);
  const fallbackNight = inBedOnly[Object.keys(inBedOnly)[0]];
  assert.equal(fallbackNight.totalDurationMin, 480);
  assert.equal(fallbackNight.stageTotalsMin.Core, 480);
});

test('HealthKit/Health Connect read types and sample limits cover Apple Watch 7-day cadence', () => {
  assert.ok(HEALTH_CONNECT_READ_TYPES.includes('restingHeartRate'));
  assert.ok(HEALTH_CONNECT_READ_TYPES.includes('vo2Max'));
  assert.ok(HEALTH_SLEEP_SAMPLE_LIMIT >= 2000);
  assert.ok(HEALTH_HR_SAMPLE_LIMIT >= 10000);
  assert.ok(WORKOUT_HR_WINDOW_SAMPLE_LIMIT >= 3000);
});

test('Cross-device sleep stages serialize into fitness_sleep_sessions and hydrate back identically', () => {
  const androidNight: SleepSessionTelemetry = {
    sessionDate: '2026-12-26',
    bedtimeLabel: '10:45 PM',
    wakeTimeLabel: '6:35 AM',
    sleepScore: 89,
    totalDurationMin: 450,
    efficiencyPct: 94,
    avgHr: 54,
    lowestHr: 48,
    hrDipMinuteOffset: 135,
    avgSpo2: 97.6,
    avgHrvMs: 68,
    respiratoryRate: 14.3,
    breathingDisturbancesPerHr: 0,
    stageTotalsMin: { Awake: 20, REM: 110, Core: 230, Deep: 110 },
    hypnogram: [
      { startHourOffset: 0, durationMin: 110, stage: 'Deep' },
      { startHourOffset: 1.83, durationMin: 230, stage: 'Core' },
      { startHourOffset: 5.66, durationMin: 110, stage: 'REM' },
      { startHourOffset: 7.5, durationMin: 20, stage: 'Awake' },
    ],
    overnightHrCurve: [58, 54, 48, 51, 56],
    overnightSpo2Curve: [98, 97.5, 97.2, 98],
    flags: [],
  };

  const payload = serializeWearableSleepForSupabase(androidNight, 'user-123', 'health_connect');
  assert.equal(payload.user_id, 'user-123');
  assert.equal(payload.session_date, '2026-12-26');
  assert.equal(payload.sleep_score, 89);
  assert.equal(payload.efficiency_pct, 94);
  assert.equal(payload.avg_hr, 54);
  assert.equal(payload.lowest_hr, 48);
  assert.equal(payload.avg_spo2, 97.6);
  assert.equal(payload.is_manual, false);
  assert.ok(Array.isArray(payload.stages));
  assert.equal((payload.stages as unknown[]).length, 4);

  const hydrated = mapWearableSleepRow(payload);
  assert.equal(hydrated.sessionDate, '2026-12-26');
  assert.equal(hydrated.sleepScore, 89);
  assert.equal(hydrated.efficiencyPct, 94);
  assert.equal(hydrated.avgHr, 54);
  assert.equal(hydrated.lowestHr, 48);
  assert.equal(hydrated.avgSpo2, 97.6);
  assert.equal(hydrated.avgHrvMs, 68);
  assert.equal(hydrated.respiratoryRate, 14.3);
  assert.equal(hydrated.hypnogram.length, 4);
  assert.deepEqual(hydrated.stageTotalsMin, { Awake: 20, REM: 110, Core: 230, Deep: 110 });
  assert.deepEqual(hydrated.overnightHrCurve, [58, 54, 48, 51, 56]);

  // Also handles JSON-stringified stages payloads defensively
  const hydratedFromString = mapWearableSleepRow({
    ...payload,
    stages: JSON.stringify(payload.stages),
  });
  assert.equal(hydratedFromString.hypnogram.length, 4);
  assert.deepEqual(hydratedFromString.stageTotalsMin, { Awake: 20, REM: 110, Core: 230, Deep: 110 });
});

test('Non-destructive cross-device merge prevents empty or stage-less local sync from wiping cloud sleep stages, vitals, and steps', () => {
  const cloudAndroidSleep: SleepSessionTelemetry = {
    sessionDate: '2026-12-26',
    bedtimeLabel: '10:40 PM',
    wakeTimeLabel: '6:30 AM',
    sleepScore: 88,
    totalDurationMin: 455,
    efficiencyPct: 93,
    avgHr: 55,
    lowestHr: 49,
    hrDipMinuteOffset: 120,
    avgSpo2: 97.4,
    avgHrvMs: 66,
    respiratoryRate: 14.1,
    breathingDisturbancesPerHr: 0,
    stageTotalsMin: { Awake: 15, REM: 105, Core: 245, Deep: 105 },
    hypnogram: [
      { startHourOffset: 0, durationMin: 105, stage: 'Deep' },
      { startHourOffset: 1.75, durationMin: 245, stage: 'Core' },
      { startHourOffset: 5.83, durationMin: 105, stage: 'REM' },
      { startHourOffset: 7.58, durationMin: 15, stage: 'Awake' },
    ],
    overnightHrCurve: [59, 53, 49, 54],
    overnightSpo2Curve: [98, 97, 97.5],
    flags: [],
  };

  // 1. Empty local sync on iPhone must keep cloud sleep map & latest sleep intact
  const cloudMap = { '2026-12-26': cloudAndroidSleep };
  const afterEmptySync = mergeWearableSleepSessionMaps(cloudMap, {});
  assert.equal(afterEmptySync['2026-12-26'].hypnogram.length, 4);
  const latestAfterEmpty = pickLatestWearableSleep(cloudAndroidSleep, null, {});
  assert.equal(latestAfterEmpty?.hypnogram.length, 4);

  // 2. Stage-less iPhone-only inBed sleep for the same night must NOT wipe Android's stages or HR/SpO2
  const stageLessLocalSleep: SleepSessionTelemetry = {
    sessionDate: '2026-12-26',
    bedtimeLabel: '10:45 PM',
    wakeTimeLabel: '6:30 AM',
    sleepScore: 72,
    totalDurationMin: 440,
    efficiencyPct: 88,
    avgHr: 0,
    lowestHr: 0,
    hrDipMinuteOffset: 0,
    avgSpo2: 0,
    breathingDisturbancesPerHr: 0,
    stageTotalsMin: { Awake: 0, REM: 0, Core: 440, Deep: 0 },
    hypnogram: [{ startHourOffset: 0, durationMin: 440, stage: 'Core' }],
    overnightHrCurve: [],
    overnightSpo2Curve: [],
    flags: [],
  };

  const mergedSameNight = mergeSleepSessionTelemetry(cloudAndroidSleep, stageLessLocalSleep);
  assert.ok(mergedSameNight);
  assert.equal(mergedSameNight.hypnogram.length, 4);
  assert.deepEqual(mergedSameNight.stageTotalsMin, { Awake: 15, REM: 105, Core: 245, Deep: 105 });
  assert.equal(mergedSameNight.avgHr, 55);
  assert.equal(mergedSameNight.avgSpo2, 97.4);
  assert.equal(mergedSameNight.sleepScore, 88);

  // 3. Older local sleep night must NOT overwrite newer cloud sleep night
  const olderLocalSleep: SleepSessionTelemetry = {
    ...stageLessLocalSleep,
    sessionDate: '2026-12-24',
  };
  const latestAfterOlder = pickLatestWearableSleep(cloudAndroidSleep, olderLocalSleep, {
    '2026-12-24': olderLocalSleep,
  });
  assert.equal(latestAfterOlder?.sessionDate, '2026-12-26');
  assert.equal(latestAfterOlder?.hypnogram.length, 4);

  // 4. Sparse local vitals must NOT zero out richer cloud vitals on the same date
  const cloudVitals: HealthVitalsSnapshot = {
    recordedDate: '2026-12-26',
    readinessScore: 86,
    strainScore: 10.4,
    hrvMs: 71,
    hrvBaselineMs: 65,
    restingHr: 52,
    spo2Pct: 97.8,
    wristTempDeltaC: -0.1,
    vo2Max: 49.5,
    respiratoryRate: 14.2,
    stressEdaScore: 78,
    ecgStatus: 'Health Connect',
    hrvTrend7d: [62, 64, 66, 68, 71],
  };
  const sparseLocalVitals: HealthVitalsSnapshot = {
    recordedDate: '2026-12-26',
    readinessScore: 0,
    strainScore: 0,
    hrvMs: 0,
    hrvBaselineMs: 0,
    restingHr: 53,
    spo2Pct: 0,
    wristTempDeltaC: 0,
    vo2Max: 0,
    respiratoryRate: 0,
    stressEdaScore: 0,
    ecgStatus: 'No ECG recorded',
    hrvTrend7d: [],
  };
  const mergedVitals = mergeHealthVitalsSnapshots(cloudVitals, sparseLocalVitals);
  assert.ok(mergedVitals);
  assert.equal(mergedVitals.hrvMs, 71);
  assert.equal(mergedVitals.spo2Pct, 97.8);
  assert.equal(mergedVitals.respiratoryRate, 14.2);
  assert.equal(mergedVitals.vo2Max, 49.5);
  assert.equal(mergedVitals.restingHr, 53);
  assert.deepEqual(mergedVitals.hrvTrend7d, [62, 64, 66, 68, 71]);

  // 5. Daily wellness keeps higher step count and preserves hydration/mindful minutes
  const cloudWellness: DailyWellnessSnapshot = {
    wellnessDate: '2026-12-26',
    steps: 8420,
    stepGoal: 10000,
    distanceKm: 6.4,
    activeCalories: 410,
    hydrationMl: 1750,
    hydrationGoalMl: 2500,
    mindfulMinutes: 10,
    mindfulGoalMin: 15,
    weightKg: 74.2,
    hrAlerts: [],
  };
  const lowLocalWellness: DailyWellnessSnapshot = {
    ...cloudWellness,
    steps: 1200,
    distanceKm: 0.91,
    activeCalories: 0,
    hydrationMl: 0,
    mindfulMinutes: 0,
    weightKg: null,
  };
  const mergedWellness = mergeDailyWellnessSnapshots(cloudWellness, lowLocalWellness);
  assert.ok(mergedWellness);
  assert.equal(mergedWellness.steps, 8420);
  assert.equal(mergedWellness.distanceKm, 6.4);
  assert.equal(mergedWellness.hydrationMl, 1750);
  assert.equal(mergedWellness.mindfulMinutes, 10);
  assert.equal(mergedWellness.weightKg, 74.2);
});
