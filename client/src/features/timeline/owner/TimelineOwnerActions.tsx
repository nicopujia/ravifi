/**
 * The owner-only controls of the timeline.
 *
 * They live in `features/timeline/owner/` and are passed into `TimelineView` as a slot, so the
 * public profile renders the identical timeline with no structural path to an owner action
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * There is exactly one control: starting a snapshot. It is easy to find and it is not a
 * promotional call to action (`functional/08-visual-design-and-theming.md` § Information
 * hierarchy).
 */

import type { ReactElement } from 'react';
import { LinkButton } from '../../../ui';

/** The header control of `/timeline`. */
export function TimelineOwnerActions(): ReactElement {
  return (
    <LinkButton to="/snapshots/new" variant="primary">
      New snapshot
    </LinkButton>
  );
}

/** The same destination offered by the empty state, worded for a journal with nothing in it. */
export function TimelineOwnerEmptyAction(): ReactElement {
  return (
    <LinkButton to="/snapshots/new" variant="primary">
      Start the first snapshot
    </LinkButton>
  );
}
