/**
 * Per-field metric codecs and formatters.
 *
 * Every layer (form, API, CSV, charts) parses and renders metric values
 * through this module, so accept/reject and display never diverge.
 * See `architecture/03-shared-domain-core.md` § metrics/,
 * `functional/03-snapshots.md` § Numeric input and validation and
 * `functional/07-import-export.md` § Serialization rules.
 *
 * "Not tested" is `null` at every boundary; a tested zero is the number `0`.
 * Codecs only translate between text and value, they never invent a value.
 */

import {
  addDecimal,
  canonicalizeDecimal,
  compareDecimal,
  fractionDigits,
  isCanonicalDecimal,
  subtractDecimal,
} from './decimal.js';

export { addDecimal, compareDecimal, subtractDecimal };

/** Stable field issue codes shared by the API envelope, the CSV importer and client messages. */
export type FieldIssueCode =
  | 'weight_invalid_format'
  | 'weight_not_positive'
  | 'weight_too_large'
  | 'weight_too_precise'
  | 'reps_invalid_format'
  | 'reps_negative'
  | 'reps_too_large'
  | 'run_invalid_format'
  | 'run_seconds_out_of_range'
  | 'run_not_positive'
  | 'run_too_large'
  | 'date_invalid_format'
  | 'date_outside_project';

export type ParseOk<T> = { ok: true; value: T };
export type ParseFail = { ok: false; code: FieldIssueCode };
export type ParseResult<T> = ParseOk<T> | ParseFail;

export interface Codec<T> {
  /** Parses user or CSV input into the canonical value. */
  parse(input: string): ParseResult<T>;
  /** Canonical storage/CSV form. */
  serialize(value: T): string;
  /** Display form (no unit; units are added by the `format*WithUnit` helpers). */
  format(value: T): string;
}

function ok<T>(value: T): ParseOk<T> {
  return { ok: true, value };
}

function fail(code: FieldIssueCode): ParseFail {
  return { ok: false, code };
}

// ---------------------------------------------------------------------------
// weight (canonical positive decimal TEXT, kilograms)
// ---------------------------------------------------------------------------

/** Accepted input shape: no sign, no exponent, at least one integer digit, no leading zeros. */
const WEIGHT_INPUT = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const WEIGHT_MAX = '2000';
const WEIGHT_MAX_FRACTION_DIGITS = 3;

function parseWeight(input: string): ParseResult<string> {
  const trimmed = input.trim();
  if (!WEIGHT_INPUT.test(trimmed)) return fail('weight_invalid_format');
  const canonical = canonicalizeDecimal(trimmed);
  if (canonical === null) return fail('weight_invalid_format');
  if (canonical === '0') return fail('weight_not_positive');
  if (fractionDigits(canonical) > WEIGHT_MAX_FRACTION_DIGITS) return fail('weight_too_precise');
  if (compareDecimal(canonical, WEIGHT_MAX) > 0) return fail('weight_too_large');
  return ok(canonical);
}

/**
 * Weight in kilograms as canonical decimal text: `'82.4'`, `'7.25'`, `'0.5'`.
 * Strictly greater than zero, at most 2000, at most three fraction digits.
 */
export const weightKg: Codec<string> = {
  parse: parseWeight,
  serialize: (value) => canonicalizeDecimal(value) ?? value,
  format: (value) => canonicalizeDecimal(value) ?? value,
};

/** True when the text is a stored-ready canonical weight (already trimmed and normalised). */
export function isCanonicalWeight(value: string): boolean {
  if (!isCanonicalDecimal(value)) return false;
  const result = parseWeight(value);
  return result.ok && result.value === value;
}

// ---------------------------------------------------------------------------
// reps (nonnegative integer; 0 is a tested zero, never "absent")
// ---------------------------------------------------------------------------

const REPS_INPUT = /^(?:0|[1-9]\d*)$/;
const REPS_NEGATIVE_INPUT = /^-(?:0|[1-9]\d*)$/;
const REPS_MAX = 10000;

function parseReps(input: string): ParseResult<number> {
  const trimmed = input.trim();
  if (REPS_NEGATIVE_INPUT.test(trimmed)) return fail('reps_negative');
  if (!REPS_INPUT.test(trimmed)) return fail('reps_invalid_format');
  const value = Number(trimmed);
  if (value > REPS_MAX) return fail('reps_too_large');
  return ok(value);
}

/** Repetition counts: integers 0..10000 inclusive. */
export const reps: Codec<number> = {
  parse: parseReps,
  serialize: (value) => String(value),
  format: (value) => String(value),
};

// ---------------------------------------------------------------------------
// run time (1 km time trial, integer total seconds > 0, rendered as m:ss)
// ---------------------------------------------------------------------------

const RUN_INPUT = /^(\d+):(\d{2})$/;
const RUN_MAX_SECONDS = 59999;

function parseRunTime(input: string): ParseResult<number> {
  const match = RUN_INPUT.exec(input.trim());
  if (match === null) return fail('run_invalid_format');
  const minutes = Number(match[1] ?? '');
  const seconds = Number(match[2] ?? '');
  if (seconds > 59) return fail('run_seconds_out_of_range');
  const total = minutes * 60 + seconds;
  if (total <= 0) return fail('run_not_positive');
  if (total > RUN_MAX_SECONDS) return fail('run_too_large');
  return ok(total);
}

/** Renders whole seconds as `m:ss` with no minute zero padding: `270` -> `'4:30'`. */
export function formatRunTime(seconds: number): string {
  const whole = Math.trunc(seconds);
  const magnitude = Math.abs(whole);
  const body = `${Math.floor(magnitude / 60)}:${String(magnitude % 60).padStart(2, '0')}`;
  return whole < 0 ? `-${body}` : body;
}

/** 1 km run time: total seconds 1..59999, parsed from and rendered as `m:ss`. */
export const runTime: Codec<number> = {
  parse: parseRunTime,
  serialize: formatRunTime,
  format: formatRunTime,
};

// ---------------------------------------------------------------------------
// display helpers
// ---------------------------------------------------------------------------

/** Signed weight delta: `'+1.4'`, `'-0.5'`, `'0'`. */
export function formatSignedDecimal(delta: string): string {
  const canonical = canonicalizeDecimal(delta) ?? delta;
  if (canonical === '0') return '0';
  if (canonical.startsWith('-')) return canonical;
  return `+${canonical}`;
}

/** Signed rep delta: `'+3'`, `'-2'`, `'0'`. */
export function formatSignedInteger(delta: number): string {
  const whole = Math.trunc(delta);
  if (whole === 0) return '0';
  return whole > 0 ? `+${whole}` : String(whole);
}

/** Signed run-time delta as a duration: `'-0:12'`, `'+1:05'`, `'0:00'`. */
export function formatSignedDuration(deltaSeconds: number): string {
  const whole = Math.trunc(deltaSeconds);
  if (whole === 0) return '0:00';
  const body = formatRunTime(Math.abs(whole));
  return whole > 0 ? `+${body}` : `-${body}`;
}

/** Weight with its unit for display: `'82.4 kg'`. */
export function formatWeightWithUnit(value: string): string {
  return `${weightKg.format(value)} kg`;
}
