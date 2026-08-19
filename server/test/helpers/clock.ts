/**
 * `FixedClock` — the only clock a server test may use
 * (`architecture/13-testing-strategy.md` § Layer 2). Time never moves on its own, so token expiry,
 * session rolling and reminder scheduling are asserted rather than raced.
 */

import { DateTime } from 'luxon';
import type { DateString } from '@ravifi/shared';
import type { Clock } from '../../src/types.js';

export const DEFAULT_TEST_NOW = '2025-03-10T09:00:00.000Z';

export class FixedClock implements Clock {
  private current: Date;

  constructor(iso: string = DEFAULT_TEST_NOW) {
    this.current = new Date(iso);
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  nowIso(): string {
    return this.current.toISOString();
  }

  today(timeZone: string): DateString {
    const local = DateTime.fromJSDate(this.current, { zone: timeZone });
    return (local.isValid ? local.toISODate() : this.current.toISOString().slice(0, 10)) ?? '1970-01-01';
  }

  set(iso: string): void {
    this.current = new Date(iso);
  }

  advanceMs(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }

  advanceDays(days: number): void {
    this.advanceMs(days * 24 * 60 * 60 * 1000);
  }
}
