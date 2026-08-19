/**
 * `/timeline` — the authenticated home (`functional/04-progress-views.md` § Timeline home).
 *
 * The route is only a composition: the owner data boundary, the shared timeline, and the
 * owner-scoped controls handed to it as slots.
 */

import type { ReactElement } from 'react';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { OwnerProgressBoundary } from './OwnerProgressBoundary';
import { TimelineView } from './TimelineView';
import { TimelineOwnerActions, TimelineOwnerEmptyAction } from './owner/TimelineOwnerActions';

export default function TimelineRoute(): ReactElement {
  useDocumentTitle('Timeline');

  return (
    <OwnerProgressBoundary label="Loading your timeline">
      <TimelineView actions={<TimelineOwnerActions />} emptyAction={<TimelineOwnerEmptyAction />} />
    </OwnerProgressBoundary>
  );
}
