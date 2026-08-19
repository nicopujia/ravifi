/**
 * The snapshot feature's public surface.
 *
 * `SnapshotDetail` is the reading view of one snapshot and is rendered by the owner route and by
 * the public-profile route alike; it reads the viewer context and takes its owner actions as a
 * node, so there is no second detail implementation anywhere in the client.
 */

export { SnapshotDetail } from './SnapshotDetail';
export type { SnapshotDetailProps } from './SnapshotDetail';

export { SnapshotHeader } from './SnapshotHeader';
export type { SnapshotHeaderProps } from './SnapshotHeader';

export { snapshotForDate } from './form-state';
