/**
 * The pure half of TimeField: everything about turning keystrokes into an `m:ss` string, with no
 * DOM and no React, so it can be reasoned about and tested directly.
 *
 * Design rules, in order of importance:
 *  1. The digits the user typed are the model. The colon is presentation and is re-derived on
 *     every keystroke, which is why typing `430` produces `4:30` without any cursor gymnastics.
 *  2. Backspace is never fought. Deleting the colon deletes the digit in front of it — the thing
 *     a user actually meant — instead of the mask instantly putting the colon back.
 *  3. Nothing is ever silently rewritten into a different time. `43` stays `43` and `4:99` stays
 *     `4:99`; the shared `runTime` codec is what decides those are wrong and says why.
 */

/** `59999` total seconds is the largest run the shared codec accepts, i.e. `999:59`. */
export const MAX_TIME_DIGITS = 5;

function isDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}

/** Counts the digits in a string. */
export function countDigits(input: string): number {
  let count = 0;
  for (const char of input) if (isDigit(char)) count += 1;
  return count;
}

/** Strips everything that is not a digit. */
export function onlyDigits(input: string): string {
  let digits = '';
  for (const char of input) if (isDigit(char)) digits += char;
  return digits;
}

/** Renders a digit stream as `m:ss`. One or two digits stay bare, so a half-typed value is never
 *  dressed up as a time that was not entered. */
export function formatTimeDigits(digits: string): string {
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, -2)}:${digits.slice(-2)}`;
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let index = 0;
  while (index < limit && a[index] === b[index]) index += 1;
  return index;
}

export interface TimeMaskResult {
  /** The value the input should now display. */
  value: string;
  /** Where the caret belongs in that value. */
  caret: number;
}

/** The offset in `formatted` that sits just after its `digitCount`-th digit. */
export function caretForDigits(formatted: string, digitCount: number): number {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index += 1) {
    if (isDigit(formatted[index] ?? '')) {
      seen += 1;
      if (seen === digitCount) return index + 1;
    }
  }
  return formatted.length;
}

/**
 * Masks one edit.
 *
 * @param previous the value before the edit
 * @param next     the raw value the browser produced
 * @param caret    the caret offset within `next`
 */
export function maskTimeInput(previous: string, next: string, caret: number): TimeMaskResult {
  const deleting = next.length < previous.length;
  let digits = onlyDigits(next);
  let caretDigits = countDigits(next.slice(0, Math.max(0, Math.min(caret, next.length))));

  if (deleting && digits.length === countDigits(previous) && digits.length > 0) {
    // Only a separator was removed. Take the digit in front of it as well.
    const removedAt = commonPrefixLength(previous, next);
    const digitsBefore = countDigits(previous.slice(0, removedAt));
    const dropIndex = Math.max(0, digitsBefore - 1);
    digits = digits.slice(0, dropIndex) + digits.slice(dropIndex + 1);
    caretDigits = dropIndex;
  }

  if (digits.length > MAX_TIME_DIGITS) digits = digits.slice(0, MAX_TIME_DIGITS);
  caretDigits = Math.max(0, Math.min(caretDigits, digits.length));

  const value = formatTimeDigits(digits);
  return { value, caret: caretForDigits(value, caretDigits) };
}
