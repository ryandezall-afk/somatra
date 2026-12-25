/**
 * Pure native local-Date calendar math for Somatra's shared Sun–Sat calendars.
 * No external date libraries or APIs required.
 */

export type CalendarViewMode = 'week' | 'month';

export const CALENDAR_WEEKDAY_HEADERS = [
  'SUN',
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
] as const;

const WEEKDAY_SHORT_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface CalendarDayCell {
  date: Date;
  dateKey: string; // Local YYYY-MM-DD
  year: number;
  month: number; // 0-11
  dayNumber: number; // 1-31
  weekdayIndex: number; // 0 (Sun) - 6 (Sat)
  weekdayShort: string;
  inCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function startOfLocalMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/**
 * Returns the Sunday (00:00 local) of the Sun–Sat week containing `date`.
 */
export function startOfLocalWeek(date: Date): Date {
  const day = startOfLocalDay(date);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - day.getDay());
}

export function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function addLocalMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

/**
 * Resolves the earliest navigable month (1st of the month the user signed up).
 * Falls back to the current month when `signupCreatedAt` is missing or invalid,
 * and never exceeds the current month.
 */
export function resolveEarliestMonth(
  signupCreatedAt?: string | null,
  referenceDate: Date = new Date()
): Date {
  const currentMonth = startOfLocalMonth(referenceDate);
  if (!signupCreatedAt) return currentMonth;

  const parsed = new Date(signupCreatedAt);
  if (Number.isNaN(parsed.getTime())) return currentMonth;

  const signupMonth = startOfLocalMonth(parsed);
  return signupMonth.getTime() <= currentMonth.getTime() ? signupMonth : currentMonth;
}

/**
 * Earliest navigable Sunday for Week view: the Sunday of the week containing
 * the 1st of the user's signup month so every day in the signup month is reachable.
 */
export function resolveEarliestWeekStart(
  signupCreatedAt?: string | null,
  referenceDate: Date = new Date()
): Date {
  return startOfLocalWeek(resolveEarliestMonth(signupCreatedAt, referenceDate));
}

function makeDayCell(
  date: Date,
  todayKey: string,
  inCurrentMonth: boolean
): CalendarDayCell {
  const normalized = startOfLocalDay(date);
  const dateKey = formatLocalDateKey(normalized);
  const weekdayIndex = normalized.getDay();
  return {
    date: normalized,
    dateKey,
    year: normalized.getFullYear(),
    month: normalized.getMonth(),
    dayNumber: normalized.getDate(),
    weekdayIndex,
    weekdayShort: WEEKDAY_SHORT_LABELS[weekdayIndex],
    inCurrentMonth,
    isToday: dateKey === todayKey,
    isFuture: dateKey > todayKey,
  };
}

/**
 * Builds the minimal Sun–Sat month grid for `anchorDate`'s month:
 * includes all days of the month plus only the leading/trailing dates needed
 * to complete the first and last Sunday–Saturday weeks (28, 35, or 42 cells).
 */
export function buildMonthGrid(
  anchorDate: Date,
  today: Date = new Date()
): CalendarDayCell[] {
  const todayKey = formatLocalDateKey(today);
  const firstOfMonth = startOfLocalMonth(anchorDate);
  const lastOfMonth = new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth() + 1, 0);

  const gridStart = startOfLocalWeek(firstOfMonth);
  const gridEnd = addLocalDays(lastOfMonth, 6 - lastOfMonth.getDay());

  const cells: CalendarDayCell[] = [];
  for (
    let cursor = gridStart;
    cursor.getTime() <= gridEnd.getTime();
    cursor = addLocalDays(cursor, 1)
  ) {
    const inCurrentMonth =
      cursor.getMonth() === firstOfMonth.getMonth() &&
      cursor.getFullYear() === firstOfMonth.getFullYear();
    cells.push(makeDayCell(cursor, todayKey, inCurrentMonth));
  }
  return cells;
}

/**
 * Builds a true Sunday–Saturday 7-day strip for the week containing `anchorDate`.
 */
export function buildWeekStrip(
  anchorDate: Date,
  today: Date = new Date()
): CalendarDayCell[] {
  const todayKey = formatLocalDateKey(today);
  const weekStart = startOfLocalWeek(anchorDate);
  return Array.from({ length: 7 }, (_, i) =>
    makeDayCell(addLocalDays(weekStart, i), todayKey, true)
  );
}

/**
 * Formats Month view header, e.g. "December 2026".
 */
export function formatMonthHeader(anchorDate: Date): string {
  return startOfLocalMonth(anchorDate).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Formats Week view range header, e.g. "Dec 20 – Dec 26, 2026"
 * or "Dec 27, 2026 – Jan 2, 2027" when spanning a year boundary.
 */
export function formatWeekRangeHeader(anchorDate: Date): string {
  const start = startOfLocalWeek(anchorDate);
  const end = addLocalDays(start, 6);

  const startShort = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endShort = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  if (start.getFullYear() === end.getFullYear()) {
    return `${startShort} – ${endShort}, ${end.getFullYear()}`;
  }
  return `${startShort}, ${start.getFullYear()} – ${endShort}, ${end.getFullYear()}`;
}

export function canNavigatePrevPeriod(
  viewMode: CalendarViewMode,
  anchorDate: Date,
  earliestMonthStart: Date
): boolean {
  if (viewMode === 'month') {
    return startOfLocalMonth(anchorDate).getTime() > startOfLocalMonth(earliestMonthStart).getTime();
  }
  return startOfLocalWeek(anchorDate).getTime() > startOfLocalWeek(earliestMonthStart).getTime();
}

export function canNavigateNextPeriod(
  viewMode: CalendarViewMode,
  anchorDate: Date,
  today: Date = new Date()
): boolean {
  if (viewMode === 'month') {
    return startOfLocalMonth(anchorDate).getTime() < startOfLocalMonth(today).getTime();
  }
  return startOfLocalWeek(anchorDate).getTime() < startOfLocalWeek(today).getTime();
}

export function clampCalendarAnchor(
  viewMode: CalendarViewMode,
  candidateDate: Date,
  earliestMonthStart: Date,
  today: Date = new Date()
): Date {
  if (viewMode === 'month') {
    const minMonth = startOfLocalMonth(earliestMonthStart);
    const maxMonth = startOfLocalMonth(today);
    const target = startOfLocalMonth(candidateDate);
    if (target.getTime() < minMonth.getTime()) return minMonth;
    if (target.getTime() > maxMonth.getTime()) return maxMonth;
    return target;
  }

  const minWeek = startOfLocalWeek(earliestMonthStart);
  const maxWeek = startOfLocalWeek(today);
  const target = startOfLocalWeek(candidateDate);
  if (target.getTime() < minWeek.getTime()) return minWeek;
  if (target.getTime() > maxWeek.getTime()) return maxWeek;
  return target;
}

export function stepCalendarAnchor(
  viewMode: CalendarViewMode,
  anchorDate: Date,
  direction: -1 | 1,
  earliestMonthStart: Date,
  today: Date = new Date()
): Date {
  const nextCandidate =
    viewMode === 'month'
      ? addLocalMonths(anchorDate, direction)
      : addLocalDays(startOfLocalWeek(anchorDate), direction * 7);
  return clampCalendarAnchor(viewMode, nextCandidate, earliestMonthStart, today);
}
