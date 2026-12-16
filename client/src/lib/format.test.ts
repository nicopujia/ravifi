import { describe, expect, it } from 'vitest';
import { toEpochDay } from '@ravifi/shared';
import {
  daysApartLabel,
  formatCalendarDate,
  formatCalendarDateLong,
  formatDateTick,
} from './format';

describe('daysApartLabel', () => {
  it('counts the days between two dates, in either order', () => {
    expect(daysApartLabel('2026-08-24', '2026-09-26')).toBe('33 days apart');
    expect(daysApartLabel('2026-09-26', '2026-08-24')).toBe('33 days apart');
  });

  it('crosses a leap day without drifting', () => {
    expect(daysApartLabel('2024-02-28', '2024-03-01')).toBe('2 days apart');
  });

  it('says one day and no days in words', () => {
    expect(daysApartLabel('2026-08-24', '2026-08-25')).toBe('1 day apart');
    expect(daysApartLabel('2026-08-24', '2026-08-24')).toBe('The same day');
  });
});

describe('formatDateTick', () => {
  const day = toEpochDay('2026-01-01');

  it('writes only what the spacing of the axis needs', () => {
    expect(formatDateTick(day, 'year')).toBe('2026');
    expect(formatDateTick(day, 'month')).toMatch(/2026/);
    expect(formatDateTick(day, 'day')).toMatch(/1/);
    expect(formatDateTick(day, 'day')).not.toMatch(/2026/);
  });
});

describe('calendar formatting', () => {
  it('formats the day the string names, with no timezone drift', () => {
    // Whatever the locale, the numerals of the date itself must survive.
    expect(formatCalendarDate('2026-09-12')).toMatch(/12/);
    expect(formatCalendarDate('2026-09-12')).toMatch(/2026/);
    expect(formatCalendarDateLong('2026-09-12')).toMatch(/12/);
    expect(formatCalendarDateLong('2026-09-12')).toMatch(/2026/);
  });

  it('formats the first and last day of a year correctly', () => {
    expect(formatCalendarDate('2026-01-01')).toMatch(/2026/);
    expect(formatCalendarDate('2026-12-31')).toMatch(/31/);
  });

  it('returns the raw value for an unusable date', () => {
    expect(formatCalendarDate('2026-13-40')).toBe('2026-13-40');
    expect(formatCalendarDateLong('')).toBe('');
  });
});
