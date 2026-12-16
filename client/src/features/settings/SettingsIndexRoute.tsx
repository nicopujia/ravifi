/**
 * `/settings` — the index (`architecture/06-client-architecture.md` § Route table).
 *
 * Five destinations and one action. Nothing is edited here: the index says what each section
 * decides and what it is currently set to, so a person can see the state of their account without
 * opening five pages. Profile visibility is the one state worth stating on the index, because it
 * is the only setting that changes who can see the project at all.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Banner, Button, ChevronRightIcon } from '../../ui';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { messageForApiError } from '../../lib/messages';
import { useResetQueries, useSession } from '../../lib/queries';
import { SettingsPage, SettingsSection } from './SettingsPage';
import styles from './SettingsIndexRoute.module.css';

interface Destination {
  to: string;
  title: string;
  description: string;
}

const DESTINATIONS: Destination[] = [
  {
    to: '/settings/project',
    title: 'Project',
    description: 'Name, start date and duration. Changing the range renumbers every project day.',
  },
  {
    to: '/settings/profile',
    title: 'Profile visibility',
    description: 'Keep the project private, or publish it at a link you choose to share.',
  },
  {
    to: '/settings/reminders',
    title: 'Reminders',
    description: 'Measurement-day notifications, enabled separately on each installation.',
  },
  {
    to: '/settings/portability',
    title: 'Export and import',
    description: 'Download a ZIP backup of the project, or import a Ravifi CSV or ZIP.',
  },
  {
    to: '/settings/account',
    title: 'Account',
    description: 'Change your username, or permanently delete the account.',
  },
];

export default function SettingsIndexRoute(): ReactElement {
  const session = useSession();
  const navigate = useNavigate();
  const resetQueries = useResetQueries();
  const { online } = useConnectivity();

  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const account = session.data?.account ?? null;

  async function signOut(): Promise<void> {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await api.post('/api/auth/sign-out');
      // The cache holds this account's project, snapshots and session; none of it survives.
      resetQueries();
      await navigate('/', { replace: true });
    } catch (error) {
      setSignOutError(messageForApiError(error));
      setSigningOut(false);
    }
  }

  return (
    <SettingsPage
      isIndex
      title="Settings"
      lead={
        account === null ? undefined : (
          <p>
            Signed in as <strong>{account.username}</strong> ({account.email}). Your profile is
            currently <strong>{account.profilePublic ? 'public' : 'private'}</strong>.
          </p>
        )
      }
    >
      <nav aria-label="Settings sections">
        <ul className={styles.list}>
          {DESTINATIONS.map((destination) => (
            <li key={destination.to}>
              <Link className={styles.item} to={destination.to}>
                <span className={styles.itemText}>
                  <span className={styles.itemTitle}>{destination.title}</span>
                  <span className={styles.itemDescription}>{destination.description}</span>
                </span>
                <ChevronRightIcon size={20} className={styles.itemChevron} />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <SettingsSection
        id="settings-session"
        title="This session"
        description={
          <p>
            Signing out ends this session on this device. Your project, snapshots and photos stay on
            the server and are there when you sign back in.
          </p>
        }
      >
        {signOutError === null ? null : <Banner kind="error">{signOutError}</Banner>}
        {online ? null : (
          <Banner kind="offline">
            Signing out needs the server, so it will not work until the connection is back.
          </Banner>
        )}
        <div>
          <Button
            variant="quiet"
            loading={signingOut}
            onClick={() => {
              void signOut();
            }}
          >
            Sign out
          </Button>
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
