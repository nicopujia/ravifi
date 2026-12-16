/**
 * `/u/:username` — a shared journal's timeline
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * It renders {@link TimelineView}: the same component, the same order (newest first, by calendar
 * date, from `sortNewestFirst`), the same cards with the same photos and calendar-date labels the
 * owner sees. An imported snapshot without a photo is listed under the charts instead.
 *
 * No `emptyAction` is passed, so the owner's "start the first snapshot" control has no mount point
 * here at all.
 */

import type { ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { TimelineView } from '../timeline';
import { PublicProfileBoundary } from './PublicProfileBoundary';

export default function PublicTimelineRoute(): ReactElement {
  const { username = '' } = useParams();
  useDocumentTitle(username.trim() === '' ? 'Journal' : `Timeline · ${username}`);

  return (
    <PublicProfileBoundary label="Loading this timeline">
      <TimelineView />
    </PublicProfileBoundary>
  );
}
