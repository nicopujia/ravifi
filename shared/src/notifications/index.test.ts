import { describe, expect, it } from 'vitest';

import { addDays } from '../calendar/index.js';
import {
  REMINDER_FREQUENCIES,
  isReminderDay,
  nextReminderDay,
  type ReminderFrequency,
} from './index.js';

/** Every reminder day from `from`, for `days` days. */
function daysOf(frequency: ReminderFrequency, from: string, days: number): string[] {
  return Array.from({ length: days }, (_, index) => addDays(from, index)).filter((date) =>
    isReminderDay(date, frequency),
  );
}

describe('isReminderDay', () => {
  it('is every Sunday when weekly, across a year boundary', () => {
    expect(daysOf('weekly', '2026-12-16', 30)).toEqual([
      '2026-12-20',
      '2026-12-27',
      '2027-01-03',
      '2027-01-10',
    ]);
  });

  it('is the 1st and the 15th when twice a month, whatever the month length', () => {
    expect(daysOf('twice_monthly', '2028-01-31', 62)).toEqual([
      '2028-02-01',
      '2028-02-15',
      '2028-03-01',
      '2028-03-15',
      '2028-04-01',
    ]);
  });

  it('is only the 1st when monthly', () => {
    expect(daysOf('monthly', '2027-01-01', 365)).toEqual(
      Array.from({ length: 12 }, (_, index) => `2027-${String(index + 1).padStart(2, '0')}-01`),
    );
  });

  it('is the 1st of January, April, July and October when quarterly', () => {
    expect(daysOf('quarterly', '2027-01-01', 366)).toEqual([
      '2027-01-01',
      '2027-04-01',
      '2027-07-01',
      '2027-10-01',
      '2028-01-01',
    ]);
  });

  it('refuses a date that is not on the calendar', () => {
    expect(() => isReminderDay('2026-02-30', 'monthly')).toThrow(RangeError);
  });
});

describe('nextReminderDay', () => {
  it('returns the day itself when it already is one', () => {
    for (const frequency of REMINDER_FREQUENCIES) {
      // 1 October 2028 is a Sunday, so it counts for all four.
      expect(nextReminderDay('2028-10-01', frequency)).toBe('2028-10-01');
    }
  });

  it('crosses month ends, leap days and the year boundary', () => {
    expect(nextReminderDay('2026-12-16', 'monthly')).toBe('2027-01-01');
    expect(nextReminderDay('2026-12-16', 'quarterly')).toBe('2027-01-01');
    expect(nextReminderDay('2026-12-28', 'weekly')).toBe('2027-01-03');
    expect(nextReminderDay('2028-02-16', 'twice_monthly')).toBe('2028-03-01');
    expect(nextReminderDay('2028-02-29', 'monthly')).toBe('2028-03-01');
    expect(nextReminderDay('2027-10-02', 'quarterly')).toBe('2028-01-01');
  });
});
