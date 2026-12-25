import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  buildMonthGrid,
  buildWeekStrip,
  CALENDAR_WEEKDAY_HEADERS,
  canNavigateNextPeriod,
  canNavigatePrevPeriod,
  clampCalendarAnchor,
  formatMonthHeader,
  formatWeekRangeHeader,
  resolveEarliestMonth,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  stepCalendarAnchor,
  type CalendarDayCell,
  type CalendarViewMode,
} from '../../utils/calendarDate';

export interface SomatraCalendarProps {
  title: string;
  icon?: React.ReactNode;
  defaultViewMode?: CalendarViewMode;
  viewMode?: CalendarViewMode;
  onViewModeChange?: (mode: CalendarViewMode) => void;
  selectedDateKey: string | null;
  onSelectDate?: (dateKey: string, cell: CalendarDayCell) => void;
  /** Lower bound for navigation (e.g. Supabase `session?.user?.created_at`). Falls back to current month. */
  signupCreatedAt?: string | null;
  /** Render each day cell inside the 7-column Sun–Sat grid. */
  renderDayCell: (cell: CalendarDayCell, state: { isSelected: boolean }) => React.ReactNode;
  className?: string;
  accentColorClass?: string;
  gridGapClass?: string;
}

export const SomatraCalendar: React.FC<SomatraCalendarProps> = ({
  title,
  icon,
  defaultViewMode = 'week',
  viewMode: controlledViewMode,
  onViewModeChange,
  selectedDateKey,
  signupCreatedAt,
  renderDayCell,
  className = 'w-full max-w-full min-w-0 overflow-x-hidden rounded-2xl border border-white/10 bg-[#11141B] p-4',
  accentColorClass = 'text-[#EF233C]',
  gridGapClass = 'gap-1 sm:gap-1.5',
}) => {
  const [internalViewMode, setInternalViewMode] = useState<CalendarViewMode>(defaultViewMode);
  const viewMode = controlledViewMode ?? internalViewMode;

  const today = useMemo(() => startOfLocalDay(new Date()), []);
  const earliestMonth = useMemo(
    () => resolveEarliestMonth(signupCreatedAt, today),
    [signupCreatedAt, today]
  );

  const [anchorDate, setAnchorDate] = useState<Date>(() => today);

  // Re-clamp anchor if signupCreatedAt updates (e.g. after auth hydration)
  useEffect(() => {
    setAnchorDate((prev) => clampCalendarAnchor(viewMode, prev, earliestMonth, today));
  }, [earliestMonth, today, viewMode]);

  const handleViewModeChange = (nextMode: CalendarViewMode) => {
    if (nextMode === viewMode) return;
    if (onViewModeChange) {
      onViewModeChange(nextMode);
    } else {
      setInternalViewMode(nextMode);
    }

    // Align anchor smoothly when switching between Week and Month views
    setAnchorDate((prev) => {
      if (nextMode === 'week') {
        // If viewing the current month, land on the current week; otherwise first week of that month
        const isViewingCurrentMonth =
          startOfLocalMonth(prev).getTime() === startOfLocalMonth(today).getTime();
        const target = isViewingCurrentMonth ? today : startOfLocalMonth(prev);
        return clampCalendarAnchor('week', target, earliestMonth, today);
      }
      return clampCalendarAnchor('month', startOfLocalWeek(prev), earliestMonth, today);
    });
  };

  const canPrev = useMemo(
    () => canNavigatePrevPeriod(viewMode, anchorDate, earliestMonth),
    [viewMode, anchorDate, earliestMonth]
  );

  const canNext = useMemo(
    () => canNavigateNextPeriod(viewMode, anchorDate, today),
    [viewMode, anchorDate, today]
  );

  const periodLabel = useMemo(
    () =>
      viewMode === 'month' ? formatMonthHeader(anchorDate) : formatWeekRangeHeader(anchorDate),
    [viewMode, anchorDate]
  );

  const cells = useMemo(
    () =>
      viewMode === 'month' ? buildMonthGrid(anchorDate, today) : buildWeekStrip(anchorDate, today),
    [viewMode, anchorDate, today]
  );

  const handleStep = (direction: -1 | 1) => {
    setAnchorDate((prev) =>
      stepCalendarAnchor(viewMode, prev, direction, earliestMonth, today)
    );
  };

  return (
    <div className={className}>
      {/* Row 1: Title + Week/Month Switcher */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-sm font-bold text-white">
          {icon ?? <Calendar className={`h-4 w-4 shrink-0 ${accentColorClass}`} />}
          <span className="truncate">{title}</span>
        </div>

        <div className="flex shrink-0 rounded-lg border border-white/10 bg-[#0A0C10] p-0.5 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => handleViewModeChange('week')}
            className={`rounded-md px-2.5 py-1 transition ${
              viewMode === 'week'
                ? 'bg-white text-[#0A0C10]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Week
          </button>
          <button
            type="button"
            onClick={() => handleViewModeChange('month')}
            className={`rounded-md px-2.5 py-1 transition ${
              viewMode === 'month'
                ? 'bg-white text-[#0A0C10]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Month
          </button>
        </div>
      </div>

      {/* Row 2: Period Navigation (‹ Month/Week Range ›) */}
      <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0A0C10]/70 px-1.5 py-1">
        <button
          type="button"
          onClick={() => handleStep(-1)}
          disabled={!canPrev}
          aria-label={viewMode === 'month' ? 'Previous month' : 'Previous week'}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
            canPrev
              ? 'text-slate-200 hover:bg-white/10 hover:text-white'
              : 'cursor-not-allowed text-slate-600 opacity-45'
          }`}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <span className="truncate text-center text-xs font-bold tracking-wide text-slate-100">
          {periodLabel}
        </span>

        <button
          type="button"
          onClick={() => handleStep(1)}
          disabled={!canNext}
          aria-label={viewMode === 'month' ? 'Next month' : 'Next week'}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
            canNext
              ? 'text-slate-200 hover:bg-white/10 hover:text-white'
              : 'cursor-not-allowed text-slate-600 opacity-45'
          }`}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Row 3: Single Fixed Sun–Sat Weekday Header */}
      <div className={`mb-1.5 grid w-full grid-cols-7 ${gridGapClass}`}>
        {CALENDAR_WEEKDAY_HEADERS.map((dayLabel) => (
          <div
            key={dayLabel}
            className="text-center text-[10px] font-bold uppercase tracking-wider text-slate-500"
          >
            {dayLabel}
          </div>
        ))}
      </div>

      {/* Row 4: Real Calendar Grid */}
      <div className={`grid w-full grid-cols-7 ${gridGapClass}`}>
        {cells.map((cell) => {
          const isSelected = selectedDateKey === cell.dateKey;
          return (
            <React.Fragment key={cell.dateKey}>
              {renderDayCell(cell, { isSelected })}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
