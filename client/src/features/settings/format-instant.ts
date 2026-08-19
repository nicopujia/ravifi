/**
 * Formatting for the two timestamps settings shows: when an installation registered, and when an
 * import preview expires.
 *
 * These are instants, not calendar days. Calendar-day formatting — every date attached to a
 * snapshot, a project or a reminder — belongs to `lib/format.ts` and its shared day arithmetic,
 * and nothing here touches that.
 */

let instantFormatter: Intl.DateTimeFormat | null = null;
let dayFormatter: Intl.DateTimeFormat | null = null;

/** `12 Sept 2026, 09:41` in the viewer's locale and the device's own zone. */
export function formatInstant(iso: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  instantFormatter ??= new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return instantFormatter.format(value);
}

/** `12 Sept 2026` — the day part of an instant, for "added on". */
export function formatInstantDay(iso: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  dayFormatter ??= new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  return dayFormatter.format(value);
}
