import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMetricPeriodSummary,
  getMonthDateRange,
  getPreviousPeriodDateRange,
  getWeekDateRange,
  METRIC_HISTORY_CONFIGS,
  type MetricHistoryId,
} from './metricHistoryUtils';

test('getWeekDateRange computes Sunday-start 7-day windows across month and year rollovers', () => {
  // Mid-week Wednesday Dec 23, 2026 -> Sun Dec 20 .. Sat Dec 26
  const midWeek = getWeekDateRange(new Date(2026, 11, 23));
  assert.equal(midWeek.startDateKey, '2026-12-20');
  assert.equal(midWeek.endDateKey, '2026-12-26');
  assert.equal(midWeek.dateKeys.length, 7);
  assert.equal(midWeek.startDate.getDay(), 0); // Sunday
  assert.equal(midWeek.endDate.getDay(), 6); // Saturday

  // Month rollover: Tue Dec 1, 2026 -> Sun Nov 29 .. Sat Dec 5, 2026
  const monthRoll = getWeekDateRange(new Date(2026, 11, 1));
  assert.equal(monthRoll.startDateKey, '2026-11-29');
  assert.equal(monthRoll.endDateKey, '2026-12-05');
  assert.equal(monthRoll.dateKeys.length, 7);

  // Year rollover: Wed Dec 30, 2026 -> Sun Dec 27, 2026 .. Sat Jan 2, 2027
  const yearRoll = getWeekDateRange(new Date(2026, 11, 30));
  assert.equal(yearRoll.startDateKey, '2026-12-27');
  assert.equal(yearRoll.endDateKey, '2027-01-02');
  assert.equal(yearRoll.dateKeys.length, 7);

  // Previous week from year rollover lands on Sun Dec 20 .. Sat Dec 26, 2026
  const prevWeek = getPreviousPeriodDateRange('week', new Date(2026, 11, 30));
  assert.equal(prevWeek.startDateKey, '2026-12-20');
  assert.equal(prevWeek.endDateKey, '2026-12-26');
});

test('getMonthDateRange handles 31-day months, leap-year February, and year rollover', () => {
  const dec2026 = getMonthDateRange(new Date(2026, 11, 15));
  assert.equal(dec2026.startDateKey, '2026-12-01');
  assert.equal(dec2026.endDateKey, '2026-12-31');
  assert.equal(dec2026.dateKeys.length, 31);

  const febLeap = getMonthDateRange(new Date(2024, 1, 10));
  assert.equal(febLeap.startDateKey, '2024-02-01');
  assert.equal(febLeap.endDateKey, '2024-02-29');
  assert.equal(febLeap.dateKeys.length, 29);

  const febNonLeap = getMonthDateRange(new Date(2026, 1, 10));
  assert.equal(febNonLeap.endDateKey, '2026-02-28');
  assert.equal(febNonLeap.dateKeys.length, 28);

  const prevMonthFromJan = getPreviousPeriodDateRange('month', new Date(2026, 0, 12));
  assert.equal(prevMonthFromJan.startDateKey, '2025-12-01');
  assert.equal(prevMonthFromJan.endDateKey, '2025-12-31');
});

test('computeMetricPeriodSummary computes average, high/low, total, and prior-period delta accurately', () => {
  // Physiological average metric (HRV)
  const hrvCurrent = [
    { dateKey: '2026-12-20', value: 60 },
    { dateKey: '2026-12-21', value: null },
    { dateKey: '2026-12-22', value: 72 },
    { dateKey: '2026-12-23', value: 66 },
  ];
  const hrvPrior = [
    { dateKey: '2026-12-13', value: 58 },
    { dateKey: '2026-12-14', value: 62 },
  ];

  const hrvSummary = computeMetricPeriodSummary(hrvCurrent, hrvPrior, METRIC_HISTORY_CONFIGS.hrv);
  assert.equal(hrvSummary.validCount, 3);
  assert.equal(hrvSummary.average, 66);
  assert.deepEqual(hrvSummary.high, { value: 72, dateKey: '2026-12-22' });
  assert.deepEqual(hrvSummary.low, { value: 60, dateKey: '2026-12-20' });
  assert.equal(hrvSummary.priorPrimary, 60);
  assert.equal(hrvSummary.delta, 6);
  assert.equal(hrvSummary.deltaPct, 10);

  // Cumulative metric (Steps)
  const stepsCurrent = [
    { dateKey: '2026-12-20', value: 8000 },
    { dateKey: '2026-12-21', value: 12000 },
    { dateKey: '2026-12-22', value: null },
  ];
  const stepsPrior = [
    { dateKey: '2026-12-13', value: 7000 },
    { dateKey: '2026-12-14', value: 8000 },
  ];

  const stepsSummary = computeMetricPeriodSummary(
    stepsCurrent,
    stepsPrior,
    METRIC_HISTORY_CONFIGS.steps
  );
  assert.equal(stepsSummary.validCount, 2);
  assert.equal(stepsSummary.total, 20000);
  assert.equal(stepsSummary.average, 10000);
  assert.equal(stepsSummary.priorPrimary, 15000);
  assert.equal(stepsSummary.delta, 5000);

  // Empty period returns clean nulls
  const emptySummary = computeMetricPeriodSummary(
    [
      { dateKey: '2026-11-01', value: null },
      { dateKey: '2026-11-02', value: null },
    ],
    null,
    METRIC_HISTORY_CONFIGS.sleepScore
  );
  assert.equal(emptySummary.validCount, 0);
  assert.equal(emptySummary.average, null);
  assert.equal(emptySummary.total, null);
  assert.equal(emptySummary.high, null);
  assert.equal(emptySummary.low, null);
  assert.equal(emptySummary.delta, null);
});

test('METRIC_HISTORY_CONFIGS registers all 13 physiological and cumulative metrics with proper chart types', () => {
  const lineMetrics: MetricHistoryId[] = [
    'hrv',
    'restingHr',
    'spo2',
    'respiratoryRate',
    'vo2Max',
    'wristTemp',
    'sleepScore',
  ];
  const barMetrics: MetricHistoryId[] = [
    'sleepDuration',
    'steps',
    'hydration',
    'mindfulMinutes',
    'activeCalories',
    'workoutMinutes',
  ];

  for (const id of lineMetrics) {
    assert.equal(METRIC_HISTORY_CONFIGS[id].chartType, 'line', `${id} should use line chart`);
  }
  for (const id of barMetrics) {
    assert.equal(METRIC_HISTORY_CONFIGS[id].chartType, 'bar', `${id} should use bar chart`);
  }
});
