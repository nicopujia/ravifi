/**
 * `/compare` — the owner's comparison view.
 *
 * Composition only: the owner data boundary and the shared view. Comparison has no owner-only
 * control at all, which is why this route and the public one differ by nothing but their boundary.
 */

import type { ReactElement } from 'react';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { OwnerProgressBoundary } from '../timeline/OwnerProgressBoundary';
import { CompareView } from './CompareView';

export default function CompareRoute(): ReactElement {
  useDocumentTitle('Compare');

  return (
    <OwnerProgressBoundary label="Loading your snapshots">
      <CompareView />
    </OwnerProgressBoundary>
  );
}
