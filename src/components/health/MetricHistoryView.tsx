import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import { GlassBottomSheet } from '../motion/MotionPrimitives';
import { fetchMetricHistoryRange, type MetricHistoryLocalFallback } from '../../services/fitnessSync';
import {
  addLocalDays,
  addLocalMonths,
  buildMonthGrid,
  CALENDAR_WEEKDAY_HEADERS,
  canNavigateNextPeriod,
  formatLocalDateKey,
  formatMonthHeader,
  formatWeekRangeHeader,
  startOfLocalMonth,
  startOfLocalWeek,
  type CalendarDayCell,
  type CalendarViewMode,
} from '../../utils/calendarDate';
import {
  computeMetricPeriodSummary,
  formatDayInspectLabel,
  getPeriodDateRange,
  getPreviousPeriodDateRange,
  METRIC_HISTORY_CONFIGS,
  parseLocalDateKey,
  type MetricHistoryConfig,
  type MetricHistoryId,
  type MetricHistoryPoint,
} from './metricHistoryUtils';

const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface MetricHistoryViewProps {
  metricId: MetricHistoryId | null;
  onClose: () => void;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

const MetricSvgChart: React.FC<{
  points: MetricHistoryPoint[];
  config: MetricHistoryConfig;
  viewMode: CalendarViewMode;
  selectedDateKey: string | null;
  onSelectDateKey: (dateKey: string) => void;
}> = ({ points, config, viewMode, selectedDateKey, onSelectDateKey }) => {
  const gradientId = useId();
  const validValues = points
    .map((p) => p.value)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  if (validValues.length === 0) {
    return (
      <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-white/8 bg-[#0A0C10]/80 px-4 text-center">
        <Calendar className="h-5 w-5 text-slate-500" />
        <p className="mt-2 text-xs font-bold text-slate-300">No data recorded for this period</p>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Use the arrows or calendar picker above to explore other weeks or months.
        </p>
      </div>
    );
  }

  const width = 340;
  const height = 184;
  const padLeft = 36;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMin = Math.min(...validValues);
  const rawMax = Math.max(...validValues);

  let yMin: number;
  let yMax: number;
  if (config.chartType === 'bar') {
    yMin = 0;
    yMax = rawMax <= 0 ? 10 : rawMax * 1.15;
  } else {
    const span = rawMax - rawMin;
    const pad = span > 0 ? span * 0.2 : Math.max(Math.abs(rawMax) * 0.15, 2);
    yMin = config.allowNegative ? rawMin - pad : Math.max(0, rawMin - pad);
    yMax = rawMax + pad;
    if (yMax <= yMin) yMax = yMin + 1;
  }

  const yMid = (yMin + yMax) / 2;
  const toY = (val: number) => {
    const ratio = (val - yMin) / Math.max(0.0001, yMax - yMin);
    return padTop + plotH * (1 - Math.max(0, Math.min(1, ratio)));
  };

  const count = Math.max(1, points.length);
  const stepX = plotW / count;
  const centerX = (idx: number) => padLeft + stepX * idx + stepX / 2;

  // Build line segments broken across missing-data gaps so we never draw misleading bridges
  const lineSegments: Array<Array<{ x: number; y: number; point: MetricHistoryPoint }>> = [];
  if (config.chartType === 'line') {
    let currentSeg: Array<{ x: number; y: number; point: MetricHistoryPoint }> = [];
    points.forEach((p, idx) => {
      if (p.value !== null && Number.isFinite(p.value)) {
        currentSeg.push({ x: centerX(idx), y: toY(p.value), point: p });
      } else if (currentSeg.length > 0) {
        lineSegments.push(currentSeg);
        currentSeg = [];
      }
    });
    if (currentSeg.length > 0) lineSegments.push(currentSeg);
  }

  const xLabelIndices =
    viewMode === 'week'
      ? points.map((_, i) => i)
      : points
          .map((_, i) => i)
          .filter((i) => i === 0 || i === points.length - 1 || (i + 1) % 5 === 0);

  return (
    <div className="rounded-2xl border border-white/8 bg-[#0A0C10]/85 p-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full select-none overflow-visible"
        role="img"
        aria-label={`${config.label} history chart`}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={config.accentColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={config.accentColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Y-axis labels */}
        {[yMax, yMid, yMin].map((tick, idx) => {
          const y = toY(tick);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.07)"
                strokeDasharray={idx === 2 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono-telemetry text-[9px] font-semibold"
              >
                {config.formatAxisValue(tick)}
              </text>
            </g>
          );
        })}

        {/* Zero reference line for signed metrics like wristTemp */}
        {config.allowNegative && yMin < 0 && yMax > 0 && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={toY(0)}
            y2={toY(0)}
            stroke="rgba(255,255,255,0.18)"
            strokeDasharray="2 2"
          />
        )}

        {/* Bar chart rendering */}
        {config.chartType === 'bar' &&
          points.map((p, idx) => {
            const xCenter = centerX(idx);
            const barW = viewMode === 'week' ? Math.min(26, stepX * 0.56) : Math.max(4, stepX * 0.65);
            const isSelected = p.dateKey === selectedDateKey;
            const hasVal = p.value !== null && Number.isFinite(p.value) && p.value > 0;
            const yTop = hasVal ? toY(p.value!) : padTop + plotH;
            const barH = hasVal ? Math.max(3, padTop + plotH - yTop) : 0;

            return (
              <g
                key={p.dateKey}
                onClick={() => onSelectDateKey(p.dateKey)}
                className="cursor-pointer"
              >
                {/* Generous tap hit area */}
                <rect
                  x={padLeft + stepX * idx}
                  y={padTop}
                  width={stepX}
                  height={plotH + padBottom}
                  fill={isSelected ? 'rgba(255,255,255,0.04)' : 'transparent'}
                  rx={4}
                />
                {hasVal ? (
                  <rect
                    x={xCenter - barW / 2}
                    y={yTop}
                    width={barW}
                    height={barH}
                    rx={Math.min(5, barW / 2)}
                    fill={isSelected ? '#FFFFFF' : config.accentColor}
                    opacity={isSelected ? 1 : 0.85}
                  />
                ) : (
                  <circle
                    cx={xCenter}
                    cy={padTop + plotH - 2}
                    r={1.5}
                    fill="rgba(255,255,255,0.14)"
                  />
                )}
              </g>
            );
          })}

        {/* Line + Dots chart rendering */}
        {config.chartType === 'line' && (
          <>
            {lineSegments.map((seg, sIdx) => {
              const lineD = buildSmoothPath(seg);
              const areaD =
                seg.length >= 2
                  ? `${lineD} L ${seg[seg.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${seg[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
                  : '';
              return (
                <g key={sIdx}>
                  {areaD && <path d={areaD} fill={`url(#${gradientId})`} />}
                  {seg.length >= 2 && (
                    <path
                      d={lineD}
                      fill="none"
                      stroke={config.accentColor}
                      strokeWidth={2.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}

            {points.map((p, idx) => {
              const xCenter = centerX(idx);
              const isSelected = p.dateKey === selectedDateKey;
              const hasVal = p.value !== null && Number.isFinite(p.value);
              const yVal = hasVal ? toY(p.value!) : padTop + plotH;

              return (
                <g
                  key={p.dateKey}
                  onClick={() => onSelectDateKey(p.dateKey)}
                  className="cursor-pointer"
                >
                  <rect
                    x={padLeft + stepX * idx}
                    y={padTop}
                    width={stepX}
                    height={plotH + padBottom}
                    fill="transparent"
                  />
                  {isSelected && hasVal && (
                    <line
                      x1={xCenter}
                      x2={xCenter}
                      y1={padTop}
                      y2={padTop + plotH}
                      stroke="rgba(255,255,255,0.22)"
                      strokeDasharray="2 2"
                    />
                  )}
                  {hasVal && (
                    <>
                      {isSelected && (
                        <circle
                          cx={xCenter}
                          cy={yVal}
                          r={6.5}
                          fill={config.accentColor}
                          opacity={0.25}
                        />
                      )}
                      <circle
                        cx={xCenter}
                        cy={yVal}
                        r={isSelected ? 4 : viewMode === 'week' ? 3.25 : 2.5}
                        fill={isSelected ? '#FFFFFF' : config.accentColor}
                        stroke="#0A0C10"
                        strokeWidth={1.5}
                      />
                    </>
                  )}
                </g>
              );
            })}
          </>
        )}

        {/* X-axis labels */}
        {xLabelIndices.map((idx) => {
          const p = points[idx];
          if (!p) return null;
          const dt = parseLocalDateKey(p.dateKey);
          const label =
            viewMode === 'week'
              ? dt.toLocaleDateString('en-US', { weekday: 'short' })
              : String(dt.getDate());
          const isSelected = p.dateKey === selectedDateKey;

          return (
            <text
              key={p.dateKey}
              x={centerX(idx)}
              y={height - 6}
              textAnchor="middle"
              className={`font-mono-telemetry text-[9.5px] font-bold ${
                isSelected ? 'fill-white' : 'fill-slate-500'
              }`}
            >
              {label}
            </text>
          );
        })}
      </svg>
    </div>
  );
};

export const MetricHistoryView: React.FC<MetricHistoryViewProps> = ({ metricId, onClose }) => {
  const {
    vitalsTelemetry,
    dailyWellness,
    wearableSleepSessions,
    sleepTelemetry,
    manualSleepLogs,
    workoutLogs,
    isDemoMode,
  } = useSomatra();

  const today = useMemo(() => new Date(), []);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfLocalWeek(new Date()));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerCursorMonth, setPickerCursorMonth] = useState<Date>(() =>
    startOfLocalMonth(new Date())
  );
  const [pickerYear, setPickerYear] = useState<number>(() => new Date().getFullYear());
  const [hoveredWeekStartKey, setHoveredWeekStartKey] = useState<string | null>(null);

  const [points, setPoints] = useState<MetricHistoryPoint[]>([]);
  const [priorPoints, setPriorPoints] = useState<MetricHistoryPoint[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const config = metricId ? METRIC_HISTORY_CONFIGS[metricId] : null;

  // Reset to current Sunday–Saturday week whenever a new metric is opened
  useEffect(() => {
    if (!metricId) return;
    const now = new Date();
    setViewMode('week');
    setAnchorDate(startOfLocalWeek(now));
    setPickerOpen(false);
    setPickerCursorMonth(startOfLocalMonth(now));
    setPickerYear(now.getFullYear());
  }, [metricId]);

  const effectiveWearableSleep = useMemo(() => {
    const map = { ...wearableSleepSessions };
    if (sleepTelemetry?.sessionDate) {
      map[sleepTelemetry.sessionDate] = sleepTelemetry;
    }
    return map;
  }, [wearableSleepSessions, sleepTelemetry]);

  const localFallback = useMemo<MetricHistoryLocalFallback>(
    () => ({
      vitalsTelemetry,
      dailyWellness,
      wearableSleepSessions: effectiveWearableSleep,
      manualSleepLogs,
      workoutLogs,
      isDemoMode,
    }),
    [vitalsTelemetry, dailyWellness, effectiveWearableSleep, manualSleepLogs, workoutLogs, isDemoMode]
  );

  const activeRange = useMemo(
    () => getPeriodDateRange(viewMode, anchorDate),
    [viewMode, anchorDate]
  );
  const priorRange = useMemo(
    () => getPreviousPeriodDateRange(viewMode, anchorDate),
    [viewMode, anchorDate]
  );

  useEffect(() => {
    if (!metricId) return;
    let cancelled = false;
    setLoading(true);

    void Promise.all([
      fetchMetricHistoryRange(metricId, activeRange.startDateKey, activeRange.endDateKey, localFallback),
      fetchMetricHistoryRange(metricId, priorRange.startDateKey, priorRange.endDateKey, localFallback),
    ])
      .then(([curr, prev]) => {
        if (cancelled) return;
        setPoints(curr);
        setPriorPoints(prev);
        // Auto-select the latest day with a reading in the current window
        const latestWithVal = [...curr].reverse().find((p) => p.value !== null);
        setSelectedDateKey(latestWithVal?.dateKey ?? curr[curr.length - 1]?.dateKey ?? null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    metricId,
    activeRange.startDateKey,
    activeRange.endDateKey,
    priorRange.startDateKey,
    priorRange.endDateKey,
    localFallback,
  ]);

  const summary = useMemo(() => {
    if (!config) return null;
    return computeMetricPeriodSummary(points, priorPoints, config);
  }, [points, priorPoints, config]);

  const canGoNext = useMemo(
    () => canNavigateNextPeriod(viewMode, anchorDate, today),
    [viewMode, anchorDate, today]
  );

  const rangeLabel = useMemo(
    () =>
      viewMode === 'week'
        ? formatWeekRangeHeader(anchorDate)
        : formatMonthHeader(anchorDate),
    [viewMode, anchorDate]
  );

  const activeWeekStartKey = useMemo(
    () => formatLocalDateKey(startOfLocalWeek(anchorDate)),
    [anchorDate]
  );

  const calendarWeeks = useMemo(() => {
    const cells = buildMonthGrid(pickerCursorMonth, today);
    const rows: CalendarDayCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      rows.push(cells.slice(i, i + 7));
    }
    return rows;
  }, [pickerCursorMonth, today]);

  const selectedPoint = useMemo(
    () => points.find((p) => p.dateKey === selectedDateKey) ?? null,
    [points, selectedDateKey]
  );

  const handleModeSwitch = (nextMode: CalendarViewMode) => {
    if (nextMode === viewMode) return;
    setViewMode(nextMode);
    setPickerOpen(false);
    if (nextMode === 'week') {
      const clampedWeek =
        startOfLocalWeek(anchorDate).getTime() > startOfLocalWeek(today).getTime()
          ? startOfLocalWeek(today)
          : startOfLocalWeek(anchorDate);
      setAnchorDate(clampedWeek);
    } else {
      setAnchorDate(startOfLocalMonth(anchorDate));
      setPickerYear(anchorDate.getFullYear());
    }
  };

  const handleStep = (direction: -1 | 1) => {
    if (direction === 1 && !canGoNext) return;
    if (viewMode === 'week') {
      const next = addLocalDays(startOfLocalWeek(anchorDate), direction * 7);
      const maxWeek = startOfLocalWeek(today);
      setAnchorDate(next.getTime() > maxWeek.getTime() ? maxWeek : next);
    } else {
      const next = addLocalMonths(startOfLocalMonth(anchorDate), direction);
      const maxMonth = startOfLocalMonth(today);
      setAnchorDate(next.getTime() > maxMonth.getTime() ? maxMonth : next);
    }
  };

  const togglePicker = () => {
    setPickerOpen((prev) => {
      const next = !prev;
      if (next) {
        setPickerCursorMonth(startOfLocalMonth(anchorDate));
        setPickerYear(anchorDate.getFullYear());
      }
      return next;
    });
  };

  const deltaTone = useMemo(() => {
    if (!summary || summary.delta === null || !config || Math.abs(summary.delta) < 0.005) {
      return 'neutral';
    }
    if (config.higherIsBetter === null) return 'neutral';
    const improved = config.higherIsBetter ? summary.delta > 0 : summary.delta < 0;
    return improved ? 'positive' : 'negative';
  }, [summary, config]);

  const canPickerNextMonth =
    startOfLocalMonth(pickerCursorMonth).getTime() < startOfLocalMonth(today).getTime();

  return (
    <GlassBottomSheet
      open={Boolean(metricId && config)}
      onClose={onClose}
      title={config?.label ?? 'Metric History'}
      subtitle={config?.subtitle}
      maxWidthClass="max-w-lg"
    >
      {config && (
        <div className="space-y-4">
          {/* 1. Week / Month Segmented Toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#0A0C10] p-1">
            {(['week', 'month'] as const).map((mode) => {
              const active = viewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleModeSwitch(mode)}
                  className={`min-h-[36px] rounded-lg text-xs font-extrabold transition ${
                    active
                      ? 'bg-[#EF233C] text-white shadow-[0_2px_10px_rgba(239,35,60,0.35)]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {mode === 'week' ? 'Week' : 'Month'}
                </button>
              );
            })}
          </div>

          {/* 2. Period Navigation Bar (< | Date Range Pill ▾ | >) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleStep(-1)}
                aria-label={viewMode === 'week' ? 'Previous week' : 'Previous month'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0A0C10] text-slate-200 transition hover:border-white/20 hover:text-white active:scale-95"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={togglePicker}
                aria-expanded={pickerOpen}
                className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-mono-telemetry text-xs font-extrabold transition ${
                  pickerOpen
                    ? 'border-[#EF233C]/60 bg-[#EF233C]/12 text-white'
                    : 'border-white/10 bg-[#0A0C10] text-white hover:border-white/20'
                }`}
              >
                <Calendar className="h-3.5 w-3.5 shrink-0 text-[#EF233C]" />
                <span className="truncate">{rangeLabel}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                    pickerOpen ? 'rotate-180 text-white' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => handleStep(1)}
                disabled={!canGoNext}
                aria-label={viewMode === 'week' ? 'Next week' : 'Next month'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0A0C10] text-slate-200 transition hover:border-white/20 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* 3. Inline Dropdown Calendar Picker */}
            {pickerOpen && (
              <div className="rounded-2xl border border-white/12 bg-[#0A0C10] p-3 shadow-2xl">
                {viewMode === 'week' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setPickerCursorMonth((m) => addLocalMonths(m, -1))}
                        aria-label="Previous calendar month"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#11141B] text-slate-300 hover:text-white"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-white">
                          {formatMonthHeader(pickerCursorMonth)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const now = new Date();
                            setAnchorDate(startOfLocalWeek(now));
                            setPickerCursorMonth(startOfLocalMonth(now));
                            setPickerOpen(false);
                          }}
                          className="rounded-md bg-white/8 px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:bg-white/14 hover:text-white"
                        >
                          Today
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={!canPickerNextMonth}
                        onClick={() => setPickerCursorMonth((m) => addLocalMonths(m, 1))}
                        aria-label="Next calendar month"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#11141B] text-slate-300 hover:text-white disabled:opacity-30"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Sun–Sat weekday header */}
                    <div className="grid grid-cols-7 gap-1 text-center">
                      {CALENDAR_WEEKDAY_HEADERS.map((wd) => (
                        <span
                          key={wd}
                          className="py-1 text-[9px] font-extrabold tracking-wider text-slate-500"
                        >
                          {wd}
                        </span>
                      ))}
                    </div>

                    {/* Sun–Sat week rows (whole row highlights on hover/selection) */}
                    <div className="space-y-1">
                      {calendarWeeks.map((weekRow) => {
                        const rowStartKey = weekRow[0].dateKey;
                        const isRowFuture = weekRow[0].isFuture;
                        const isSelectedRow = rowStartKey === activeWeekStartKey;
                        const isHoveredRow = hoveredWeekStartKey === rowStartKey;

                        return (
                          <div
                            key={rowStartKey}
                            onMouseEnter={() => {
                              if (!isRowFuture) setHoveredWeekStartKey(rowStartKey);
                            }}
                            onMouseLeave={() => setHoveredWeekStartKey(null)}
                            className={`grid grid-cols-7 gap-1 rounded-xl p-0.5 transition ${
                              isSelectedRow
                                ? 'bg-[#EF233C]/22 ring-1 ring-[#EF233C]/65'
                                : isHoveredRow && !isRowFuture
                                  ? 'bg-white/10'
                                  : ''
                            }`}
                          >
                            {weekRow.map((cell) => {
                              const disabled = cell.isFuture;
                              return (
                                <button
                                  key={cell.dateKey}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => {
                                    setAnchorDate(startOfLocalWeek(cell.date));
                                    setPickerOpen(false);
                                  }}
                                  className={`flex h-8 items-center justify-center rounded-lg font-mono-telemetry text-xs font-bold transition ${
                                    disabled
                                      ? 'cursor-not-allowed text-slate-700'
                                      : isSelectedRow
                                        ? 'text-white'
                                        : cell.isToday
                                          ? 'text-[#EF233C]'
                                          : cell.inCurrentMonth
                                            ? 'text-slate-200'
                                            : 'text-slate-500'
                                  }`}
                                >
                                  {cell.dayNumber}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* Month Mode Picker: 12-month grid with Year switcher */
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setPickerYear((y) => y - 1)}
                        aria-label="Previous year"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#11141B] text-slate-300 hover:text-white"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>

                      <span className="font-mono-telemetry text-xs font-extrabold text-white">
                        {pickerYear}
                      </span>

                      <button
                        type="button"
                        disabled={pickerYear >= today.getFullYear()}
                        onClick={() => setPickerYear((y) => Math.min(today.getFullYear(), y + 1))}
                        aria-label="Next year"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#11141B] text-slate-300 hover:text-white disabled:opacity-30"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {MONTH_SHORT_LABELS.map((label, monthIdx) => {
                        const candidate = new Date(pickerYear, monthIdx, 1);
                        const isFutureMonth =
                          candidate.getTime() > startOfLocalMonth(today).getTime();
                        const isSelectedMonth =
                          anchorDate.getFullYear() === pickerYear &&
                          anchorDate.getMonth() === monthIdx;

                        return (
                          <button
                            key={label}
                            type="button"
                            disabled={isFutureMonth}
                            onClick={() => {
                              setAnchorDate(candidate);
                              setPickerOpen(false);
                            }}
                            className={`min-h-[38px] rounded-xl text-xs font-bold transition ${
                              isSelectedMonth
                                ? 'bg-[#EF233C] text-white shadow-sm shadow-[#EF233C]/35'
                                : isFutureMonth
                                  ? 'cursor-not-allowed bg-white/[0.02] text-slate-700'
                                  : 'bg-[#11141B] text-slate-200 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4. Summary Strip (Average or Total + Daily Avg, High/Low, Delta vs Prior Period) */}
          <div className="rounded-2xl border border-white/10 bg-[#0A0C10]/85 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {config.summaryMode === 'cumulative' ? 'Period Total' : 'Period Average'}
                </p>
                <p className="mt-0.5 font-mono-telemetry text-2xl font-extrabold text-white tabular-nums">
                  {summary && summary.validCount > 0
                    ? config.formatValue(
                        config.summaryMode === 'cumulative'
                          ? (summary.total ?? 0)
                          : (summary.average ?? 0)
                      )
                    : '—'}
                </p>
              </div>

              {summary && summary.delta !== null && Math.abs(summary.delta) >= 0.005 && (
                <div
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono-telemetry text-[11px] font-extrabold tabular-nums ${
                    deltaTone === 'positive'
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                      : deltaTone === 'negative'
                        ? 'bg-[#EF233C]/18 text-[#FB7185] ring-1 ring-[#EF233C]/35'
                        : 'bg-white/8 text-slate-200 ring-1 ring-white/12'
                  }`}
                >
                  {summary.delta > 0 ? (
                    <TrendingUp className="h-3 w-3 shrink-0" />
                  ) : (
                    <TrendingDown className="h-3 w-3 shrink-0" />
                  )}
                  <span>{config.formatDelta(summary.delta)}</span>
                  <span className="text-[10px] font-semibold opacity-75">
                    vs prev {viewMode}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/8 pt-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {config.summaryMode === 'cumulative' ? 'Daily Avg' : 'Days Logged'}
                </p>
                <p className="mt-0.5 font-mono-telemetry text-xs font-extrabold text-white tabular-nums">
                  {summary && summary.validCount > 0
                    ? config.summaryMode === 'cumulative'
                      ? config.formatValue(summary.average ?? 0)
                      : `${summary.validCount} / ${points.length}`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  High
                </p>
                <p className="mt-0.5 font-mono-telemetry text-xs font-extrabold text-white tabular-nums">
                  {summary?.high ? config.formatValue(summary.high.value) : '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Low
                </p>
                <p className="mt-0.5 font-mono-telemetry text-xs font-extrabold text-white tabular-nums">
                  {summary?.low ? config.formatValue(summary.low.value) : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* 5. Tap-to-Inspect Day Readout */}
          {selectedPoint && (
            <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#11141B] px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Selected Day
                </p>
                <p className="truncate font-mono-telemetry text-xs font-extrabold text-white tabular-nums">
                  {formatDayInspectLabel(selectedPoint.dateKey)}
                  {' · '}
                  <span style={{ color: selectedPoint.value !== null ? config.accentColor : '#64748B' }}>
                    {selectedPoint.value !== null
                      ? config.formatValue(selectedPoint.value)
                      : 'No reading'}
                  </span>
                </p>
              </div>
              {selectedPoint.secondaryLabel && (
                <span className="shrink-0 rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] font-bold text-slate-300">
                  {selectedPoint.secondaryLabel}
                </span>
              )}
            </div>
          )}

          {/* 6. Interactive Chart */}
          {loading && points.length === 0 ? (
            <div className="flex h-48 items-center justify-center rounded-2xl border border-white/8 bg-[#0A0C10]/80">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                <span className="h-2 w-2 animate-ping rounded-full bg-[#EF233C]" />
                Loading history…
              </div>
            </div>
          ) : (
            <MetricSvgChart
              points={points}
              config={config}
              viewMode={viewMode}
              selectedDateKey={selectedDateKey}
              onSelectDateKey={setSelectedDateKey}
            />
          )}
        </div>
      )}
    </GlassBottomSheet>
  );
};
