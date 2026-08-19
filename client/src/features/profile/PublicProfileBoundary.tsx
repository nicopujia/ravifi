/**
 * The public half of the viewer contract: one read, one `ViewerProvider`, one unavailable page
 * (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * Every `/u/:username` route renders inside this boundary, which is what lets the four public
 * views BE the owner's views. `usePublicProfile` returns the username, the project and the
 * complete newest-first snapshot list in one request, and they become a `Viewer` of kind
 * `'public'`; `TimelineView`, `SnapshotDetail`, `CompareView` and `ChartsView` then read exactly
 * the same context they read for the owner. There is no second component tree, and no view here
 * branches on who is looking.
 *
 * Two rules are load-bearing:
 *
 * 1. **Owner controls are structurally absent.** The public routes mount no owner container and
 *    pass no action slot, so there is nothing to hide with CSS and nothing to filter at render
 *    time. Account email, notification settings, privacy controls, project editing and every
 *    snapshot create/edit/import/export/delete action simply have no mount point on this page.
 * 2. **One generic unavailable result.** The server answers a private, missing, deleted or
 *    obsolete username with the same 404, and this boundary renders the same page for all of
 *    them. It never says which case it was, because the difference is exactly the private fact
 *    the uniform 404 exists to withhold.
 *
 * A transport or server failure is a different fact from "not available" and is stated as one,
 * with a retry — telling a visitor their friend's journal is gone because the network dropped
 * would be a lie.
 */

import type { ReactElement, ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { ProjectDto } from '@ravifi/shared';
import { Banner, Button, EmptyState, LinkButton } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { ApiError } from '../../lib/api';
import { messageForApiError } from '../../lib/messages';
import { usePublicProfile } from '../../lib/queries';
import { ViewerProvider } from '../../lib/viewer';
import { useNoIndexMeta } from './useNoIndexMeta';
import panel from '../../app/StatusPanel.module.css';
import styles from './PublicProfileBoundary.module.css';

/**
 * True for the one status the profile endpoint uses for every unavailable reason.
 *
 * Exported so the "a transport failure is not a verdict" rule is testable: only the uniform 404
 * produces the unavailable page, and every other failure keeps its own message and its retry.
 */
export function isProfileUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'not_found');
}

/**
 * The single unavailable page. Its wording is deliberately caseless: it describes the shape of
 * the feature rather than the state of any account, so a visitor cannot learn from it whether a
 * username exists, was renamed, went private or was deleted.
 */
function Unavailable(): ReactElement {
  return (
    <div className={panel.panel}>
      <EmptyState
        title="This journal is not available"
        action={
          <LinkButton to="/" variant="primary">
            About Ravifi
          </LinkButton>
        }
      >
        <p>
          There is nothing to read at this address. A Ravifi journal is readable only while its
          author is sharing it, and a shared link stops working as soon as they stop.
        </p>
        <p>Ravifi has no profile directory and no search, so there is nothing else to look up.</p>
      </EmptyState>
    </div>
  );
}

/** The load failed as a request, not as a verdict. Say so, and offer the one action that helps. */
function LoadProblem(props: { error: unknown; onRetry(): void }): ReactElement {
  return (
    <div className={styles.problem}>
      <Banner kind="error" title="Could not load this journal">
        <p>{messageForApiError(props.error)}</p>
      </Banner>
      <div className={styles.actions}>
        <Button variant="primary" onClick={props.onRetry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

/**
 * What this page is, in plain words, under whatever view is being read.
 *
 * The frame above already names the username and says the page is read only; this states the
 * project it belongs to and that Ravifi is the thing it was published with, with the one link a
 * visitor might want — the landing page. It is the only outbound destination on a public profile.
 */
function ProfileNote({
  username,
  project,
}: {
  username: string;
  project: ProjectDto;
}): ReactElement {
  return (
    <aside className={styles.note} aria-label="About this page">
      <p className={styles.noteProject}>{project.name}</p>
      <p>
        A Ravifi journal shared by {username}, published read only. It shows what its author chose
        to publish and nothing here can be changed.
      </p>
      <p>
        <Link to="/">What Ravifi is</Link>
      </p>
    </aside>
  );
}

export interface PublicProfileBoundaryProps {
  /** What is being waited for while the profile read is in flight. */
  label?: string;
  children: ReactNode;
}

export function PublicProfileBoundary({
  label = 'Loading this journal',
  children,
}: PublicProfileBoundaryProps): ReactElement {
  const { username = '' } = useParams();
  const profile = usePublicProfile(username);

  // Every branch of this route is noindex, including the unavailable one.
  useNoIndexMeta();

  // A route without a username cannot address a profile at all; it is the same non-result.
  if (username.trim() === '') return <Unavailable />;

  if (profile.isError) {
    if (isProfileUnavailable(profile.error)) return <Unavailable />;
    return (
      <LoadProblem
        error={profile.error}
        onRetry={() => {
          void profile.refetch();
        }}
      />
    );
  }

  if (profile.isPending) return <RouteFallback label={label} />;

  const { username: displayName, project, snapshots } = profile.data;

  return (
    <ViewerProvider viewer={{ kind: 'public', username: displayName, project, snapshots }}>
      <div className={styles.profile}>
        {children}
        <ProfileNote username={displayName} project={project} />
      </div>
    </ViewerProvider>
  );
}
