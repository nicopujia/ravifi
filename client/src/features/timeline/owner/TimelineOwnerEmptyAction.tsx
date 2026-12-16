/**
 * The owner-only control of an empty timeline: starting the first snapshot.
 *
 * It lives in `features/timeline/owner/` and is passed into `TimelineView` as a slot, so the
 * public profile renders the identical timeline with no structural path to an owner action
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * A timeline with photos carries no control of its own. The navigation is always on screen and its
 * one filled button already starts a snapshot, so a second one would only compete with the photos.
 */

import type { ReactElement } from 'react';
import { LinkButton } from '../../../ui';

export function TimelineOwnerEmptyAction(): ReactElement {
  return (
    <LinkButton to="/snapshots/new" variant="primary">
      Start the first snapshot
    </LinkButton>
  );
}
