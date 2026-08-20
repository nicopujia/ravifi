/**
 * What each URL requires.
 *
 * The route table is the only place the guard chain of a view is decided, and it is plain data, so
 * the requirement of every URL can be asserted without a browser. `matchRoutes` walks the same
 * nesting the router walks at runtime, so a route that drifts under the wrong guard fails here.
 */

import { matchRoutes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { routes } from './index';
import { RequireProject, RequireSession, RequireVerified } from './guards';

type Guard = typeof RequireSession;

/** The guards a URL is rendered behind, outermost first. */
function guardsFor(pathname: string): Guard[] {
  const matches = matchRoutes(routes, pathname);
  expect(matches, pathname).not.toBeNull();
  const guards: Guard[] = [];
  for (const match of matches ?? []) {
    const element: unknown = match.route.element;
    if (
      typeof element === 'object' &&
      element !== null &&
      'type' in element &&
      (element.type === RequireSession ||
        element.type === RequireVerified ||
        element.type === RequireProject)
    ) {
      guards.push(element.type as Guard);
    }
  }
  return guards;
}

describe('route requirements', () => {
  it('lets a signed-in but unverified account sign out and delete itself', () => {
    // `functional/02` § Authentication provides sign-out and § Account deletion lets "an
    // authenticated user" delete their own account; § Registration and verification withholds
    // only the project, snapshots and photos. Registration signs the account in unverified, so
    // holding these two behind RequireVerified would leave the normal post-registration state
    // with no way off a shared device. Sign-out lives on the settings index; deletion lives at
    // /settings/account.
    expect(guardsFor('/settings')).toEqual([RequireSession]);
    expect(guardsFor('/settings/account')).toEqual([RequireSession]);
  });

  it('keeps everything that touches project data behind verification', () => {
    // Storing a project, snapshots or photos needs a verified email.
    for (const path of ['/setup', '/settings/profile', '/settings/portability']) {
      expect(guardsFor(path), path).toEqual([RequireSession, RequireVerified]);
    }
    for (const path of [
      '/timeline',
      '/snapshots/new',
      '/snapshots/2026-01-05',
      '/snapshots/2026-01-05/edit',
      '/compare',
      '/charts',
      '/settings/project',
      '/settings/reminders',
    ]) {
      expect(guardsFor(path), path).toEqual([RequireSession, RequireVerified, RequireProject]);
    }
  });

  it('guards nothing a signed-out visitor is meant to reach', () => {
    for (const path of [
      '/',
      '/sign-in',
      '/create-account',
      '/verify-email',
      '/forgot-password',
      '/reset-password',
      '/docs/install',
      '/docs/csv-format',
      '/docs/data-retention',
      '/u/ada',
      '/u/ada/day/2026-01-05',
      '/u/ada/compare',
      '/u/ada/charts',
    ]) {
      expect(guardsFor(path), path).toEqual([]);
    }
  });
});
