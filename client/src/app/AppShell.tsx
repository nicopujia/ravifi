/**
 * The frames every route is rendered inside.
 *
 * There are exactly three, and which one a route uses is decided in the route table
 * (`routes/index.tsx`), never by the route itself:
 *
 * - {@link PlainShell} — landing, docs, the auth flow and project setup. Header, content, footer.
 * - {@link AppShell} — the signed-in app: the same header plus the primary navigation, which is a
 *   bottom bar on a phone and a side rail from --bp-md. The destinations and their order are fixed
 *   by `functional/04-progress-views.md` § Primary navigation: Timeline, Compare, Charts,
 *   Settings, plus one control that starts a snapshot.
 * - {@link PublicShell} — a public profile: a read-only frame that says so in text and carries no
 *   owner destination at all, so a public route cannot navigate to something it may not show
 *   (`functional/06-public-experience-and-pwa.md` § Public-profile content).
 *
 * Every frame renders exactly one {@link OfflineBanner} and one `<main>`, and every frame provides
 * the Suspense boundary the lazily loaded route chunks resolve into.
 */

import { Suspense } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import {
  ChartsIcon,
  CompareIcon,
  PlusIcon,
  SettingsIcon,
  TimelineIcon,
  cx,
} from '../ui';
import { usePushTimeZoneReport } from '../lib/push';
import { OfflineBanner } from './OfflineBanner';
import { RouteFallback } from './RouteFallback';
import styles from './AppShell.module.css';

const MAIN_ID = 'main-content';
const SUPPORT_EMAIL = 'nicolas+ravifi@pujia.ar';

function SkipLink(): ReactElement {
  return (
    <a className={styles.skipLink} href={`#${MAIN_ID}`}>
      Skip to content
    </a>
  );
}

function Header(props: { brandTo: string; title?: string; note?: string }): ReactElement {
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link className={styles.brand} to={props.brandTo}>
          Ravifi
        </Link>
        {props.title === undefined && props.note === undefined ? null : (
          <div className={styles.headerMeta}>
            {props.title === undefined ? null : (
              <span className={styles.headerTitle}>{props.title}</span>
            )}
            {props.note === undefined ? null : <span className={styles.headerNote}>{props.note}</span>}
          </div>
        )}
      </div>
    </header>
  );
}

function Main(props: { withNav?: boolean; children: ReactNode }): ReactElement {
  return (
    <main
      id={MAIN_ID}
      tabIndex={-1}
      className={cx(styles.main, props.withNav === true && styles.mainWithNav)}
    >
      {props.children}
    </main>
  );
}

/** One Suspense boundary per frame: a route chunk resolves into the content area, not the page. */
function RouteOutlet(): ReactElement {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Outlet />
    </Suspense>
  );
}

interface Destination {
  to: string;
  label: string;
  icon: ReactElement;
  /** Match this path only; without it every path beneath it counts as current. */
  end?: boolean;
  /** The one action in the bar rather than a destination. */
  action?: boolean;
}

function NavBar(props: { ariaLabel: string; destinations: Destination[] }): ReactElement {
  return (
    <nav className={styles.nav} aria-label={props.ariaLabel}>
      <ul className={styles.navList}>
        {props.destinations.map((destination) => (
          <li key={destination.to}>
            <NavLink
              to={destination.to}
              end={destination.end ?? false}
              className={({ isActive }) =>
                cx(
                  styles.navLink,
                  destination.action === true && styles.navAction,
                  isActive && styles.navLinkActive,
                )
              }
            >
              {destination.icon}
              <span>{destination.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ------------------------------------------------------------------ *
 * The plain frame
 * ------------------------------------------------------------------ */

export function PlainShell(): ReactElement {
  return (
    <div className={styles.shell}>
      <SkipLink />
      <Header brandTo="/" />
      <OfflineBanner />
      <Main>
        <RouteOutlet />
      </Main>
      <footer className={styles.footer}>
        <ul className={styles.footerLinks}>
          <li>
            <Link to="/docs/install">Installing Ravifi</Link>
          </li>
          <li>
            <Link to="/docs/csv-format">Export format</Link>
          </li>
          <li>
            <Link to="/docs/data-retention">Backups and deletion</Link>
          </li>
          <li>
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          </li>
        </ul>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The signed-in frame
 * ------------------------------------------------------------------ */

const APP_DESTINATIONS: Destination[] = [
  { to: '/timeline', label: 'Timeline', icon: <TimelineIcon /> },
  { to: '/compare', label: 'Compare', icon: <CompareIcon /> },
  { to: '/charts', label: 'Charts', icon: <ChartsIcon /> },
  { to: '/settings', label: 'Settings', icon: <SettingsIcon /> },
  { to: '/snapshots/new', label: 'New snapshot', icon: <PlusIcon />, action: true },
];

export function AppShell(): ReactElement {
  // Every signed-in route renders inside this frame, so this is where "on every app start" is
  // honest: an installation that moved time zone reports the new one whichever screen the PWA
  // opens on, not only when its owner happens to visit /settings/reminders
  // (`functional/05` § Delivery time and local time, `architecture/09` § Installation identity).
  usePushTimeZoneReport();

  return (
    <div className={styles.shell}>
      <SkipLink />
      <Header brandTo="/timeline" />
      <OfflineBanner />
      <div className={styles.body}>
        <NavBar ariaLabel="Primary" destinations={APP_DESTINATIONS} />
        <Main withNav>
          <RouteOutlet />
        </Main>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The public-profile frame
 * ------------------------------------------------------------------ */

function publicDestinations(username: string): Destination[] {
  const base = `/u/${encodeURIComponent(username)}`;
  return [
    { to: base, label: 'Timeline', icon: <TimelineIcon />, end: true },
    { to: `${base}/compare`, label: 'Compare', icon: <CompareIcon /> },
    { to: `${base}/charts`, label: 'Charts', icon: <ChartsIcon /> },
  ];
}

export function PublicShell(): ReactElement {
  const { username } = useParams();
  const name = username ?? '';

  return (
    <div className={styles.shell}>
      <SkipLink />
      <Header brandTo="/" title={name === '' ? undefined : name} note="Public profile, read only" />
      <OfflineBanner />
      <div className={styles.body}>
        <NavBar ariaLabel="Profile" destinations={publicDestinations(name)} />
        <Main withNav>
          <RouteOutlet />
        </Main>
      </div>
    </div>
  );
}
