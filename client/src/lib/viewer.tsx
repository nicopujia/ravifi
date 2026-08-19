/**
 * The viewer context that lets timeline, detail, compare and charts be written once
 * (`architecture/06-client-architecture.md` § Reused view components).
 *
 * A public profile is the same product with a different capability, not a second implementation:
 * the views read the project and snapshots from here and never ask who is looking. Owner-only
 * actions live in owner-scoped containers, so a public route cannot mount them by accident
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 */

import { createContext, useContext } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { ProjectDto, SnapshotDto } from '@ravifi/shared';

export type Viewer =
  | { kind: 'owner'; project: ProjectDto; snapshots: SnapshotDto[] }
  | { kind: 'public'; username: string; project: ProjectDto; snapshots: SnapshotDto[] };

const ViewerContext = createContext<Viewer | null>(null);

export function ViewerProvider(props: { viewer: Viewer; children: ReactNode }): ReactElement {
  return <ViewerContext value={props.viewer}>{props.children}</ViewerContext>;
}

export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (viewer === null) {
    throw new Error('useViewer must be used inside <ViewerProvider>.');
  }
  return viewer;
}

/** True only for the owner's own routes; the one gate an owner-only action is allowed to use. */
export function useIsOwner(): boolean {
  return useViewer().kind === 'owner';
}

/** The username a public route was opened with, or `null` on an owner route. */
export function useViewerUsername(): string | null {
  const viewer = useViewer();
  return viewer.kind === 'public' ? viewer.username : null;
}
