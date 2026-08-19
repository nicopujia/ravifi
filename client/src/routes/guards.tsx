/**
 * The three route guards (`architecture/06-client-architecture.md` § Route table).
 *
 * They are wrappers applied in the route table and never checks inside a feature component, which
 * is what makes "this view requires a verified account with an active project" readable from the
 * route table alone, and what stops a view from half-rendering while it decides.
 *
 *   RequireSession  -> /sign-in       a visitor with no session
 *   RequireVerified -> /verify-email  a signed-in account whose email is unconfirmed
 *   RequireProject  -> /setup         a verified account with no active project
 *
 * A guard reads only cached queries — `useSession` and `useProject` — so nesting all three costs
 * two requests for the whole app, not two per route. While a guard is waiting it renders the route
 * fallback; if the read fails it says so and offers a retry rather than redirecting, because
 * "the request failed" is not "you are signed out".
 */

import type { ReactElement, ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Banner, Button } from '../ui';
import { RouteFallback } from '../app/RouteFallback';
import { messageForApiError } from '../lib/messages';
import { useProject, useSession } from '../lib/queries';
import styles from '../app/StatusPanel.module.css';

export interface GuardProps {
  /** Guards are layout routes by default; a caller may also wrap children directly. */
  children?: ReactNode;
}

function guarded(children: ReactNode): ReactElement {
  return <>{children ?? <Outlet />}</>;
}

/** A failed read of the session or the project: stated, with the one action that can fix it. */
function LoadProblem(props: { title: string; error: unknown; onRetry(): void }): ReactElement {
  return (
    <div className={styles.panel}>
      <Banner kind="error" title={props.title}>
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

/** Everything behind a session. An anonymous visitor is sent to sign in, remembering where from. */
export function RequireSession({ children }: GuardProps): ReactElement {
  const location = useLocation();
  const session = useSession();

  if (session.isPending) return <RouteFallback label="Checking your session" />;
  if (session.isError) {
    return (
      <LoadProblem
        title="Could not check your session"
        error={session.error}
        onRetry={() => {
          void session.refetch();
        }}
      />
    );
  }

  if (session.data.account === null) {
    return (
      <Navigate
        to="/sign-in"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  return guarded(children);
}

/** Everything that writes data requires a confirmed email address. */
export function RequireVerified({ children }: GuardProps): ReactElement {
  const session = useSession();

  if (session.isPending) return <RouteFallback label="Checking your session" />;
  if (session.isError) {
    return (
      <LoadProblem
        title="Could not check your session"
        error={session.error}
        onRetry={() => {
          void session.refetch();
        }}
      />
    );
  }

  const account = session.data.account;
  if (account === null) return <Navigate to="/sign-in" replace />;
  if (!account.emailVerified) return <Navigate to="/verify-email" replace />;

  return guarded(children);
}

/**
 * Every progress view needs an active project, because a project is what gives a date its day
 * number. `useProject` reports "no project" as `null` rather than as an error, so this is a
 * redirect and not a failure.
 */
export function RequireProject({ children }: GuardProps): ReactElement {
  const project = useProject();

  if (project.isPending) return <RouteFallback label="Loading your project" />;
  if (project.isError) {
    return (
      <LoadProblem
        title="Could not load your project"
        error={project.error}
        onRetry={() => {
          void project.refetch();
        }}
      />
    );
  }

  if (project.data === null) return <Navigate to="/setup" replace />;

  return guarded(children);
}
