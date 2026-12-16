/**
 * Formatting for the one timestamp settings shows: when an import preview expires.
 *
 * It is an instant, not a calendar day. Calendar-day formatting — every date attached to a
 * snapshot — belongs to `lib/format.ts` and its shared day arithmetic, and nothing here touches
 * that.
 */

let instantFormatter: Intl.DateTimeFormat | null = null;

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
