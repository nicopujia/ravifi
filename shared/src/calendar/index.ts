/**
 * Calendar arithmetic for Ravifi.
 *
 * Every calendar value in the product is a `YYYY-MM-DD` string: never a `Date`,
 * never a timestamp, never a time zone. All arithmetic runs on proleptic
 * Gregorian epoch-day integers (`days since 1970-01-01`), so results are
 * identical in the browser, on the server, and in tests.
 *
 * See `functional/01-product-scope.md` § Project calendar and
 * `architecture/03-shared-domain-core.md` § calendar/.
 */

/** A calendar date in `YYYY-MM-DD` form. */
export type DateString = string;

/** The calendar definition of a project: Day 1 plus a positive day count. */
export interface ProjectCalendar {
  startDate: DateString;
  durationDays: number;
}

/** The inclusive first/last calendar dates covered by a project. */
export interface ProjectRange {
  firstDate: DateString;
  lastDate: DateString;
}

/** Reminders and milestone UI fire on every project day divisible by this. */
export const MILESTONE_INTERVAL_DAYS = 50;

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

function assertDuration(durationDays: number): void {
  if (!Number.isInteger(durationDays) || durationDays < 1) {
    throw new RangeError(`Project duration must be a positive integer: ${String(durationDays)}`);
  }
}

/**
 * The inclusive calendar span of a project. The last date is the start date
 * plus `durationDays - 1` days (`functional/01` § Project calendar).
 *
 * @throws RangeError when the start date or duration is invalid.
 */
export function projectRange(project: ProjectCalendar): ProjectRange {
  assertDuration(project.durationDays);
  const firstEpochDay = toEpochDay(project.startDate);
  return {
    firstDate: fromEpochDay(firstEpochDay),
    lastDate: fromEpochDay(firstEpochDay + project.durationDays - 1),
  };
}

/**
 * True when a project's whole inclusive range can be written as `DateString`s.
 *
 * The calendar is representable from `0000-01-01` to `9999-12-31`, so a start
 * date near the end of it plus a long enough duration describes a last date
 * that does not exist as a `DateString`. {@link projectRange} throws for such a
 * project, which is right for a domain invariant and wrong for untrusted input:
 * a validator has to be able to *ask* rather than to catch. Both the project
 * form and the CSV project row use this so an unusable range is a normal
 * rejection, never a 500.
 */
export function isRepresentableProjectRange(project: {
  startDate: string;
  durationDays: number;
}): boolean {
  const { startDate, durationDays } = project;
  if (!Number.isInteger(durationDays) || durationDays < 1) return false;
  if (!isValidDateString(startDate)) return false;
  return toEpochDay(startDate) + durationDays - 1 <= MAX_EPOCH_DAY;
}

/**
 * The 1-based project day of a calendar date: `date - startDate + 1`.
 *
 * The result is **not** clamped to the project: dates before Day 1 yield zero
 * or negative numbers and dates after the last day exceed `durationDays`.
 * Callers that need containment use {@link isWithinProject}.
 *
 * @throws RangeError when either date is invalid.
 */
export function projectDay(date: DateString, project: ProjectCalendar): number {
  return toEpochDay(date) - toEpochDay(project.startDate) + 1;
}

/**
 * Inverse of {@link projectDay}: the calendar date of a 1-based project day.
 * Also the reminder rule of `functional/05` § Schedule — Day `N` is the start
 * date plus `N - 1` days.
 *
 * @throws RangeError when `day` is not an integer or the start date is invalid.
 */
export function dateForProjectDay(day: number, project: ProjectCalendar): DateString {
  if (!Number.isInteger(day)) {
    throw new RangeError(`Project day must be an integer: ${String(day)}`);
  }
  return fromEpochDay(toEpochDay(project.startDate) + day - 1);
}

/**
 * True when `date` falls inside the project's inclusive range. Invalid date
 * strings and non-positive durations are simply "not within" rather than errors,
 * so this can guard untrusted input.
 */
export function isWithinProject(date: DateString, project: ProjectCalendar): boolean {
  if (!isValidDateString(date)) return false;
  const { durationDays } = project;
  if (!Number.isInteger(durationDays) || durationDays < 1) return false;
  const day = projectDay(date, project);
  return day >= 1 && day <= durationDays;
}

/**
 * The positive multiples of {@link MILESTONE_INTERVAL_DAYS} up to and including
 * `durationDays`, ascending. A duration under 50 has no milestones
 * (`functional/05` § Schedule).
 */
export function milestoneDays(durationDays: number): number[] {
  if (!Number.isInteger(durationDays) || durationDays < MILESTONE_INTERVAL_DAYS) return [];
  const days: number[] = [];
  for (let day = MILESTONE_INTERVAL_DAYS; day <= durationDays; day += MILESTONE_INTERVAL_DAYS) {
    days.push(day);
  }
  return days;
}

/**
 * The input dates that fall outside the project's inclusive range, in input
 * order and de-duplicated. Boundary dates are inside, so they never appear.
 * Used as the blocking-date list for project edits and import preview.
 */
export function snapshotsOutsideRange(dates: DateString[], project: ProjectCalendar): DateString[] {
  const outside: DateString[] = [];
  const seen = new Set<DateString>();
  for (const date of dates) {
    if (seen.has(date)) continue;
    if (isWithinProject(date, project)) continue;
    seen.add(date);
    outside.push(date);
  }
  return outside;
}
