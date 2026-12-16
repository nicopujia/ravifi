/**
 * Display formatting layered on top of `@ravifi/shared`.
 *
 * The shared codecs own canonical values and their unit-free display forms; nothing here changes
 * a codec's output. What lives here is locale presentation of calendar dates
 * (`architecture/03-shared-domain-core.md` § Rules); this module never does date arithmetic of its
 * own.
 */

import { fromEpochDay, parseDateString, toEpochDay, type DateString } from '@ravifi/shared';

/**
 * A `YYYY-MM-DD` string is a calendar day, not an instant. It is read at UTC noon and formatted in
 * UTC so a browser east or west of the meridian can never show the day before or after.
 */
function toUtcDate(date: DateString): Date | null {
  const parts = parseDateString(date);
  if (parts === null) return null;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0));
}

function formatterFor(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' });
}

let mediumFormatter: Intl.DateTimeFormat | null = null;
let longFormatter: Intl.DateTimeFormat | null = null;

/** Medium calendar date in the viewer's locale: `12 Sept 2026`. */
export function formatCalendarDate(date: DateString): string {
  const value = toUtcDate(date);
  if (value === null) return date;
  mediumFormatter ??= formatterFor({ dateStyle: 'medium' });
  return mediumFormatter.format(value);
}

/** Long calendar date, for the one place a date is the heading: `12 September 2026`. */
export function formatCalendarDateLong(date: DateString): string {
  const value = toUtcDate(date);
  if (value === null) return date;
  longFormatter ??= formatterFor({ dateStyle: 'long' });
  return longFormatter.format(value);
}

/** How far apart two dates are, in words: `33 days apart`. The order of the two does not matter. */
export function daysApartLabel(a: DateString, b: DateString): string {
  const days = Math.abs(toEpochDay(a) - toEpochDay(b));
  if (days === 0) return 'The same day';
  return days === 1 ? '1 day apart' : `${String(days)} days apart`;
}

let yearFormatter: Intl.DateTimeFormat | null = null;
let monthFormatter: Intl.DateTimeFormat | null = null;
let dayFormatter: Intl.DateTimeFormat | null = null;

/**
 * A chart tick, as short as the spacing of its axis allows: `2026` between years, `Sep 2026`
 * between months, `Sep 12` between days.
 */
export function formatDateTick(epochDay: number, unit: 'year' | 'month' | 'day'): string {
  const date = fromEpochDay(epochDay);
  const value = toUtcDate(date);
  if (value === null) return date;
  if (unit === 'year') {
    yearFormatter ??= formatterFor({ year: 'numeric' });
    return yearFormatter.format(value);
  }
  if (unit === 'month') {
    monthFormatter ??= formatterFor({ year: 'numeric', month: 'short' });
    return monthFormatter.format(value);
  }
  dayFormatter ??= formatterFor({ month: 'short', day: 'numeric' });
  return dayFormatter.format(value);
}
