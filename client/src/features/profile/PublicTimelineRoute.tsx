/**
 * `/u/:username` — a shared journal's timeline
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * It renders {@link TimelineView}: the same component, the same order (newest first, by calendar
 * date, from `sortNewestFirst`), the same cards with the same photos, project-day and
 * calendar-date labels and filled measurements the owner sees. A photo-less imported snapshot
 * shows the kit's clear no-photo state rather than being dropped from the list.
 *
 * No `actions` and no `emptyAction` are passed, so the owner's "New snapshot" control has no
 * mount point here at all.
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
