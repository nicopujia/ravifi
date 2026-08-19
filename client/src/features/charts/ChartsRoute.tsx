/**
 * `/charts` — the owner's charts view.
 *
 * Composition only. Charts carry no owner-only control, so the public route differs from this one
 * by its data boundary alone.
 */

import type { ReactElement } from 'react';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { ChartsView } from './ChartsView';

export default function ChartsRoute(): ReactElement {
  useDocumentTitle('Charts');

  return (
    <OwnerProgressBoundary label="Loading your measurements">
      <ChartsView />
    </OwnerProgressBoundary>
  );
}
