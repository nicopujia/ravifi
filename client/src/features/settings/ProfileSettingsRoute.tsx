/**
 * `/settings/profile` — the private/public switch
 * (`functional/06-public-experience-and-pwa.md` § Profile privacy, § Public-profile URL and
 * discovery).
 *
 * Publishing a profile is the only setting in Ravifi that changes who can see a person's body.
 * So the consequence is written next to the control, in full, before anything is switched — body
 * photos, measurements, notes and project progress become readable by anyone holding the link —
 * and again inside the confirmation. Nothing is switched by the toggle appearing.
 *
 * Going back to private needs no confirmation and takes effect immediately: it removes access, and
 * a control that removes exposure should never be harder to reach than the one that grants it.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS, type AccountDto, type ProfileVisibilityResponse } from '@ravifi/shared';
import { Banner, Button, ConfirmDialog, CopyIcon, LinkButton } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { messageForApiError } from '../../lib/messages';
import { useSession } from '../../lib/queries';
import { SettingsPage, SettingsSection } from './SettingsPage';
import styles from './ProfileSettingsRoute.module.css';

type CopyState = 'idle' | 'copied' | 'failed';

/** The full list of what a public profile exposes, used in the page and in the confirmation. */
function ExposureList(): ReactElement {
  return (
    <ul>
      <li>every body photo you have saved;</li>
      <li>every measurement you have recorded, including tested zeroes;</li>
      <li>the Markdown notes attached to your snapshots;</li>
      <li>your project name, its dates, its day numbers and its charts; and</li>
      <li>your username, which is part of the link.</li>
    </ul>
  );
}

function PublicLink({ account }: { account: AccountDto }): ReactElement {
  const [copyState, setCopyState] = useState<CopyState>('idle');

  async function copy(): Promise<void> {
    try {
      if (!navigator.clipboard) {
        setCopyState('failed');
        return;
      }
      await navigator.clipboard.writeText(account.publicProfileUrl);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <div className={styles.link}>
      <p className={styles.linkLabel}>Your public profile link</p>
      <a className={styles.linkUrl} href={account.publicProfileUrl}>
        {account.publicProfileUrl}
      </a>
      <div className={styles.linkActions}>
        <Button
          variant="quiet"
          size="sm"
          onClick={() => {
            void copy();
          }}
        >
          <CopyIcon size={16} /> Copy link
        </Button>
        <LinkButton to={`/u/${encodeURIComponent(account.username)}`} size="sm">
          Open your public profile
        </LinkButton>
      </div>
      <p className={styles.copyStatus} role="status">
        {copyState === 'copied' ? 'Link copied to the clipboard.' : null}
        {copyState === 'failed'
          ? 'This browser would not let Ravifi copy for you. Select the link above and copy it.'
          : null}
      </p>
    </div>
  );
}

export default function ProfileSettingsRoute(): ReactElement {
  const session = useSession();
  const queryClient = useQueryClient();
  const { online } = useConnectivity();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<'public' | 'private' | null>(null);

  const account = session.data?.account ?? null;

  async function setVisibility(isPublic: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await api.patch<ProfileVisibilityResponse>(
        '/api/account/profile-visibility',
        { isPublic },
      );
      // The new state is the server's answer, never the value we asked for.
      queryClient.setQueryData(QUERY_KEYS.session, { account: response.account });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.session });
      setOutcome(response.account.profilePublic ? 'public' : 'private');
      setConfirmOpen(false);
    } catch (caught) {
      setError(messageForApiError(caught));
    } finally {
      setBusy(false);
    }
  }

  if (session.isPending) {
    return (
      <SettingsPage title="Profile visibility">
        <RouteFallback label="Loading your account" />
      </SettingsPage>
    );
  }

  if (account === null) {
    return (
      <SettingsPage title="Profile visibility">
        <Banner kind="error" title="Could not load your account">
          <p>{messageForApiError(session.error)}</p>
        </Banner>
      </SettingsPage>
    );
  }

  const isPublic = account.profilePublic;

  return (
    <SettingsPage
      title="Profile visibility"
      lead={
        <p>
          Your profile is <strong>{isPublic ? 'public' : 'private'}</strong> right now.{' '}
          {isPublic
            ? 'Anyone holding your link can read it, without signing in.'
            : 'Only you can see your project, snapshots and photos.'}
        </p>
      }
    >
      {error === null || confirmOpen ? null : <Banner kind="error">{error}</Banner>}

      {outcome === 'public' ? (
        <Banner kind="success" title="Your profile is public">
          <p>Anyone with the link below can now read it. Switch back at any time.</p>
        </Banner>
      ) : null}
      {outcome === 'private' ? (
        <Banner kind="success" title="Your profile is private">
          <p>
            The link stopped working immediately. Signed-out visitors and other accounts can no
            longer load your project, your snapshots or your photos.
          </p>
        </Banner>
      ) : null}

      {online ? null : (
        <Banner kind="offline">
          Changing visibility needs the server, and this device reports no connection. The setting
          is stored on the server, never in this browser, so nothing changes until you are back
          online.
        </Banner>
      )}

      <SettingsSection
        id="profile-visibility-control"
        title={isPublic ? 'Make your profile private again' : 'Make your profile public'}
        description={
          isPublic ? (
            <>
              <p>
                Going private takes effect immediately for every request after it. The public link
                stops resolving, and so do the photo URLs it referenced.
              </p>
            </>
          ) : (
            <>
              <p>
                Before you switch: a public profile is readable by <strong>anyone</strong> holding
                the link, with no account and no sign-in. It exposes
              </p>
              <ExposureList />
              <p>
                Your email address, password, reminder settings and account controls are never part
                of a public profile, and no one can edit anything through it.
              </p>
            </>
          )
        }
      >
        {isPublic ? (
          <div>
            <Button
              variant="quiet"
              loading={busy}
              disabled={!online}
              onClick={() => {
                void setVisibility(false);
              }}
            >
              Make profile private
            </Button>
          </div>
        ) : (
          <div>
            <Button
              variant="primary"
              disabled={!online}
              onClick={() => {
                setError(null);
                setConfirmOpen(true);
              }}
            >
              Make profile public…
            </Button>
          </div>
        )}
      </SettingsSection>

      {isPublic ? (
        <SettingsSection
          id="profile-public-link"
          title="Your link"
          description={
            <p>
              This link is built from your username and stays the same until you change that
              username.
            </p>
          }
        >
          <PublicLink account={account} />
          <div className={styles.discovery}>
            <p>
              <strong>Public means shareable by link, not discoverable.</strong> Ravifi has no
              directory of users, no profile search, no featured list and no public feed, and public
              profiles are marked <code>noindex</code> for search engines, both in the page metadata
              and in the response headers. Someone finds your profile because you gave them the
              link.
            </p>
            <p>
              Anyone you have already given the link to keeps it. Switching back to private is what
              stops it working — there is no way to un-share a link that has been copied.
            </p>
          </div>
        </SettingsSection>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Make your profile public?"
        confirmLabel="Make it public"
        cancelLabel="Keep it private"
        busy={busy}
        error={error ?? undefined}
        onCancel={() => {
          setConfirmOpen(false);
        }}
        onConfirm={() => {
          void setVisibility(true);
        }}
        body={
          <>
            <p>
              Anyone with the link — no account needed — will be able to read your body photos, your
              measurements, your notes and your project progress.
            </p>
            <ExposureList />
            <p>You can switch back to private at any time, and it takes effect immediately.</p>
          </>
        }
      />
    </SettingsPage>
  );
}
