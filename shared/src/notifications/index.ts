/**
 * When a reminder is sent.
 *
 * A reminder day is a pure function of the calendar date, so there is no schedule to store or to
 * keep in step: the server asks "is today one?" in each device's own time zone, and the settings
 * page names the same days. Nothing here knows about time zones or the current date.
 */

import { addDays, parseDateString, toEpochDay, type DateString } from '../calendar/index.js';

export const REMINDER_FREQUENCIES = ['weekly', 'twice_monthly', 'monthly', 'quarterly'] as const;

/** One choice per account. A new account, and every account that never chose, is `monthly`. */
export type ReminderFrequency = (typeof REMINDER_FREQUENCIES)[number];

/** Local hour a reminder goes out on a reminder day. */
export const REMINDER_HOUR = 10;

/** Local hour after which that day's reminder is dropped rather than sent late. */
export const REMINDER_LAST_HOUR = 22;

/**
 * Weekly is every Sunday; twice a month is the 1st and the 15th; monthly is the 1st; quarterly is
 * the 1st of January, April, July and October.
 *
 * @throws RangeError when `date` is not a valid `DateString`.
 */
export function isReminderDay(date: DateString, frequency: ReminderFrequency): boolean {
  const parts = parseDateString(date);
  if (parts === null) throw new RangeError(`Invalid date string: ${String(date)}`);
  switch (frequency) {
    case 'weekly':
      // 1970-01-01, epoch day 0, was a Thursday.
      return (toEpochDay(date) + 4) % 7 === 0;
    case 'twice_monthly':
      return parts.day === 1 || parts.day === 15;
    case 'monthly':
      return parts.day === 1;
    case 'quarterly':
      return parts.day === 1 && parts.month % 3 === 1;
  }
}

/** The first reminder day on or after `date`. */
export function nextReminderDay(date: DateString, frequency: ReminderFrequency): DateString {
  let day = date;
  while (!isReminderDay(day, frequency)) day = addDays(day, 1);
  return day;
}
