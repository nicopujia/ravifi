import { describe, expect, it } from 'vitest';

import {
  addDecimal,
  compareDecimal,
  formatRunTime,
  formatSignedDecimal,
  formatSignedDuration,
  formatSignedInteger,
  formatWeightWithUnit,
  isCanonicalWeight,
  reps,
  runTime,
  subtractDecimal,
  weightKg,
  type FieldIssueCode,
} from './index.js';

function expectOk<T>(result: { ok: true; value: T } | { ok: false; code: FieldIssueCode }): T {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
  return result.value;
}

function expectFail(
  result: { ok: true; value: unknown } | { ok: false; code: FieldIssueCode },
): FieldIssueCode {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error(`expected failure, got ${JSON.stringify(result.value)}`);
  return result.code;
}

describe('weightKg.parse', () => {
  it('accepts canonical positive decimals', () => {
    expect(expectOk(weightKg.parse('82'))).toBe('82');
    expect(expectOk(weightKg.parse('82.4'))).toBe('82.4');
    expect(expectOk(weightKg.parse('7.25'))).toBe('7.25');
    expect(expectOk(weightKg.parse('0.5'))).toBe('0.5');
    expect(expectOk(weightKg.parse('0.001'))).toBe('0.001');
    expect(expectOk(weightKg.parse('2000'))).toBe('2000');
  });

  it('trims surrounding whitespace', () => {
    expect(expectOk(weightKg.parse('  82.4\n'))).toBe('82.4');
  });

  it('canonicalises trailing fraction zeros', () => {
    expect(expectOk(weightKg.parse('82.40'))).toBe('82.4');
    expect(expectOk(weightKg.parse('82.400'))).toBe('82.4');
    expect(expectOk(weightKg.parse('1.2340'))).toBe('1.234');
    expect(expectOk(weightKg.parse('82.000'))).toBe('82');
  });

  it('rejects malformed text', () => {
    for (const input of ['', '   ', '+1', '-1', '1e3', '1,5', '.5', '5.', '007', '0.5.1', 'abc', '8 2']) {
      expect(expectFail(weightKg.parse(input))).toBe('weight_invalid_format');
    }
  });

  it('rejects zero and zero-valued fractions', () => {
    expect(expectFail(weightKg.parse('0'))).toBe('weight_not_positive');
    expect(expectFail(weightKg.parse('0.0'))).toBe('weight_not_positive');
    expect(expectFail(weightKg.parse('0.000'))).toBe('weight_not_positive');
  });

  it('rejects more than three fraction digits', () => {
    expect(expectFail(weightKg.parse('1.2345'))).toBe('weight_too_precise');
    expect(expectFail(weightKg.parse('82.0001'))).toBe('weight_too_precise');
  });

  it('rejects values above the maximum', () => {
    expect(expectFail(weightKg.parse('2000.001'))).toBe('weight_too_large');
    expect(expectFail(weightKg.parse('2001'))).toBe('weight_too_large');
  });
});

describe('weightKg.serialize / format', () => {
  it('emits canonical text', () => {
    expect(weightKg.serialize('82.4')).toBe('82.4');
    expect(weightKg.serialize('82.40')).toBe('82.4');
    expect(weightKg.format('82.400')).toBe('82.4');
    expect(weightKg.format('82')).toBe('82');
  });

  it('round-trips parse -> serialize -> parse', () => {
    for (const input of ['82.40', '0.5', '7.25', '2000', '100.100']) {
      const first = expectOk(weightKg.parse(input));
      const serialized = weightKg.serialize(first);
      expect(serialized).toBe(first);
      expect(expectOk(weightKg.parse(serialized))).toBe(first);
    }
  });
});

describe('isCanonicalWeight', () => {
  it('accepts stored-ready values', () => {
    expect(isCanonicalWeight('82.4')).toBe(true);
    expect(isCanonicalWeight('0.5')).toBe(true);
    expect(isCanonicalWeight('2000')).toBe(true);
  });

  it('rejects non-canonical or out-of-domain values', () => {
    expect(isCanonicalWeight('82.40')).toBe(false);
    expect(isCanonicalWeight(' 82.4')).toBe(false);
    expect(isCanonicalWeight('082.4')).toBe(false);
    expect(isCanonicalWeight('0')).toBe(false);
    expect(isCanonicalWeight('-1.5')).toBe(false);
    expect(isCanonicalWeight('2000.5')).toBe(false);
    expect(isCanonicalWeight('1.2345')).toBe(false);
    expect(isCanonicalWeight('')).toBe(false);
  });
});

describe('decimal arithmetic', () => {
  it('subtracts exactly across differing fraction lengths', () => {
    expect(subtractDecimal('82.4', '82.35')).toBe('0.05');
    expect(subtractDecimal('70', '82.4')).toBe('-12.4');
    expect(subtractDecimal('82.4', '82.4')).toBe('0');
    expect(subtractDecimal('0.3', '0.1')).toBe('0.2');
    expect(subtractDecimal('1', '0.999')).toBe('0.001');
  });

  it('adds exactly across differing fraction lengths', () => {
    expect(addDecimal('0.1', '0.2')).toBe('0.3');
    expect(addDecimal('82.4', '0.05')).toBe('82.45');
    expect(addDecimal('1.005', '2')).toBe('3.005');
    expect(addDecimal('-12.4', '12.4')).toBe('0');
    expect(addDecimal('-12.4', '2.4')).toBe('-10');
  });

  it('does not drift over a long chain of additions', () => {
    let total = '0';
    for (let index = 0; index < 10; index += 1) total = addDecimal(total, '0.1');
    expect(total).toBe('1');

    let cents = '0';
    for (let index = 0; index < 100; index += 1) cents = addDecimal(cents, '0.07');
    expect(cents).toBe('7');
  });

  it('handles values far beyond float precision', () => {
    expect(addDecimal('9007199254740993', '1')).toBe('9007199254740994');
    expect(subtractDecimal('0.000000000000000001', '0.000000000000000002')).toBe(
      '-0.000000000000000001',
    );
  });

  it('compares numerically, not lexicographically', () => {
    expect(compareDecimal('82.4', '82.35')).toBe(1);
    expect(compareDecimal('9', '10')).toBe(-1);
    expect(compareDecimal('82.40', '82.4')).toBe(0);
    expect(compareDecimal('0', '0.0')).toBe(0);
    expect(compareDecimal('-1', '0')).toBe(-1);
    expect(compareDecimal('-2.5', '-2.50')).toBe(0);
  });

  it('throws on text that is not decimal', () => {
    expect(() => addDecimal('x', '1')).toThrow();
    expect(() => subtractDecimal('1', '')).toThrow();
    expect(() => compareDecimal('1', '1e3')).toThrow();
  });
});

describe('reps', () => {
  it('accepts nonnegative integers including a tested zero', () => {
    expect(expectOk(reps.parse('0'))).toBe(0);
    expect(expectOk(reps.parse('12'))).toBe(12);
    expect(expectOk(reps.parse(' 12 '))).toBe(12);
    expect(expectOk(reps.parse('10000'))).toBe(10000);
  });

  it('rejects negatives', () => {
    expect(expectFail(reps.parse('-1'))).toBe('reps_negative');
    expect(expectFail(reps.parse('-12'))).toBe('reps_negative');
  });

  it('rejects malformed text', () => {
    for (const input of ['1.5', '', '  ', 'x', '07', '+1', '1e3', '1 2']) {
      expect(expectFail(reps.parse(input))).toBe('reps_invalid_format');
    }
  });

  it('rejects counts above the maximum', () => {
    expect(expectFail(reps.parse('10001'))).toBe('reps_too_large');
  });

  it('round-trips parse -> serialize -> parse', () => {
    for (const input of ['0', '7', '10000']) {
      const value = expectOk(reps.parse(input));
      expect(reps.serialize(value)).toBe(input);
      expect(expectOk(reps.parse(reps.serialize(value)))).toBe(value);
    }
    expect(reps.format(0)).toBe('0');
  });
});

describe('runTime', () => {
  it('accepts m:ss values', () => {
    expect(expectOk(runTime.parse('4:30'))).toBe(270);
    expect(expectOk(runTime.parse('12:05'))).toBe(725);
    expect(expectOk(runTime.parse('0:59'))).toBe(59);
    expect(expectOk(runTime.parse('100:00'))).toBe(6000);
    expect(expectOk(runTime.parse(' 4:30 '))).toBe(270);
  });

  it('rejects malformed text', () => {
    for (const input of ['4:5', '4', '4:30:00', ':30', '-1:00', '', '4:', '4;30', '4:300', 'm:ss']) {
      expect(expectFail(runTime.parse(input))).toBe('run_invalid_format');
    }
  });

  it('rejects out-of-range seconds', () => {
    expect(expectFail(runTime.parse('4:60'))).toBe('run_seconds_out_of_range');
    expect(expectFail(runTime.parse('4:99'))).toBe('run_seconds_out_of_range');
  });

  it('rejects zero total time', () => {
    expect(expectFail(runTime.parse('0:00'))).toBe('run_not_positive');
  });

  it('rejects totals above the maximum', () => {
    expect(expectOk(runTime.parse('999:59'))).toBe(59999);
    expect(expectFail(runTime.parse('1000:00'))).toBe('run_too_large');
  });

  it('serializes without minute padding', () => {
    expect(runTime.serialize(270)).toBe('4:30');
    expect(runTime.serialize(59)).toBe('0:59');
    expect(runTime.serialize(3600)).toBe('60:00');
    expect(runTime.format(725)).toBe('12:05');
    expect(formatRunTime(725)).toBe('12:05');
  });

  it('round-trips parse -> serialize -> parse', () => {
    for (const seconds of [1, 59, 60, 270, 725, 3600, 59999]) {
      const text = runTime.serialize(seconds);
      expect(expectOk(runTime.parse(text))).toBe(seconds);
    }
  });
});

describe('signed formatters', () => {
  it('formats decimal deltas', () => {
    expect(formatSignedDecimal('-12.4')).toBe('-12.4');
    expect(formatSignedDecimal('1.4')).toBe('+1.4');
    expect(formatSignedDecimal('0')).toBe('0');
    expect(formatSignedDecimal('0.00')).toBe('0');
    expect(formatSignedDecimal('1.40')).toBe('+1.4');
    expect(formatSignedDecimal(subtractDecimal('70', '82.4'))).toBe('-12.4');
  });

  it('formats integer deltas', () => {
    expect(formatSignedInteger(3)).toBe('+3');
    expect(formatSignedInteger(-2)).toBe('-2');
    expect(formatSignedInteger(0)).toBe('0');
  });

  it('formats duration deltas', () => {
    expect(formatSignedDuration(-12)).toBe('-0:12');
    expect(formatSignedDuration(65)).toBe('+1:05');
    expect(formatSignedDuration(0)).toBe('0:00');
    expect(formatSignedDuration(-3600)).toBe('-60:00');
  });

  it('formats weight with its unit', () => {
    expect(formatWeightWithUnit('82.4')).toBe('82.4 kg');
    expect(formatWeightWithUnit('82.40')).toBe('82.4 kg');
  });
});
