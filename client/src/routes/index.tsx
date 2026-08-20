/**
 * The route table — the whole URL surface of Ravifi in one place
 * (`architecture/06-client-architecture.md` § Route table).
 *
 * Two things are decided here and nowhere else:
 *
 * 1. **Which frame a route is rendered in.** `PlainShell` for the landing page, the documentation
 *    and the auth flow; `AppShell` for the signed-in app; `PublicShell` for a public profile.
 * 2. **What a route requires.** The guards are nested layout routes, so the requirement of every
 *    view is readable from this file: session, then a verified email, then an active project.
 *    Sign-out and account deletion stop at the first step: they belong to anyone who is signed in.
 *
 * Every view is loaded lazily, which is what keeps the landing page, the docs pages and the public
 * profile from carrying the signed-in app's code. The frames provide the Suspense boundary.
 *
 * URLs are user-visible and permanent: snapshots are addressed by date (unique within a project;
 * route components resolve the API's id from the cached list), and public profiles live under
 * `/u/`, which keeps the username namespace disjoint from app routes forever.
 */

import { lazy } from 'react';
import type { ReactElement } from 'react';
import { Outlet, ScrollRestoration, createBrowserRouter } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import { AppShell, PlainShell, PublicShell } from '../app/AppShell';
import { RouteErrorBoundary } from '../app/ErrorBoundary';
import { RequireProject, RequireSession, RequireVerified } from './guards';
import NotFoundRoute from './NotFoundRoute';

/* -- public ---------------------------------------------------------------------------------- */
const LandingRoute = lazy(() => import('../features/landing/LandingRoute'));
const InstallDoc = lazy(() => import('../content/InstallDoc'));
const DataRetentionDoc = lazy(() => import('../content/DataRetentionDoc'));
const CsvFormatRoute = lazy(() => import('../features/docs/CsvFormatRoute'));

/* -- auth ------------------------------------------------------------------------------------ */
const SignInRoute = lazy(() => import('../features/auth/SignInRoute'));
const CreateAccountRoute = lazy(() => import('../features/auth/CreateAccountRoute'));
const VerifyEmailRoute = lazy(() => import('../features/auth/VerifyEmailRoute'));
const ForgotPasswordRoute = lazy(() => import('../features/auth/ForgotPasswordRoute'));
const ResetPasswordRoute = lazy(() => import('../features/auth/ResetPasswordRoute'));

/* -- the app --------------------------------------------------------------------------------- */
const SetupRoute = lazy(() => import('../features/project/SetupRoute'));
const TimelineRoute = lazy(() => import('../features/timeline/TimelineRoute'));
const NewSnapshotRoute = lazy(() => import('../features/snapshot/NewSnapshotRoute'));
const SnapshotDetailRoute = lazy(() => import('../features/snapshot/SnapshotDetailRoute'));
const EditSnapshotRoute = lazy(() => import('../features/snapshot/EditSnapshotRoute'));
const CompareRoute = lazy(() => import('../features/compare/CompareRoute'));
const ChartsRoute = lazy(() => import('../features/charts/ChartsRoute'));
const SettingsIndexRoute = lazy(() => import('../features/settings/SettingsIndexRoute'));
const ProjectSettingsRoute = lazy(() => import('../features/settings/ProjectSettingsRoute'));
const ProfileSettingsRoute = lazy(() => import('../features/settings/ProfileSettingsRoute'));
const RemindersSettingsRoute = lazy(() => import('../features/settings/RemindersSettingsRoute'));
const PortabilityRoute = lazy(() => import('../features/settings/PortabilityRoute'));
const AccountSettingsRoute = lazy(() => import('../features/settings/AccountSettingsRoute'));

/* -- public profiles -------------------------------------------------------------------------- */
const PublicTimelineRoute = lazy(() => import('../features/profile/PublicTimelineRoute'));
const PublicSnapshotRoute = lazy(() => import('../features/profile/PublicSnapshotRoute'));
const PublicCompareRoute = lazy(() => import('../features/profile/PublicCompareRoute'));
const PublicChartsRoute = lazy(() => import('../features/profile/PublicChartsRoute'));

/** Scroll position is restored per entry, so going back to a long timeline returns to where it was. */
function RootLayout(): ReactElement {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      /* The plain frame: everything a signed-out visitor can reach. */
      {
        element: <PlainShell />,
        children: [
          { index: true, element: <LandingRoute /> },
          { path: 'docs/install', element: <InstallDoc /> },
          { path: 'docs/csv-format', element: <CsvFormatRoute /> },
          { path: 'docs/data-retention', element: <DataRetentionDoc /> },
          { path: 'sign-in', element: <SignInRoute /> },
          { path: 'create-account', element: <CreateAccountRoute /> },
          { path: 'verify-email', element: <VerifyEmailRoute /> },
          { path: 'forgot-password', element: <ForgotPasswordRoute /> },
          { path: 'reset-password', element: <ResetPasswordRoute /> },
          { path: '*', element: <NotFoundRoute /> },
        ],
      },

      /* The signed-in product. Session, then verification, then — for the views that need a day
         number — an active project. */
      {
        element: <RequireSession />,
        children: [
          {
            // The two settings a signed-in person has BEFORE verification.
            //
            // `functional/02` § Authentication lists sign-out among what Ravifi provides, and
            // § Account deletion gives "an authenticated user" the right to delete their own
            // account; neither is conditioned on a verified email. Verification only withholds
            // creating or storing a project, snapshots and photos (§ Registration and
            // verification), and registration signs the account in unverified — so behind
            // RequireVerified the normal post-registration state has no way out of a shared
            // device except clearing cookies. The server was already written this way: both
            // POST /api/auth/sign-out and POST /api/account/delete require a session only.
            element: <AppShell />,
            children: [
              { path: 'settings', element: <SettingsIndexRoute /> },
              { path: 'settings/account', element: <AccountSettingsRoute /> },
            ],
          },
          {
            element: <RequireVerified />,
            children: [
              {
                /* Setup has no project yet, so it cannot use the frame whose navigation assumes
                   one; it keeps the plain frame until the project exists. */
                element: <PlainShell />,
                children: [{ path: 'setup', element: <SetupRoute /> }],
              },
              {
                // Verified settings that do NOT presuppose an active project. Behind
                // RequireProject an account with no project is bounced to /setup, where neither
                // exists — and `functional/02` § Project setup lets a compatible import ESTABLISH
                // the project, so requiring a project to reach the importer would make that path
                // unreachable.
                element: <AppShell />,
                children: [
                  { path: 'settings/profile', element: <ProfileSettingsRoute /> },
                  { path: 'settings/portability', element: <PortabilityRoute /> },
                ],
              },
              {
                // Everything that reads or writes the active project's data.
                element: <RequireProject />,
                children: [
                  {
                    element: <AppShell />,
                    children: [
                      { path: 'timeline', element: <TimelineRoute /> },
                      { path: 'snapshots/new', element: <NewSnapshotRoute /> },
                      { path: 'snapshots/:date', element: <SnapshotDetailRoute /> },
                      { path: 'snapshots/:date/edit', element: <EditSnapshotRoute /> },
                      { path: 'compare', element: <CompareRoute /> },
                      { path: 'charts', element: <ChartsRoute /> },
                      { path: 'settings/project', element: <ProjectSettingsRoute /> },
                      { path: 'settings/reminders', element: <RemindersSettingsRoute /> },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },

      /* Public profiles: a read-only frame, no guard, and no owner destination anywhere in it. */
      {
        path: 'u/:username',
        element: <PublicShell />,
        children: [
          { index: true, element: <PublicTimelineRoute /> },
          { path: 'day/:date', element: <PublicSnapshotRoute /> },
          { path: 'compare', element: <PublicCompareRoute /> },
          { path: 'charts', element: <PublicChartsRoute /> },
        ],
      },
    ],
  },
];

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(routes);
}
