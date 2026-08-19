/**
 * Display formatting layered on top of `@ravifi/shared`.
 *
 * The shared codecs own canonical values and their unit-free display forms; nothing here changes
 * a codec's output. What lives here is locale presentation of calendar dates and the project-day
 * labels the whole product shows, so "Day 237 of 1000" is written once
 * (`architecture/03-shared-domain-core.md` § Rules).
 *
 * Day numbers always come from `projectDay()`; this module never does date arithmetic of its own.
 */

import { isValidDateString, parseDateString, projectDay, type DateString } from '@ravifi/shared';
import type { ProjectDto } from '@ravifi/shared';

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

/** `Day 237 of 1000` — the project-relative position of a date. */
export function projectDayLabel(date: DateString, project: ProjectDto): string {
  if (!isValidDateString(date)) return date;
  return `Day ${String(projectDay(date, project))} of ${String(project.durationDays)}`;
}

/** `Day 237` — the same number where the duration is already on screen. */
export function projectDayShort(date: DateString, project: ProjectDto): string {
  if (!isValidDateString(date)) return date;
  return `Day ${String(projectDay(date, project))}`;
}
