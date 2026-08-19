/**
 * Day numbers are the product's own vocabulary, so the labels are pinned against a known project.
 * The arithmetic itself belongs to `projectDay()` in `@ravifi/shared` and is tested there.
 */

import { describe, expect, it } from 'vitest';
import type { ProjectDto } from '@ravifi/shared';
import {
  formatCalendarDate,
  formatCalendarDateLong,
  projectDayLabel,
  projectDayShort,
} from './format';

const project: ProjectDto = {
  id: 'p-1',
  name: 'A thousand days',
  startDate: '2026-01-01',
  durationDays: 1000,
  firstDate: '2026-01-01',
  lastDate: '2028-09-26',
};

describe('projectDayLabel', () => {
  it('numbers the first day 1', () => {
    expect(projectDayLabel('2026-01-01', project)).toBe('Day 1 of 1000');
  });

  it('numbers a date inside the project', () => {
    // 2026-01-01 is day 1, so 2026-08-25 is day 237.
    expect(projectDayLabel('2026-08-25', project)).toBe('Day 237 of 1000');
  });

  it('numbers the last day as the duration', () => {
    expect(projectDayLabel(project.lastDate, project)).toBe('Day 1000 of 1000');
  });

  it('crosses a leap day without drifting', () => {
    expect(projectDayLabel('2028-02-29', project)).toBe('Day 790 of 1000');
  });

  it('returns the raw value for an unusable date rather than inventing a day', () => {
    expect(projectDayLabel('not-a-date', project)).toBe('not-a-date');
  });
});

describe('projectDayShort', () => {
  it('drops the duration', () => {
    expect(projectDayShort('2026-08-25', project)).toBe('Day 237');
    expect(projectDayShort('2026-01-01', project)).toBe('Day 1');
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
