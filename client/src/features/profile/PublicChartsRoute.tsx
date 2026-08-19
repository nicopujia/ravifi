/**
 * `/u/:username/charts` — the shared journal's automatic charts.
 *
 * The same five charts, built by `buildChartSeries` in `@ravifi/shared` from the same snapshots.
 * Charts carry no owner-only control, so this route differs from `/charts` by its data boundary
 * alone (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 */

import type { ReactElement } from 'react';
import { useParams } from 'react-router-dom';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { ChartsView } from '../charts';
import { PublicProfileBoundary } from './PublicProfileBoundary';

export default function PublicChartsRoute(): ReactElement {
  const { username = '' } = useParams();
  useDocumentTitle(username.trim() === '' ? 'Charts' : `Charts · ${username}`);

  return (
    <PublicProfileBoundary label="Loading these measurements">
      <ChartsView />
    </PublicProfileBoundary>
  );
}
