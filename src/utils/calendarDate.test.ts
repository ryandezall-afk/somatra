import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthGrid,
  buildWeekStrip,
  CALENDAR_WEEKDAY_HEADERS,
  canNavigateNextPeriod,
  canNavigatePrevPeriod,
  formatMonthHeader,
  formatWeekRangeHeader,
  resolveEarliestMonth,
  stepCalendarAnchor,
} from './calendarDate';

test('CALENDAR_WEEKDAY_HEADERS starts on SUN and ends on SAT', () => {
  assert.deepEqual(CALENDAR_WEEKDAY_HEADERS, ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
});

test('buildMonthGrid builds minimal Sun–Sat weeks for December 2026 with dimmed padding days', () => {
  const today = new Date(2026, 11, 25); // Fri Dec 25, 2026
  const cells = buildMonthGrid(today, today);

  // Dec 1, 2026 is Tuesday -> 2 leading days (Nov 29 Sun, Nov 30 Mon)
  // Dec 31, 2026 is Thursday -> 2 trailing days (Jan 1 Fri, Jan 2 Sat)
  // Total: 2 + 31 + 2 = 35 cells (5 full Sun–Sat weeks)
  assert.equal(cells.length, 35);
  assert.equal(cells[0].dateKey, '2026-11-29');
  assert.equal(cells[0].weekdayIndex, 0);
  assert.equal(cells[0].inCurrentMonth, false);

  assert.equal(cells[2].dateKey, '2026-12-01');
  assert.equal(cells[2].inCurrentMonth, true);

  assert.equal(cells[cells.length - 1].dateKey, '2027-01-02');
  assert.equal(cells[cells.length - 1].weekdayIndex, 6);
  assert.equal(cells[cells.length - 1].inCurrentMonth, false);

  const todayCell = cells.find((c) => c.dateKey === '2026-12-25');
  assert.ok(todayCell);
  assert.equal(todayCell.isToday, true);
  assert.equal(todayCell.inCurrentMonth, true);
});

test('buildWeekStrip returns a true Sunday–Saturday 7-day strip and formats headers', () => {
  const today = new Date(2026, 11, 25); // Fri Dec 25, 2026
  const strip = buildWeekStrip(today, today);

  assert.equal(strip.length, 7);
  assert.equal(strip[0].dateKey, '2026-12-20');
  assert.equal(strip[0].weekdayIndex, 0);
  assert.equal(strip[6].dateKey, '2026-12-26');
  assert.equal(strip[6].weekdayIndex, 6);

  assert.equal(formatMonthHeader(today), 'December 2026');
  assert.equal(formatWeekRangeHeader(today), 'Dec 20 – Dec 26, 2026');

  // Cross-year week range
  const dec30 = new Date(2026, 11, 30);
  assert.equal(formatWeekRangeHeader(dec30), 'Dec 27, 2026 – Jan 2, 2027');
});

test('navigation bounds enforce signup month lower bound and current period upper bound', () => {
  const today = new Date(2026, 11, 25); // Dec 25, 2026

  // Signed out / demo -> falls back to current month (cannot go prev or next in month view)
  const demoEarliest = resolveEarliestMonth(null, today);
  assert.equal(formatMonthHeader(demoEarliest), 'December 2026');
  assert.equal(canNavigatePrevPeriod('month', today, demoEarliest), false);
  assert.equal(canNavigateNextPeriod('month', today, today), false);

  // Signed up in Oct 2026 -> can step back to Nov 2026 and Oct 2026, then stops
  const signupEarliest = resolveEarliestMonth('2026-10-14T18:30:00.000Z', today);
  assert.equal(formatMonthHeader(signupEarliest), 'October 2026');
  assert.equal(canNavigatePrevPeriod('month', today, signupEarliest), true);
  assert.equal(canNavigateNextPeriod('month', today, today), false);

  const nov = stepCalendarAnchor('month', today, -1, signupEarliest, today);
  assert.equal(formatMonthHeader(nov), 'November 2026');
  assert.equal(canNavigatePrevPeriod('month', nov, signupEarliest), true);
  assert.equal(canNavigateNextPeriod('month', nov, today), true);

  const oct = stepCalendarAnchor('month', nov, -1, signupEarliest, today);
  assert.equal(formatMonthHeader(oct), 'October 2026');
  assert.equal(canNavigatePrevPeriod('month', oct, signupEarliest), false);

  // Attempting to step further back stays clamped to Oct 2026
  const clamped = stepCalendarAnchor('month', oct, -1, signupEarliest, today);
  assert.equal(formatMonthHeader(clamped), 'October 2026');

  // Stepping forward past current month stays clamped to Dec 2026
  const clampedFuture = stepCalendarAnchor('month', today, 1, signupEarliest, today);
  assert.equal(formatMonthHeader(clampedFuture), 'December 2026');
});
