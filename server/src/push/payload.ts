/**
 * The wire shape of a milestone notification (`architecture/09-reminders-and-push.md`
 * § Dispatch loop).
 *
 * It lives beside the transport because it is protocol payload rather than domain state: the
 * service worker of `architecture/09` § Service worker reads exactly these fields, so the shape is
 * fixed once here and never assembled inline at a call site.
 */

import type { DateString } from '@ravifi/shared';

/** TTL of a milestone push: the same twelve hours that bound the no-catch-up window. */
export const MILESTONE_PUSH_TTL_SECONDS = 12 * 60 * 60;

export interface MilestoneNotificationPayload {
  type: 'milestone';
  milestoneDay: number;
  targetDate: DateString;
  /** Deep link into the snapshot flow for the milestone date. */
  url: string;
  /**
   * Notification tag. One tag per milestone day, so a re-delivery by the push service replaces
   * the visible notification instead of stacking a second one.
   */
  tag: string;
}

export function milestoneTag(milestoneDay: number): string {
  return `ravifi-milestone-${String(milestoneDay)}`;
}

/**
 * The notification never carries snapshot state: the dispatcher cannot see whether the date has a
 * snapshot, and the client resolves `url` against its own cache
 * (`functional/05-reminders.md` § Snapshot-independent ritual).
 */
export function buildMilestonePayload(
  milestoneDay: number,
  targetDate: DateString,
): MilestoneNotificationPayload {
  return {
    type: 'milestone',
    milestoneDay,
    targetDate,
    url: `/snapshots/new?date=${targetDate}`,
    tag: milestoneTag(milestoneDay),
  };
}
