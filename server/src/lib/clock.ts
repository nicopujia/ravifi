/**
 * The production {@link Clock}. Every other module receives a `Clock`, never `Date` itself
 * (`architecture/05-server-runtime.md` § Injectable clock).
 */

import { DateTime } from 'luxon';
import type { DateString } from '@ravifi/shared';
import type { Clock } from '../types.js';

/** Canonical instant encoding of `architecture/02` § Canonical value encodings. */
export function toIsoInstant(date: Date): string {
  return date.toISOString();
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  nowIso(): string {
    return toIsoInstant(this.now());
  }

  /**
   * Today's calendar date in `timeZone`. luxon resolves the zone; an unknown zone would produce an
   * invalid `DateTime`, so it falls back to UTC rather than emitting `Invalid DateTime`.
   */
  today(timeZone: string): DateString {
    const local = DateTime.fromJSDate(this.now(), { zone: timeZone });
    const iso = local.isValid ? local.toISODate() : DateTime.fromJSDate(this.now(), { zone: 'utc' }).toISODate();
    return iso ?? '1970-01-01';
  }
}

export const systemClock: Clock = new SystemClock();
