import { describe, it, expect } from 'vitest';

import {
  addDays,
  compareDates,
  formatDateString,
  fromEpochDay,
  isValidDateString,
  parseDateString,
  toEpochDay,
} from './index.js';

describe('isValidDateString', () => {
  it('accepts well-formed real dates', () => {
    for (const value of ['1970-01-01', '2026-08-24', '2028-02-29', '0000-01-01', '9999-12-31']) {
      expect(isValidDateString(value)).toBe(true);
    }
  });

  it('rejects non-strings', () => {
    for (const value of [null, undefined, 20689, true, {}, ['2026-08-24']]) {
      expect(isValidDateString(value)).toBe(false);
    }
  });

  it('rejects wrong shapes', () => {
    for (const value of [
      '',
      '2026-8-24',
      '2026-08-4',
      '226-08-24',
      '20260-08-24',
      '2026/08/24',
      '2026-08-24 ',
      ' 2026-08-24',
      '2026-08-24T00:00:00Z',
      '2026-08',
      'not-a-date',
    ]) {
      expect(isValidDateString(value)).toBe(false);
    }
  });

  it('rejects impossible months and days', () => {
    for (const value of ['2026-00-10', '2026-13-10', '2026-01-00', '2026-01-32', '2026-04-31']) {
      expect(isValidDateString(value)).toBe(false);
    }
  });

  it('applies the Gregorian leap rule to 29 February', () => {
    expect(isValidDateString('2026-02-29')).toBe(false); // common year
    expect(isValidDateString('2028-02-29')).toBe(true); // divisible by 4
    expect(isValidDateString('2100-02-29')).toBe(false); // century, not by 400
    expect(isValidDateString('2000-02-29')).toBe(true); // divisible by 400
    expect(isValidDateString('1900-02-29')).toBe(false);
    expect(isValidDateString('2100-02-28')).toBe(true);
  });
});

describe('parseDateString / formatDateString', () => {
  it('splits a valid date into numeric parts', () => {
    expect(parseDateString('2026-08-24')).toEqual({ year: 2026, month: 8, day: 24 });
    expect(parseDateString('0001-01-01')).toEqual({ year: 1, month: 1, day: 1 });
  });

  it('returns null for invalid input instead of throwing', () => {
    expect(parseDateString('2026-02-29')).toBeNull();
    expect(parseDateString('nope')).toBeNull();
  });

  it('zero-pads back to the canonical form', () => {
    expect(formatDateString({ year: 2026, month: 8, day: 4 })).toBe('2026-08-04');
    expect(formatDateString({ year: 1, month: 1, day: 1 })).toBe('0001-01-01');
  });

  it('round-trips parse -> format', () => {
    for (const value of ['1970-01-01', '2026-08-24', '2028-02-29', '9999-12-31']) {
      const parts = parseDateString(value);
      expect(parts).not.toBeNull();
      if (parts === null) return;
      expect(formatDateString(parts)).toBe(value);
    }
  });

  it('throws on parts that are not a real date', () => {
    expect(() => formatDateString({ year: 2026, month: 2, day: 29 })).toThrow(RangeError);
    expect(() => formatDateString({ year: 2026, month: 13, day: 1 })).toThrow(RangeError);
    expect(() => formatDateString({ year: 2026, month: 1, day: 1.5 })).toThrow(RangeError);
  });
});

describe('toEpochDay / fromEpochDay', () => {
  // Reference values, proleptic Gregorian, days since 1970-01-01.
  const table: ReadonlyArray<readonly [string, number]> = [
    ['1970-01-01', 0],
    ['1970-01-02', 1],
    ['1969-12-31', -1],
    ['0001-01-01', -719162],
    ['1900-03-01', -25508],
    ['2000-01-01', 10957],
    ['2000-02-29', 11016],
    ['2024-02-28', 19781],
    ['2024-03-01', 19783],
    ['2026-08-24', 20689],
    ['2026-12-31', 20818],
    ['2027-01-01', 20819],
    ['2028-02-29', 21243],
    ['2029-05-19', 21688],
    ['2100-03-01', 47541],
    ['9999-12-31', 2932896],
  ];

  it('matches known epoch days in both directions', () => {
    for (const [date, epochDay] of table) {
      expect(toEpochDay(date)).toBe(epochDay);
      expect(fromEpochDay(epochDay)).toBe(date);
    }
  });

  it('round-trips every day across a multi-year span including leap days', () => {
    // 2023-01-01 .. 2029-12-31 covers two leap years (2024, 2028).
    const from = toEpochDay('2023-01-01');
    const to = toEpochDay('2029-12-31');
    for (let epochDay = from; epochDay <= to; epochDay += 1) {
      expect(toEpochDay(fromEpochDay(epochDay))).toBe(epochDay);
    }
  });

  it('round-trips over a wide range spanning century and 400-year rules', () => {
    // 1600-01-01 .. 2400-01-01, sampled, plus negative epoch days.
    const from = toEpochDay('1600-01-01');
    const to = toEpochDay('2400-01-01');
    for (let epochDay = from; epochDay <= to; epochDay += 13) {
      const date = fromEpochDay(epochDay);
      expect(isValidDateString(date)).toBe(true);
      expect(toEpochDay(date)).toBe(epochDay);
    }
  });

  it('increases strictly with time', () => {
    expect(toEpochDay('2026-08-23')).toBe(toEpochDay('2026-08-24') - 1);
    expect(toEpochDay('2026-08-25')).toBe(toEpochDay('2026-08-24') + 1);
  });

  it('rejects invalid dates and out-of-range epoch days', () => {
    expect(() => toEpochDay('2026-02-29')).toThrow(RangeError);
    expect(() => toEpochDay('garbage')).toThrow(RangeError);
    expect(() => fromEpochDay(1.5)).toThrow(RangeError);
    expect(() => fromEpochDay(Number.NaN)).toThrow(RangeError);
    expect(() => fromEpochDay(-719529)).toThrow(RangeError);
    expect(() => fromEpochDay(2932897)).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it('crosses month boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-04-30', 1)).toBe('2026-05-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('crosses year boundaries in both directions', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-12-31', 365)).toBe('2027-12-31');
    expect(addDays('2027-01-01', -365)).toBe('2026-01-01');
    expect(addDays('2027-01-01', -366)).toBe('2025-12-31');
  });

  it('handles leap and non-leap February ends', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29');
    expect(addDays('2029-03-01', -1)).toBe('2029-02-28');
  });

  it('is the identity for zero and is reversible', () => {
    expect(addDays('2026-08-24', 0)).toBe('2026-08-24');
    expect(addDays(addDays('2026-08-24', 999), -999)).toBe('2026-08-24');
  });

  it('rejects fractional offsets', () => {
    expect(() => addDays('2026-08-24', 1.5)).toThrow(RangeError);
  });
});

describe('compareDates', () => {
  it('returns -1, 0 or 1', () => {
    expect(compareDates('2026-08-24', '2026-08-25')).toBe(-1);
    expect(compareDates('2026-08-25', '2026-08-24')).toBe(1);
    expect(compareDates('2026-08-24', '2026-08-24')).toBe(0);
    expect(compareDates('2026-12-31', '2027-01-01')).toBe(-1);
    expect(compareDates('2029-05-19', '2026-08-24')).toBe(1);
  });

  it('sorts a list chronologically', () => {
    const sorted = ['2027-01-01', '2026-08-24', '2026-12-31', '2026-08-25'].sort(compareDates);
    expect(sorted).toEqual(['2026-08-24', '2026-08-25', '2026-12-31', '2027-01-01']);
  });
});
