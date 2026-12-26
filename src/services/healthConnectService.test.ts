import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { HealthPlugin, HealthSample } from '@capgo/capacitor-health';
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
