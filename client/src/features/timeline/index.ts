/**
 * The timeline feature's public surface.
 *
 * The public-profile routes import `TimelineView` from here and render it inside their own
 * `ViewerProvider`; there is no second timeline implementation anywhere in the client.
 * `OwnerProgressBoundary` and the snapshot-value helpers are shared by the compare and chart
 * views, which is why they are exported rather than kept private to this folder.
 */

export { TimelineView } from './TimelineView';
export type { TimelineViewProps } from './TimelineView';

export { SnapshotCard } from './SnapshotCard';
export type { SnapshotCardProps } from './SnapshotCard';

export { OwnerProgressBoundary } from './OwnerProgressBoundary';
export type { OwnerProgressBoundaryProps } from './OwnerProgressBoundary';

export {
  METRIC_LABELS,
  deltaDirectionText,
  deltaValueText,
  filledMetrics,
} from './snapshotMetrics';

export { hasPhoto } from './photoEntries';
export type { PhotoSnapshot } from './photoEntries';

export { chartsPath, comparePath, snapshotDetailPath } from './paths';
