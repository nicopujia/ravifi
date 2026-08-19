/**
 * `/u/:username/compare` — the shared journal's side-by-side comparison.
 *
 * The comparison is public in full, selectors and deltas included
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content), so this route renders
 * {@link CompareView} unchanged. Comparison has no owner-only control anywhere in it, which is
 * why this route and `/compare` differ by nothing but their data boundary.
 */

import type { ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { CompareView } from '../compare';
import { PublicProfileBoundary } from './PublicProfileBoundary';

export default function PublicCompareRoute(): ReactElement {
  const { username = '' } = useParams();
  useDocumentTitle(username.trim() === '' ? 'Compare' : `Compare · ${username}`);

  return (
    <PublicProfileBoundary label="Loading these snapshots">
      <CompareView />
    </PublicProfileBoundary>
  );
}
