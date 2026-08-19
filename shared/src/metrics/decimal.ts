/**
 * Exact decimal arithmetic over canonical decimal TEXT.
 *
 * Weight is stored, transported and compared as text (see
 * `architecture/02-data-model.md` § Canonical value encodings), so every
 * operation here scales both operands to integers by the larger fraction
 * length and works in BigInt. No `Number`, no `parseFloat`: binary floats
 * would break the round-trip guarantee of `functional/07-import-export.md`.
 */

/** Tolerant input shape: optional sign, at least one integer digit, optional fraction. */
const DECIMAL_TEXT = /^-?\d+(?:\.\d+)?$/;

/** Canonical shape: no sign on zero, no leading integer zeros, no trailing fraction zeros. */
const CANONICAL_DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/;

export interface DecimalParts {
  negative: boolean;
  int: string;
  frac: string;
}

function stripLeadingZeros(digits: string): string {
  const trimmed = digits.replace(/^0+/, '');
  return trimmed.length > 0 ? trimmed : '0';
}

function stripTrailingZeros(digits: string): string {
  return digits.replace(/0+$/, '');
}

/** Splits tolerant decimal text into its parts, or `null` when the text is not decimal. */
export function splitDecimal(value: string): DecimalParts | null {
  if (!DECIMAL_TEXT.test(value)) return null;
  const negative = value.startsWith('-');
  const body = negative ? value.slice(1) : value;
  const dot = body.indexOf('.');
  const int = dot === -1 ? body : body.slice(0, dot);
  const frac = dot === -1 ? '' : body.slice(dot + 1);
  return { negative, int, frac };
}

/** True when the text is already in canonical decimal form (`'0'`, `'82.4'`, `'-12.4'`). */
export function isCanonicalDecimal(value: string): boolean {
  return value !== '-0' && CANONICAL_DECIMAL.test(value);
}

/** Canonicalises tolerant decimal text (`'082.40'` -> `'82.4'`), or `null` when not decimal. */
export function canonicalizeDecimal(value: string): string | null {
  const parts = splitDecimal(value);
  if (parts === null) return null;
  const int = stripLeadingZeros(parts.int);
  const frac = stripTrailingZeros(parts.frac);
  const magnitude = frac.length > 0 ? `${int}.${frac}` : int;
  if (magnitude === '0') return '0';
  return parts.negative ? `-${magnitude}` : magnitude;
}

/** Significant fraction digit count of decimal text (`'1.230'` -> 2). */
export function fractionDigits(value: string): number {
  const parts = requireDecimal(value);
  return stripTrailingZeros(parts.frac).length;
}

function requireDecimal(value: string): DecimalParts {
  const parts = splitDecimal(value);
  if (parts === null) throw new Error(`invalid decimal text: ${JSON.stringify(value)}`);
  return parts;
}

function toScaled(parts: DecimalParts, scale: number): bigint {
  const digits = `${parts.int}${parts.frac.padEnd(scale, '0')}`;
  const magnitude = BigInt(digits);
  return parts.negative ? -magnitude : magnitude;
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
  const int = digits.slice(0, digits.length - scale);
  const frac = stripTrailingZeros(digits.slice(digits.length - scale));
  const magnitude = frac.length > 0 ? `${int}.${frac}` : int;
  if (magnitude === '0') return '0';
  return negative ? `-${magnitude}` : magnitude;
}

function align(a: string, b: string): { left: bigint; right: bigint; scale: number } {
  const partsA = requireDecimal(a);
  const partsB = requireDecimal(b);
  const scale = Math.max(partsA.frac.length, partsB.frac.length);
  return { left: toScaled(partsA, scale), right: toScaled(partsB, scale), scale };
}

/** Exact sum of two decimal texts, returned in canonical form. */
export function addDecimal(a: string, b: string): string {
  const { left, right, scale } = align(a, b);
  return fromScaled(left + right, scale);
}

/** Exact difference `a - b`, returned in canonical form (may be negative). */
export function subtractDecimal(a: string, b: string): string {
  const { left, right, scale } = align(a, b);
  return fromScaled(left - right, scale);
}

/** Numeric ordering of two decimal texts: -1, 0 or 1. */
export function compareDecimal(a: string, b: string): number {
  const { left, right } = align(a, b);
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
