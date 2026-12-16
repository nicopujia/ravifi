/**
 * Calendar arithmetic for Ravifi.
 *
 * Every calendar value in the product is a `YYYY-MM-DD` string: never a `Date`,
 * never a timestamp, never a time zone. All arithmetic runs on proleptic
 * Gregorian epoch-day integers (`days since 1970-01-01`), so results are
 * identical in the browser, on the server, and in tests.
 *
 * See `architecture/03-shared-domain-core.md` § calendar/.
 */

/** A calendar date in `YYYY-MM-DD` form. */
export type DateString = string;

/** `0000-01-01`, the earliest date representable as a 4-digit `DateString`. */
const MIN_EPOCH_DAY = -719528;

/** `9999-12-31`, the latest date representable as a 4-digit `DateString`. */
const MAX_EPOCH_DAY = 2932896;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  const days = DAYS_IN_MONTH[month - 1];
  return days === undefined ? 0 : days;
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 0 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1) return false;
  return day <= daysInMonth(year, month);
}

/** Howard Hinnant's `days_from_civil`. `month` is 1-based; the date must be real. */
function daysFromCivil(year: number, month: number, day: number): number {
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(shiftedYear / 400);
  const yearOfEra = shiftedYear - era * 400; // [0, 399]
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1; // [0, 365]
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear; // [0, 146096]
  return era * 146097 + dayOfEra - 719468;
}

/** Howard Hinnant's `civil_from_days`. Inverse of {@link daysFromCivil}. */
function civilFromDays(epochDay: number): { year: number; month: number; day: number } {
  const shifted = epochDay + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097; // [0, 146096]
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  ); // [0, 399]
  const shiftedYear = yearOfEra + era * 400;
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100)); // [0, 365]
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153); // [0, 11]
  const day = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1; // [1, 31]
  const month = monthPrime + (monthPrime < 10 ? 3 : -9); // [1, 12]
  return { year: month <= 2 ? shiftedYear + 1 : shiftedYear, month, day };
}

/**
 * True when `value` is a string of exactly `YYYY-MM-DD` digits naming a real
 * proleptic Gregorian date. Rejects month `00`/`13`, day `00`/`32`, and
 * `2026-02-29`; accepts `2028-02-29`.
 */
export function isValidDateString(value: unknown): value is DateString {
  return typeof value === 'string' && parseDateString(value) !== null;
}

/** Splits a `DateString` into calendar parts, or returns `null` when invalid. */
export function parseDateString(value: string): { year: number; month: number; day: number } | null {
  if (typeof value !== 'string') return null;
  const match = DATE_PATTERN.exec(value);
  if (match === null) return null;
  const [, yearText, monthText, dayText] = match;
  if (yearText === undefined || monthText === undefined || dayText === undefined) return null;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (!isRealCalendarDate(year, month, day)) return null;
  return { year, month, day };
}

/**
 * Renders calendar parts as `YYYY-MM-DD`.
 *
 * @throws RangeError when the parts do not name a real calendar date.
 */
export function formatDateString(parts: { year: number; month: number; day: number }): DateString {
  const { year, month, day } = parts;
  if (!isRealCalendarDate(year, month, day)) {
    throw new RangeError(`Invalid calendar date parts: ${year}-${month}-${day}`);
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Days since `1970-01-01` (negative before it), proleptic Gregorian.
 *
 * @throws RangeError when `date` is not a valid `DateString`.
 */
export function toEpochDay(date: DateString): number {
  const parts = parseDateString(date);
  if (parts === null) throw new RangeError(`Invalid date string: ${String(date)}`);
  return daysFromCivil(parts.year, parts.month, parts.day);
}

/**
 * Inverse of {@link toEpochDay}.
 *
 * @throws RangeError when `epochDay` is not an integer inside the
 * `0000-01-01`–`9999-12-31` range representable as a `DateString`.
 */
export function fromEpochDay(epochDay: number): DateString {
  if (!Number.isInteger(epochDay)) {
    throw new RangeError(`Epoch day must be an integer: ${String(epochDay)}`);
  }
  if (epochDay < MIN_EPOCH_DAY || epochDay > MAX_EPOCH_DAY) {
    throw new RangeError(`Epoch day out of representable range: ${String(epochDay)}`);
  }
  return formatDateString(civilFromDays(epochDay));
}

/**
 * Shifts a calendar date by whole days. Negative deltas move backwards.
 *
 * @throws RangeError when `date` is invalid, `days` is not an integer, or the
 * result falls outside the representable range.
 */
export function addDays(date: DateString, days: number): DateString {
  if (!Number.isInteger(days)) {
    throw new RangeError(`Day offset must be an integer: ${String(days)}`);
  }
  return fromEpochDay(toEpochDay(date) + days);
}

/**
 * Chronological ordering: `-1` when `a` is earlier, `1` when later, `0` when equal.
 *
 * @throws RangeError when either argument is not a valid `DateString`.
 */
export function compareDates(a: DateString, b: DateString): number {
  const left = toEpochDay(a);
  const right = toEpochDay(b);
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
