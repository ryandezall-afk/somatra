import {
  addLocalDays,
  addLocalMonths,
  formatLocalDateKey,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  type CalendarViewMode,
} from '../../utils/calendarDate';
import { formatMinutesToHm } from '../../services/sleepAnalytics';

export type MetricHistoryId =
  | 'hrv'
  | 'restingHr'
  | 'spo2'
  | 'respiratoryRate'
  | 'vo2Max'
  | 'wristTemp'
  | 'sleepScore'
  | 'sleepDuration'
  | 'steps'
  | 'hydration'
  | 'mindfulMinutes'
  | 'activeCalories'
  | 'workoutMinutes';

export type MetricChartType = 'line' | 'bar';
export type MetricSummaryMode = 'average' | 'cumulative';

export interface MetricHistoryPoint {
  dateKey: string; // Local YYYY-MM-DD
  value: number | null;
  secondaryLabel?: string;
}

export interface MetricHistoryConfig {
  id: MetricHistoryId;
  label: string;
  shortLabel: string;
  subtitle: string;
  chartType: MetricChartType;
  summaryMode: MetricSummaryMode;
  unit: string;
  accentColor: string;
  decimals: number;
  allowNegative?: boolean;
  /** true = higher delta is positive, false = lower delta is positive, null = neutral */
  higherIsBetter: boolean | null;
  formatValue: (value: number) => string;
  formatAxisValue: (value: number) => string;
  formatDelta: (delta: number) => string;
}

function formatSignedNumber(val: number, decimals: number, suffix: string): string {
  const sign = val > 0 ? '+' : '';
  const body = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString();
  return `${sign}${body}${suffix}`;
}

export const METRIC_HISTORY_CONFIGS: Record<MetricHistoryId, MetricHistoryConfig> = {
  hrv: {
    id: 'hrv',
    label: 'Heart Rate Variability',
    shortLabel: 'HRV',
    subtitle: 'Overnight autonomic recovery (ms)',
    chartType: 'line',
    summaryMode: 'average',
    unit: 'ms',
    accentColor: '#EF233C',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v)} ms`,
    formatAxisValue: (v) => `${Math.round(v)}`,
    formatDelta: (d) => formatSignedNumber(d, 0, ' ms'),
  },
  restingHr: {
    id: 'restingHr',
    label: 'Resting Heart Rate',
    shortLabel: 'Resting HR',
    subtitle: 'Daily baseline cardiovascular load',
    chartType: 'line',
    summaryMode: 'average',
    unit: 'bpm',
    accentColor: '#EF233C',
    decimals: 0,
    higherIsBetter: false,
    formatValue: (v) => `${Math.round(v)} bpm`,
    formatAxisValue: (v) => `${Math.round(v)}`,
    formatDelta: (d) => formatSignedNumber(d, 0, ' bpm'),
  },
  spo2: {
    id: 'spo2',
    label: 'Blood Oxygen (SpO2)',
    shortLabel: 'SpO2',
    subtitle: 'Overnight oxygen saturation',
    chartType: 'line',
    summaryMode: 'average',
    unit: '%',
    accentColor: '#38BDF8',
    decimals: 1,
    higherIsBetter: true,
    formatValue: (v) => `${v.toFixed(1)}%`,
    formatAxisValue: (v) => `${v.toFixed(0)}%`,
    formatDelta: (d) => formatSignedNumber(d, 1, '%'),
  },
  respiratoryRate: {
    id: 'respiratoryRate',
    label: 'Respiratory Rate',
    shortLabel: 'Resp Rate',
    subtitle: 'Overnight breathing cadence',
    chartType: 'line',
    summaryMode: 'average',
    unit: 'br/min',
    accentColor: '#E2E8F0',
    decimals: 1,
    higherIsBetter: null,
    formatValue: (v) => `${v.toFixed(1)} br/min`,
    formatAxisValue: (v) => `${v.toFixed(1)}`,
    formatDelta: (d) => formatSignedNumber(d, 1, ' br/m'),
  },
  vo2Max: {
    id: 'vo2Max',
    label: 'VO2 Max',
    shortLabel: 'VO2 Max',
    subtitle: 'Cardiorespiratory fitness estimate',
    chartType: 'line',
    summaryMode: 'average',
    unit: 'mL/kg/min',
    accentColor: '#EF233C',
    decimals: 1,
    higherIsBetter: true,
    formatValue: (v) => `${v.toFixed(1)} mL/kg/min`,
    formatAxisValue: (v) => `${v.toFixed(1)}`,
    formatDelta: (d) => formatSignedNumber(d, 1, ''),
  },
  wristTemp: {
    id: 'wristTemp',
    label: 'Wrist Temp Delta',
    shortLabel: 'Wrist Temp',
    subtitle: 'Deviation from personal baseline',
    chartType: 'line',
    summaryMode: 'average',
    unit: '°C',
    accentColor: '#818CF8',
    decimals: 2,
    allowNegative: true,
    higherIsBetter: null,
    formatValue: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}°C`,
    formatAxisValue: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}°`,
    formatDelta: (d) => formatSignedNumber(d, 2, '°C'),
  },
  sleepScore: {
    id: 'sleepScore',
    label: 'Sleep Score',
    shortLabel: 'Sleep Score',
    subtitle: 'Nightly restorative quality (/100)',
    chartType: 'line',
    summaryMode: 'average',
    unit: '/100',
    accentColor: '#10B981',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v)} / 100`,
    formatAxisValue: (v) => `${Math.round(v)}`,
    formatDelta: (d) => formatSignedNumber(d, 0, ' pts'),
  },
  sleepDuration: {
    id: 'sleepDuration',
    label: 'Sleep Duration',
    shortLabel: 'Time Asleep',
    subtitle: 'Total nightly time asleep',
    chartType: 'bar',
    summaryMode: 'average',
    unit: 'min',
    accentColor: '#6366F1',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => formatMinutesToHm(Math.round(v)),
    formatAxisValue: (v) => `${(v / 60).toFixed(v >= 60 ? 1 : 0)}h`,
    formatDelta: (d) => {
      const sign = d > 0 ? '+' : d < 0 ? '-' : '';
      const absMin = Math.round(Math.abs(d));
      const h = Math.floor(absMin / 60);
      const m = absMin % 60;
      if (h > 0 && m > 0) return `${sign}${h}h ${m}m`;
      if (h > 0) return `${sign}${h}h`;
      return `${sign}${m}m`;
    },
  },
  steps: {
    id: 'steps',
    label: 'Daily Steps',
    shortLabel: 'Steps',
    subtitle: 'Total daily movement volume',
    chartType: 'bar',
    summaryMode: 'cumulative',
    unit: 'steps',
    accentColor: '#EF233C',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v).toLocaleString()} steps`,
    formatAxisValue: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`),
    formatDelta: (d) => formatSignedNumber(d, 0, ''),
  },
  hydration: {
    id: 'hydration',
    label: 'Hydration',
    shortLabel: 'Hydration',
    subtitle: 'Daily water & fluid intake',
    chartType: 'bar',
    summaryMode: 'cumulative',
    unit: 'mL',
    accentColor: '#38BDF8',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v).toLocaleString()} mL`,
    formatAxisValue: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}L` : `${Math.round(v)}`),
    formatDelta: (d) => formatSignedNumber(d, 0, ' mL'),
  },
  mindfulMinutes: {
    id: 'mindfulMinutes',
    label: 'Mindful Minutes',
    shortLabel: 'Mindfulness',
    subtitle: 'Breathwork & meditation sessions',
    chartType: 'bar',
    summaryMode: 'cumulative',
    unit: 'min',
    accentColor: '#818CF8',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v)} min`,
    formatAxisValue: (v) => `${Math.round(v)}m`,
    formatDelta: (d) => formatSignedNumber(d, 0, ' min'),
  },
  activeCalories: {
    id: 'activeCalories',
    label: 'Active Calories',
    shortLabel: 'Active Burn',
    subtitle: 'Energy burned from logged workouts',
    chartType: 'bar',
    summaryMode: 'cumulative',
    unit: 'kcal',
    accentColor: '#F59E0B',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v).toLocaleString()} kcal`,
    formatAxisValue: (v) => `${Math.round(v)}`,
    formatDelta: (d) => formatSignedNumber(d, 0, ' kcal'),
  },
  workoutMinutes: {
    id: 'workoutMinutes',
    label: 'Workout Minutes',
    shortLabel: 'Active Min',
    subtitle: 'Daily logged training duration',
    chartType: 'bar',
    summaryMode: 'cumulative',
    unit: 'min',
    accentColor: '#EF233C',
    decimals: 0,
    higherIsBetter: true,
    formatValue: (v) => `${Math.round(v)} min`,
    formatAxisValue: (v) => `${Math.round(v)}m`,
    formatDelta: (d) => formatSignedNumber(d, 0, ' min'),
  },
};

export interface MetricDateRange {
  startDate: Date;
  endDate: Date;
  startDateKey: string;
  endDateKey: string;
  dateKeys: string[];
}

export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

/**
 * Enumerates every local calendar day `YYYY-MM-DD` between startDateKey and endDateKey inclusive.
 */
export function enumerateDateKeys(startDateKey: string, endDateKey: string): string[] {
  const start = startOfLocalDay(parseLocalDateKey(startDateKey));
  const end = startOfLocalDay(parseLocalDateKey(endDateKey));
  if (start.getTime() > end.getTime()) return [];

  const keys: string[] = [];
  for (let cursor = start; cursor.getTime() <= end.getTime(); cursor = addLocalDays(cursor, 1)) {
    keys.push(formatLocalDateKey(cursor));
  }
  return keys;
}

/**
 * Returns the Sunday–Saturday 7-day range containing `anchorDate`.
 */
export function getWeekDateRange(anchorDate: Date): MetricDateRange {
  const startDate = startOfLocalWeek(anchorDate);
  const endDate = addLocalDays(startDate, 6);
  const startDateKey = formatLocalDateKey(startDate);
  const endDateKey = formatLocalDateKey(endDate);
  return {
    startDate,
    endDate,
    startDateKey,
    endDateKey,
    dateKeys: enumerateDateKeys(startDateKey, endDateKey),
  };
}

/**
 * Returns the full calendar month range (1st to last day of month) for `anchorDate`.
 */
export function getMonthDateRange(anchorDate: Date): MetricDateRange {
  const startDate = startOfLocalMonth(anchorDate);
  const endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0);
  const startDateKey = formatLocalDateKey(startDate);
  const endDateKey = formatLocalDateKey(endDate);
  return {
    startDate,
    endDate,
    startDateKey,
    endDateKey,
    dateKeys: enumerateDateKeys(startDateKey, endDateKey),
  };
}

export function getPeriodDateRange(mode: CalendarViewMode, anchorDate: Date): MetricDateRange {
  return mode === 'week' ? getWeekDateRange(anchorDate) : getMonthDateRange(anchorDate);
}

export function getPreviousPeriodDateRange(
  mode: CalendarViewMode,
  anchorDate: Date
): MetricDateRange {
  if (mode === 'week') {
    const prevSunday = addLocalDays(startOfLocalWeek(anchorDate), -7);
    return getWeekDateRange(prevSunday);
  }
  const prevMonth = addLocalMonths(startOfLocalMonth(anchorDate), -1);
  return getMonthDateRange(prevMonth);
}

export interface MetricPeriodSummary {
  validCount: number;
  average: number | null;
  total: number | null;
  high: { value: number; dateKey: string } | null;
  low: { value: number; dateKey: string } | null;
  priorPrimary: number | null;
  delta: number | null;
  deltaPct: number | null;
}

export function computeMetricPeriodSummary(
  points: MetricHistoryPoint[],
  priorPoints: MetricHistoryPoint[] | null,
  config: MetricHistoryConfig
): MetricPeriodSummary {
  const valid = points.filter(
    (p): p is MetricHistoryPoint & { value: number } =>
      p.value !== null && Number.isFinite(p.value)
  );

  if (valid.length === 0) {
    return {
      validCount: 0,
      average: null,
      total: null,
      high: null,
      low: null,
      priorPrimary: null,
      delta: null,
      deltaPct: null,
    };
  }

  const sum = valid.reduce((acc, p) => acc + p.value, 0);
  const average = sum / valid.length;
  const total = sum;

  let high = valid[0];
  let low = valid[0];
  for (const p of valid) {
    if (p.value > high.value) high = p;
    if (p.value < low.value) low = p;
  }

  let priorPrimary: number | null = null;
  if (priorPoints && priorPoints.length > 0) {
    const priorValid = priorPoints.filter(
      (p): p is MetricHistoryPoint & { value: number } =>
        p.value !== null && Number.isFinite(p.value)
    );
    if (priorValid.length > 0) {
      const priorSum = priorValid.reduce((acc, p) => acc + p.value, 0);
      priorPrimary = config.summaryMode === 'cumulative' ? priorSum : priorSum / priorValid.length;
    }
  }

  const currentPrimary = config.summaryMode === 'cumulative' ? total : average;
  const delta = priorPrimary !== null ? currentPrimary - priorPrimary : null;
  const deltaPct =
    delta !== null && priorPrimary !== null && Math.abs(priorPrimary) > 0.0001
      ? Math.round((delta / Math.abs(priorPrimary)) * 100)
      : null;

  return {
    validCount: valid.length,
    average,
    total,
    high: { value: high.value, dateKey: high.dateKey },
    low: { value: low.value, dateKey: low.dateKey },
    priorPrimary,
    delta,
    deltaPct,
  };
}

export function formatDayInspectLabel(dateKey: string): string {
  const dt = parseLocalDateKey(dateKey);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
