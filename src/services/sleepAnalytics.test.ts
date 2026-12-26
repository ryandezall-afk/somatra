import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeEstimatedSleepScore,
  DEFAULT_SLEEP_GOAL_MIN,
  deriveOvernightDiagnostics,
  formatSleepQualityLabel,
  resolveNightSleep,
  type CircadianSummary,
  type ResolvedNightSleep,
  type SleepDebtSummary,
} from './sleepAnalytics';
import {
  DEFAULT_HOME_METRICS,
  HOME_METRICS_MAX,
  sanitizeHomeMetricsList,
} from './fitnessSync';
import type { ManualSleepLog, SleepSessionTelemetry } from '../types/somatra';

function makeManualNight(overrides: Partial<ResolvedNightSleep> = {}): ResolvedNightSleep {
  return {
    dateKey: '2026-12-25',
    source: 'manual',
    score: 82,
    isEstimated: true,
    totalDurationMin: 480,
    bedtimeLabel: '10:30 PM',
    wakeTimeLabel: '6:30 AM',
    efficiencyPct: null,
    subjectiveRating: 4,
    tags: [],
    wearable: null,
    manual: {
      sessionDate: '2026-12-25',
      bedtime: '22:30',
      wakeTime: '06:30',
      totalDurationMin: 480,
      subjectiveRating: 4,
      tags: [],
      updatedAt: '2026-12-25T07:00:00Z',
    },
    ...overrides,
  };
}

function makeWearableSession(
  overrides: Partial<SleepSessionTelemetry> = {}
): SleepSessionTelemetry {
  return {
    sessionDate: '2026-12-25',
    bedtimeLabel: '10:30 PM',
    wakeTimeLabel: '6:30 AM',
    sleepScore: 86,
    totalDurationMin: 480,
    efficiencyPct: 92,
    avgHr: 54,
    lowestHr: 48,
    hrDipMinuteOffset: 110,
    avgSpo2: 97.5,
    avgHrvMs: 65,
    respiratoryRate: 14.2,
    breathingDisturbancesPerHr: 0,
    stageTotalsMin: { Awake: 18, REM: 110, Core: 242, Deep: 110 },
    hypnogram: [
      { startHourOffset: 0, durationMin: 110, stage: 'Deep' },
      { startHourOffset: 2, durationMin: 242, stage: 'Core' },
      { startHourOffset: 6, durationMin: 110, stage: 'REM' },
      { startHourOffset: 7.5, durationMin: 18, stage: 'Awake' },
    ],
    overnightHrCurve: [58, 54, 48, 52, 56],
    overnightSpo2Curve: [98, 97, 98, 97],
    flags: [],
    ...overrides,
  };
}

function makeWearableNight(
  sessionOverrides: Partial<SleepSessionTelemetry> = {},
  resolvedOverrides: Partial<ResolvedNightSleep> = {}
): ResolvedNightSleep {
  const wearable = makeWearableSession(sessionOverrides);
  return {
    dateKey: wearable.sessionDate,
    source: 'wearable',
    score: wearable.sleepScore,
    isEstimated: false,
    totalDurationMin: wearable.totalDurationMin,
    bedtimeLabel: wearable.bedtimeLabel,
    wakeTimeLabel: wearable.wakeTimeLabel,
    efficiencyPct: wearable.efficiencyPct,
    subjectiveRating: null,
    tags: [],
    wearable,
    manual: null,
    ...resolvedOverrides,
  };
}

test('Manual sleep logs generate target, sleep debt, circadian drift, and tag insights with zero biometric cards', () => {
  const night = makeManualNight({
    totalDurationMin: 360, // 6h (-2h vs 8h goal)
    bedtimeLabel: '12:00 AM', // 90m later than 10:30 PM avg
    subjectiveRating: 2,
    tags: ['Alcohol', 'High Stress'],
  });

  const sleepDebt: SleepDebtSummary = {
    trackedDays: 5,
    totalLoggedMin: 2160,
    totalGoalMin: 2400,
    balanceMin: -240,
    avgDurationMin: 432,
    goalMin: DEFAULT_SLEEP_GOAL_MIN,
  };

  const circadian: CircadianSummary = {
    ready: true,
    trackedNights: 5,
    requiredNights: 3,
    consistencyPct: 78,
    avgBedtimeLabel: '10:30 PM',
    windDownStartLabel: '9:45 PM',
    windDownEndLabel: '10:30 PM',
    stdDevMin: 28,
    meanBedtimeFromNoon: 630, // 10:30 PM
  };

  const items = deriveOvernightDiagnostics(night, {
    goalMin: DEFAULT_SLEEP_GOAL_MIN,
    sleepDebt,
    circadian,
  });

  const ids = items.map((i) => i.id);
  assert.ok(ids.includes('sleep-target-shortfall'));
  assert.ok(ids.includes('sleep-debt-building'));
  assert.ok(ids.includes('circadian-bedtime-drift'));
  assert.ok(ids.includes('low-subjective-quality'));
  assert.ok(ids.includes('tag-alcohol'));
  assert.ok(ids.includes('tag-high-stress'));

  // Alcohol card gives alcohol-specific advice (not caffeine cutoff)
  const alcoholCard = items.find((i) => i.id === 'tag-alcohol');
  assert.ok(alcoholCard?.tonightAction.toLowerCase().includes('drink'));
  assert.equal(alcoholCard?.tonightAction.toLowerCase().includes('caffeine'), false);

  // Low morning freshness diagnostic uses 0-100 score scale (never X/5)
  const freshnessCard = items.find((i) => i.id === 'low-subjective-quality');
  assert.ok(freshnessCard);
  assert.equal(freshnessCard.metricValue.includes('/5'), false);
  assert.ok(freshnessCard.metricValue.includes('/100'));

  // No wearable biometric cards for manual logs
  assert.equal(
    items.some((i) => i.source === 'wearable'),
    false
  );

  // Elevated cards sort before watch cards
  assert.equal(items[0].severity, 'elevated');
});

test('Wearable diagnostics ignore hardcoded session.flags and derive real biometric insights only when metrics & sensors exist', () => {
  const priorHistory: SleepSessionTelemetry[] = [
    makeWearableSession({
      sessionDate: '2026-12-23',
      lowestHr: 46,
      avgHrvMs: 70,
      respiratoryRate: 14.0,
    }),
    makeWearableSession({
      sessionDate: '2026-12-24',
      lowestHr: 48,
      avgHrvMs: 68,
      respiratoryRate: 14.2,
    }),
  ];

  const night = makeWearableNight({
    sessionDate: '2026-12-25',
    lowestHr: 54, // +7 bpm vs 47 bpm baseline -> elevated
    hrDipMinuteOffset: 175, // > 150m -> watch
    avgHrvMs: 52, // -25% vs 69ms baseline -> watch
    avgSpo2: 94.2, // < 95% -> watch
    overnightSpo2Curve: [96, 95, 93.0, 95],
    respiratoryRate: 16.4, // +2.3 vs 14.1 baseline -> watch
    stageTotalsMin: { Awake: 50, REM: 55, Core: 325, Deep: 50 }, // 22% restorative + 50m awake
    efficiencyPct: 80,
    flags: [
      {
        id: 'fake-hardcoded-flag',
        title: 'Fake Apnea Flag',
        severity: 'elevated',
        metricValue: '999',
        requiredCapability: 'spo2',
        explanation: 'Should never appear',
        tonightAction: 'Should never appear',
      },
    ],
  });

  const allSensorsItems = deriveOvernightDiagnostics(night, {
    wearableHistory: priorHistory,
    hasSensor: () => true,
  });

  const ids = allSensorsItems.map((i) => i.id);
  assert.equal(ids.includes('fake-hardcoded-flag'), false);
  assert.ok(ids.includes('delayed-hr-dip'));
  assert.ok(ids.includes('elevated-rhr-baseline'));
  assert.ok(ids.includes('hrv-below-baseline'));
  assert.ok(ids.includes('spo2-dip-flag'));
  assert.ok(ids.includes('resp-rate-shift'));
  assert.ok(ids.includes('low-restorative-stages'));
  assert.ok(ids.includes('fragmented-sleep'));
  assert.ok(ids.includes('sleep-target-met'));

  // Restrict to basic_band (only continuousHr): SpO2, HRV, Resp, and Sleep Stages must NOT fire
  const basicBandItems = deriveOvernightDiagnostics(night, {
    wearableHistory: priorHistory,
    hasSensor: (cap) => cap === 'continuousHr',
  });
  const basicIds = basicBandItems.map((i) => i.id);
  assert.ok(basicIds.includes('delayed-hr-dip'));
  assert.ok(basicIds.includes('elevated-rhr-baseline'));
  assert.equal(basicIds.includes('hrv-below-baseline'), false);
  assert.equal(basicIds.includes('spo2-dip-flag'), false);
  assert.equal(basicIds.includes('resp-rate-shift'), false);
  assert.equal(basicIds.includes('low-restorative-stages'), false);

  // Verify strict general wellness wording (no medical diagnosis terminology)
  for (const item of allSensorsItems) {
    const combined = `${item.title} ${item.explanation} ${item.tonightAction}`.toLowerCase();
    assert.equal(/apnea|diagnos|arrhythmia|hypoxemia|clinical/.test(combined), false);
  }
});

test('Missing optional wearable metrics (zeros/undefined) never trigger false biometric warnings', () => {
  const sparseNight = makeWearableNight({
    avgHr: 0,
    lowestHr: 0,
    hrDipMinuteOffset: 0,
    avgSpo2: 0,
    avgHrvMs: undefined,
    respiratoryRate: undefined,
    efficiencyPct: 0,
    stageTotalsMin: { Awake: 0, REM: 0, Core: 0, Deep: 0 },
    hypnogram: [],
    overnightHrCurve: [],
    overnightSpo2Curve: [],
  });

  const items = deriveOvernightDiagnostics(sparseNight, { hasSensor: () => true });
  assert.equal(
    items.some((i) => i.source === 'wearable'),
    false
  );
  assert.ok(items.some((i) => i.id === 'sleep-target-met'));
});

test('computeEstimatedSleepScore computes unified 0-100 score from duration (up to 70 pts) + subjective quality (up to 30 pts)', () => {
  // 8h (480 min) + 5 rating => 70 + 30 = 100
  assert.equal(computeEstimatedSleepScore(480, 5), 100);
  // 8h (480 min) + 4 rating => 70 + 24 = 94
  assert.equal(computeEstimatedSleepScore(480, 4), 94);
  // 8h (480 min) + 3 rating => 70 + 18 = 88
  assert.equal(computeEstimatedSleepScore(480, 3), 88);
  // 6h 30m (390 min) + 3 rating => 56.875 + 18 = 75
  assert.equal(computeEstimatedSleepScore(390, 3), 75);
  // 6h (360 min) + 2 rating => 52.5 + 12 = 65
  assert.equal(computeEstimatedSleepScore(360, 2), 65);
  // 4h (240 min) + 1 rating => 35 + 6 = 41
  assert.equal(computeEstimatedSleepScore(240, 1), 41);
  // Zero duration returns 0 (clamped 0-100)
  assert.equal(computeEstimatedSleepScore(0, 5), 0);
  // Oversleep > 10h gently tapers duration component while staying within 0-100
  const oversleepScore = computeEstimatedSleepScore(720, 4);
  assert.ok(oversleepScore >= 70 && oversleepScore < 94);

  // Monotonicity: higher rating or closer-to-target duration raises score
  assert.ok(computeEstimatedSleepScore(420, 4) > computeEstimatedSleepScore(420, 2));
  assert.ok(computeEstimatedSleepScore(480, 3) > computeEstimatedSleepScore(360, 3));

  // Quality label helper never produces /5 strings
  for (const r of [1, 2, 3, 4, 5] as const) {
    assert.equal(formatSleepQualityLabel(r).includes('/5'), false);
  }
});

test('resolveNightSleep uses wearable 0-100 sleepScore when available and unified 0-100 score for manual logs', () => {
  const manualLogs: Record<string, ManualSleepLog> = {
    '2026-12-25': {
      sessionDate: '2026-12-25',
      bedtime: '23:00',
      wakeTime: '05:30',
      totalDurationMin: 390,
      subjectiveRating: 3,
      tags: [],
      updatedAt: '2026-12-25T06:00:00Z',
    },
  };

  // Manual-only night uses unified 0-100 computed score
  const manualResolved = resolveNightSleep('2026-12-25', {}, manualLogs, false);
  assert.ok(manualResolved);
  assert.equal(manualResolved.source, 'manual');
  assert.equal(manualResolved.score, computeEstimatedSleepScore(390, 3));
  assert.ok(manualResolved.score >= 0 && manualResolved.score <= 100);

  // Wearable night uses wearable's 0-100 sleepScore
  const wearableSessions: Record<string, SleepSessionTelemetry> = {
    '2026-12-25': makeWearableSession({ sessionDate: '2026-12-25', sleepScore: 91 }),
  };
  const wearableResolved = resolveNightSleep('2026-12-25', wearableSessions, manualLogs, true);
  assert.ok(wearableResolved);
  assert.equal(wearableResolved.source, 'wearable');
  assert.equal(wearableResolved.score, 91);
});

test('sanitizeHomeMetricsList enforces defaults, deduplication, valid IDs, and 1-6 bounds', () => {
  assert.deepEqual(sanitizeHomeMetricsList(null), DEFAULT_HOME_METRICS);
  assert.deepEqual(sanitizeHomeMetricsList([]), DEFAULT_HOME_METRICS);
  assert.deepEqual(sanitizeHomeMetricsList(['invalid_metric']), DEFAULT_HOME_METRICS);
  assert.deepEqual(
    sanitizeHomeMetricsList(['sleep', 'sleep', 'hydration', 'bogus']),
    ['sleep', 'hydration']
  );

  // Enforces max 6 cap
  const capped = sanitizeHomeMetricsList([
    'move',
    'sleep',
    'hrv',
    'active_minutes',
    'resting_hr',
    'hydration',
    'steps',
    'spo2',
  ]);
  assert.equal(capped.length, HOME_METRICS_MAX);
  assert.deepEqual(capped, [
    'move',
    'sleep',
    'hrv',
    'active_minutes',
    'resting_hr',
    'hydration',
  ]);
});
