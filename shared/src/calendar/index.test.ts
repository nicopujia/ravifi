import { describe, it, expect } from 'vitest';

import {
  MILESTONE_INTERVAL_DAYS,
  addDays,
  compareDates,
  dateForProjectDay,
  formatDateString,
  fromEpochDay,
  isValidDateString,
  isWithinProject,
  milestoneDays,
  parseDateString,
  projectDay,
  isRepresentableProjectRange,
  projectRange,
  snapshotsOutsideRange,
  toEpochDay,
  type ProjectCalendar,
} from './index.js';

/**
 * The owner's project (`functional/01-product-scope.md` § Project calendar):
 * name `The 1000-Day Project`, Day 1 `2026-08-24`, duration `1000`.
 *
 * NOTE: that document also states "Day 1000: `2029-05-20`", which contradicts
 * its own rule "the last project date is the start date plus `duration - 1`
 * calendar days". 2026-08-24 + 999 days is 2029-05-19; 2029-05-20 is Day 1001.
 * The rule wins here, so these tests assert 2029-05-19 and the derived figure in
 * the prose is the thing that needs correcting.
 */
const ownerProject: ProjectCalendar = { startDate: '2026-08-24', durationDays: 1000 };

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

describe('isRepresentableProjectRange', () => {
  it('accepts an ordinary project', () => {
    expect(isRepresentableProjectRange(ownerProject)).toBe(true);
    expect(isRepresentableProjectRange({ startDate: '2026-08-24', durationDays: 1 })).toBe(true);
  });

  it('rejects a range whose last day leaves the representable calendar', () => {
    // Both fields are individually fine — a valid ISO start date and a positive whole-number
    // duration — and `projectRange` still cannot express the last day. Callers that validate
    // untrusted input have to be able to ask rather than to catch, or such a file answers 500.
    expect(isRepresentableProjectRange({ startDate: '9999-12-31', durationDays: 2 })).toBe(false);
    expect(isRepresentableProjectRange({ startDate: '2026-01-01', durationDays: 99_999_999 })).toBe(
      false,
    );
    expect(isRepresentableProjectRange({ startDate: '9999-12-31', durationDays: 1 })).toBe(true);
  });

  it('rejects what projectRange would refuse anyway', () => {
    expect(isRepresentableProjectRange({ startDate: '2026-08-24', durationDays: 0 })).toBe(false);
    expect(isRepresentableProjectRange({ startDate: '2026-08-24', durationDays: 1.5 })).toBe(false);
    expect(isRepresentableProjectRange({ startDate: '2026-02-30', durationDays: 10 })).toBe(false);
  });
});

describe('projectRange', () => {
  it('spans start date .. start date + duration - 1', () => {
    expect(projectRange(ownerProject)).toEqual({
      firstDate: '2026-08-24',
      lastDate: '2029-05-19',
    });
  });

  it('treats a one-day project as a single date', () => {
    expect(projectRange({ startDate: '2026-08-24', durationDays: 1 })).toEqual({
      firstDate: '2026-08-24',
      lastDate: '2026-08-24',
    });
  });

  it('crosses a leap day correctly', () => {
    expect(projectRange({ startDate: '2028-02-27', durationDays: 4 }).lastDate).toBe('2028-03-01');
    expect(projectRange({ startDate: '2026-02-27', durationDays: 4 }).lastDate).toBe('2026-03-02');
  });

  it('rejects non-positive or fractional durations', () => {
    expect(() => projectRange({ startDate: '2026-08-24', durationDays: 0 })).toThrow(RangeError);
    expect(() => projectRange({ startDate: '2026-08-24', durationDays: -5 })).toThrow(RangeError);
    expect(() => projectRange({ startDate: '2026-08-24', durationDays: 1.5 })).toThrow(RangeError);
  });
});

describe('projectDay / dateForProjectDay', () => {
  it('makes the start date Day 1', () => {
    expect(projectDay('2026-08-24', ownerProject)).toBe(1);
    expect(dateForProjectDay(1, ownerProject)).toBe('2026-08-24');
  });

  it('places the last day of the owner project on 2029-05-19', () => {
    expect(dateForProjectDay(1000, ownerProject)).toBe('2029-05-19');
    expect(projectDay('2029-05-19', ownerProject)).toBe(1000);
    // The date named in functional/01 prose is one day past the last project day.
    expect(projectDay('2029-05-20', ownerProject)).toBe(1001);
  });

  it('matches the reminder rule: Day N is start + (N - 1) days', () => {
    expect(dateForProjectDay(50, ownerProject)).toBe('2026-10-12');
    expect(dateForProjectDay(100, ownerProject)).toBe('2026-12-01');
    expect(dateForProjectDay(500, ownerProject)).toBe('2028-01-05');
    for (const day of [1, 2, 50, 137, 366, 999, 1000]) {
      expect(dateForProjectDay(day, ownerProject)).toBe(addDays('2026-08-24', day - 1));
    }
  });

  it('is not clamped to the project range', () => {
    expect(projectDay('2026-08-23', ownerProject)).toBe(0);
    expect(projectDay('2026-08-14', ownerProject)).toBe(-9);
    expect(projectDay('2030-01-01', ownerProject)).toBe(1227);
    expect(dateForProjectDay(0, ownerProject)).toBe('2026-08-23');
    expect(dateForProjectDay(-9, ownerProject)).toBe('2026-08-14');
  });

  it('round-trips day -> date -> day', () => {
    for (let day = 1; day <= 1000; day += 1) {
      expect(projectDay(dateForProjectDay(day, ownerProject), ownerProject)).toBe(day);
    }
  });

  it('rejects fractional project days', () => {
    expect(() => dateForProjectDay(1.5, ownerProject)).toThrow(RangeError);
  });
});

describe('isWithinProject', () => {
  it('includes both boundaries', () => {
    expect(isWithinProject('2026-08-24', ownerProject)).toBe(true);
    expect(isWithinProject('2029-05-19', ownerProject)).toBe(true);
    expect(isWithinProject('2027-06-15', ownerProject)).toBe(true);
  });

  it('excludes dates just outside', () => {
    expect(isWithinProject('2026-08-23', ownerProject)).toBe(false);
    expect(isWithinProject('2029-05-20', ownerProject)).toBe(false);
  });

  it('is false for invalid dates and unusable durations rather than throwing', () => {
    expect(isWithinProject('2026-02-29', ownerProject)).toBe(false);
    expect(isWithinProject('', ownerProject)).toBe(false);
    expect(isWithinProject('2026-08-24', { startDate: '2026-08-24', durationDays: 0 })).toBe(false);
  });
});

describe('milestoneDays', () => {
  it('exposes the 50-day interval', () => {
    expect(MILESTONE_INTERVAL_DAYS).toBe(50);
  });

  it('generates 20 milestones for a 1000-day project', () => {
    const days = milestoneDays(1000);
    expect(days).toHaveLength(20);
    expect(days[0]).toBe(50);
    expect(days[19]).toBe(1000);
    expect(days).toContain(100);
    expect(days).toContain(500);
    expect(days.every((day) => day % MILESTONE_INTERVAL_DAYS === 0)).toBe(true);
    expect([...days].sort((a, b) => a - b)).toEqual(days);
  });

  it('has no milestones below the first interval', () => {
    expect(milestoneDays(49)).toEqual([]);
    expect(milestoneDays(1)).toEqual([]);
    expect(milestoneDays(0)).toEqual([]);
    expect(milestoneDays(-100)).toEqual([]);
    expect(milestoneDays(49.9)).toEqual([]);
  });

  it('includes an exact multiple and excludes a partial one', () => {
    expect(milestoneDays(50)).toEqual([50]);
    expect(milestoneDays(99)).toEqual([50]);
    expect(milestoneDays(100)).toEqual([50, 100]);
    const nineNineNine = milestoneDays(999);
    expect(nineNineNine).toHaveLength(19);
    expect(nineNineNine[18]).toBe(950);
    expect(nineNineNine).not.toContain(1000);
  });

  it('returns a fresh array each call', () => {
    const first = milestoneDays(100);
    first.push(999);
    expect(milestoneDays(100)).toEqual([50, 100]);
  });

  it('keeps every milestone inside the project calendar', () => {
    for (const day of milestoneDays(1000)) {
      expect(isWithinProject(dateForProjectDay(day, ownerProject), ownerProject)).toBe(true);
    }
  });
});

describe('snapshotsOutsideRange', () => {
  it('treats both boundary dates as inside', () => {
    expect(snapshotsOutsideRange(['2026-08-24', '2029-05-19'], ownerProject)).toEqual([]);
  });

  it('returns only the dates outside the range, in input order', () => {
    const dates = [
      '2029-05-20',
      '2026-08-24',
      '2026-08-23',
      '2027-01-01',
      '2030-01-01',
      '2029-05-19',
    ];
    expect(snapshotsOutsideRange(dates, ownerProject)).toEqual([
      '2029-05-20',
      '2026-08-23',
      '2030-01-01',
    ]);
  });

  it('de-duplicates repeated outside dates', () => {
    const dates = ['2026-08-23', '2030-01-01', '2026-08-23', '2030-01-01', '2026-08-23'];
    expect(snapshotsOutsideRange(dates, ownerProject)).toEqual(['2026-08-23', '2030-01-01']);
  });

  it('returns an empty list for an empty input', () => {
    expect(snapshotsOutsideRange([], ownerProject)).toEqual([]);
  });

  it('reports malformed dates as outside the range', () => {
    expect(snapshotsOutsideRange(['2026-02-29', 'nope'], ownerProject)).toEqual([
      '2026-02-29',
      'nope',
    ]);
  });

  it('does not mutate its input', () => {
    const dates = ['2030-01-01', '2026-08-24'];
    snapshotsOutsideRange(dates, ownerProject);
    expect(dates).toEqual(['2030-01-01', '2026-08-24']);
  });

  it('narrows to a short project', () => {
    const short: ProjectCalendar = { startDate: '2026-08-24', durationDays: 3 };
    expect(snapshotsOutsideRange(['2026-08-24', '2026-08-26', '2026-08-27'], short)).toEqual([
      '2026-08-27',
    ]);
  });
});
