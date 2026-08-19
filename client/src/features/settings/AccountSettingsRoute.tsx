/**
 * `/settings/account` — the username change and the deletion flow
 * (`functional/02-accounts-projects-and-data.md` § Username changes, § Account deletion).
 *
 * Both flows are about consequences a person cannot undo, so both state the consequence before the
 * control that causes it, not after.
 *
 * A username is the public-profile URL. Changing it moves the URL and leaves nothing behind: the
 * old address stops working and never redirects. That is said on the page and again in the
 * confirmation, with both addresses spelled out.
 *
 * Deletion is deliberately high friction and has all five steps the spec fixes: what is removed,
 * that it is irreversible through the live service, the current password, the username typed
 * exactly, and a final destructive confirmation. Only that last confirmation uses the danger
 * variant; the entry point on this page is quiet and visually secondary, as it is on the settings
 * index.
 */

import { useId, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  issuesFromZodError,
  usernameSchema,
  type AccountDto,
  type UsernameChangeResponse,
} from '@ravifi/shared';
import { Banner, Button, ConfirmDialog, TextInput } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { messageForApiError, messageForFieldCode } from '../../lib/messages';
import { useResetQueries, useSession } from '../../lib/queries';
import { SettingsPage, SettingsSection } from './SettingsPage';
import styles from './AccountSettingsRoute.module.css';

/**
 * The public URL a proposed username would produce, derived from the one the server already gave
 * us so the origin is never guessed. `null` when the stored URL is not the shape we expect, in
 * which case the page describes the change in words instead of inventing an address.
 */
function previewProfileUrl(account: AccountDto, nextUsername: string): string | null {
  const suffix = `/u/${encodeURIComponent(account.username)}`;
  if (!account.publicProfileUrl.endsWith(suffix)) return null;
  const origin = account.publicProfileUrl.slice(0, account.publicProfileUrl.length - suffix.length);
  return `${origin}/u/${encodeURIComponent(nextUsername)}`;
}

function UsernameSection({ account }: { account: AccountDto }): ReactElement {
  const fieldId = useId();
  const queryClient = useQueryClient();
  const { online } = useConnectivity();

  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changedTo, setChangedTo] = useState<AccountDto | null>(null);

  const trimmed = value.trim();
  const unchanged = trimmed.toLowerCase() === account.username.toLowerCase();
  const nextUrl = trimmed === '' ? null : previewProfileUrl(account, trimmed);

  function review(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    setChangedTo(null);

    const parsed = usernameSchema.safeParse(trimmed);
    if (!parsed.success) {
      // The shared schema decides what a username is; this file only shows its verdict.
      setFieldError(messageForFieldCode(issuesFromZodError(parsed.error)['_'] ?? 'username_invalid'));
      return;
    }
    setFieldError(undefined);
    setConfirmOpen(true);
  }

  async function apply(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await api.patch<UsernameChangeResponse>('/api/account/username', {
        username: trimmed,
      });
      queryClient.setQueryData(QUERY_KEYS.session, { account: response.account });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.session });
      setChangedTo(response.account);
      setValue('');
      setConfirmOpen(false);
    } catch (caught) {
      setError(messageForApiError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      id="account-username"
      title="Username"
      description={
        <>
          <p>
            You are <strong>{account.username}</strong>. The username is your public identity and
            the whole of your public-profile address.
          </p>
          <p>
            <strong>Before you change it:</strong> your public-profile URL changes with it, and the
            old URL stops working immediately. It does not redirect to the new one — anyone holding
            the old link gets a generic unavailable page, and will need the new link from you. Your
            email address is never revealed by any of this.
          </p>
        </>
      }
    >
      {error === null || confirmOpen ? null : <Banner kind="error">{error}</Banner>}
      {changedTo === null ? null : (
        <Banner kind="success" title="Username changed">
          <p>
            You are now <strong>{changedTo.username}</strong>. Your public-profile address is{' '}
            <code className={styles.url}>{changedTo.publicProfileUrl}</code>, and the previous
            address no longer works.
          </p>
        </Banner>
      )}
      {online ? null : (
        <Banner kind="offline">
          Changing your username needs the server. Try again once you are back online.
        </Banner>
      )}

      <form className={styles.form} noValidate onSubmit={review}>
        <TextInput
          id={`${fieldId}-username`}
          label="New username"
          value={value}
          onChange={(next) => {
            setValue(next);
            setFieldError(undefined);
          }}
          error={fieldError}
          autoComplete="username"
          maxLength={30}
          hint="2 to 30 characters: letters, digits, hyphens and underscores, starting with a letter or digit."
        />
        {nextUrl === null ? null : (
          <p className={styles.preview}>
            Your public profile would move to <code className={styles.url}>{nextUrl}</code>.
          </p>
        )}
        <div>
          <Button
            type="submit"
            variant="primary"
            disabled={trimmed === '' || unchanged || !online}
          >
            Review username change…
          </Button>
        </div>
        {unchanged && trimmed !== '' ? (
          <p className={styles.note}>That is already your username.</p>
        ) : null}
      </form>

      <ConfirmDialog
        open={confirmOpen}
        title="Change your username?"
        confirmLabel="Change username"
        cancelLabel="Keep my username"
        busy={busy}
        error={error ?? undefined}
        body={
          <>
            <p>
              <strong>{account.username}</strong> becomes <strong>{trimmed}</strong>.
            </p>
            <p>
              Your public-profile URL changes from{' '}
              <code className={styles.url}>{account.publicProfileUrl}</code>
              {nextUrl === null ? ' to the address built from the new username' : ' to '}
              {nextUrl === null ? null : <code className={styles.url}>{nextUrl}</code>}.
            </p>
            <p>
              The old address stops working straight away and does not redirect. Anyone you have
              already shared it with will need the new link.
            </p>
          </>
        }
        onCancel={() => {
          setConfirmOpen(false);
        }}
        onConfirm={() => {
          void apply();
        }}
      />
    </SettingsSection>
  );
}

function DeletionSection({ account }: { account: AccountDto }): ReactElement {
  const fieldId = useId();
  const navigate = useNavigate();
  const resetQueries = useResetQueries();
  const { online } = useConnectivity();

  const [started, setStarted] = useState(false);
  const [password, setPassword] = useState('');
  const [usernameConfirmation, setUsernameConfirmation] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 4 is an exact match, not a case-insensitive one: typing it out is the friction.
  const usernameMatches = usernameConfirmation === account.username;
  const passwordEntered = password.length > 0;
  const ready = usernameMatches && passwordEntered && online;

  async function deleteAccount(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/account/delete', { password, usernameConfirmation });
      // The session is gone server-side; the cache must not outlive it.
      resetQueries();
      await navigate('/', { replace: true });
    } catch (caught) {
      setError(messageForApiError(caught));
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      id="account-deletion"
      title="Delete this account"
      description={
        <p>
          Deleting is permanent and cannot be undone through Ravifi. Export your project first if
          you want to keep it — the ZIP export on the{' '}
          <Link to="/settings/portability">export and import page</Link> is a complete portable
          backup, and Ravifi never deletes a file you have downloaded.
        </p>
      }
    >
      <div>
        {/* A disclosure, not a navigation: the trigger stays put, keeps focus and shows its
            pressed state, and the steps appear beneath it. */}
        <Button
          variant="quiet"
          aria-expanded={started}
          aria-controls="account-deletion-flow"
          onClick={() => {
            setStarted(!started);
            if (started) {
              setPassword('');
              setUsernameConfirmation('');
              setError(null);
            }
          }}
        >
          Delete account…
        </Button>
      </div>

      {started ? (
        <div className={styles.deletion} id="account-deletion-flow">
          <h3 className={styles.deletionTitle}>What deleting removes</h3>
          <ul className={styles.deletionList}>
            <li>your account and your ability to sign in with it;</li>
            <li>your active project, including its name, start date and duration;</li>
            <li>every snapshot, with every measurement and every blank;</li>
            <li>every note you have written; and</li>
            <li>every photo you have saved, and the URLs that served them.</li>
          </ul>
          <p>
            Your public profile stops resolving immediately, your sessions on every device are
            invalidated, reminder delivery stops, and the username becomes unusable for signing in.
          </p>

          <h3 className={styles.deletionTitle}>This cannot be undone</h3>
          <p>
            There is no restore, no grace period and no recovery through the live service. Ravifi
            keeps disaster-recovery backups for the service as a whole, but a backup is never used
            to bring a deleted account back —{' '}
            <Link to="/docs/data-retention">how backups and deletion interact</Link> explains
            exactly what that means and how long deleted data can persist in those archives before
            it ages out.
          </p>

          <h3 className={styles.deletionTitle}>Confirm it is you</h3>
          <TextInput
            id={`${fieldId}-password`}
            label="Your current password"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            hint="Deleting requires the password for this account, entered now."
          />
          <TextInput
            id={`${fieldId}-username`}
            label={`Type ${account.username} to confirm`}
            value={usernameConfirmation}
            onChange={setUsernameConfirmation}
            autoComplete="off"
            hint="It must match exactly, including capitalisation."
          />
          {usernameConfirmation === '' || usernameMatches ? null : (
            <p className={styles.note}>
              That does not match <strong>{account.username}</strong> yet.
            </p>
          )}

          {error === null || confirmOpen ? null : <Banner kind="error">{error}</Banner>}
          {online ? null : (
            <Banner kind="offline">
              Deleting an account needs the server. Nothing is deleted until it answers.
            </Banner>
          )}

          <div className={styles.deletionActions}>
            <Button
              variant="quiet"
              disabled={!ready}
              onClick={() => {
                setError(null);
                setConfirmOpen(true);
              }}
            >
              Delete my account permanently…
            </Button>
          </div>
          {ready ? null : (
            <p className={styles.note}>
              Enter your password and type your username exactly to continue.
            </p>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Delete your account permanently?"
        confirmLabel="Delete my account"
        cancelLabel="Keep my account"
        danger
        busy={busy}
        error={error ?? undefined}
        body={
          <>
            <p>
              This deletes <strong>{account.username}</strong>, its project, every snapshot, every
              note and every photo. It cannot be undone through Ravifi, and no backup will be used
              to bring the account back.
            </p>
            <p>This is the last step. There is no confirmation email and no waiting period.</p>
          </>
        }
        onCancel={() => {
          setConfirmOpen(false);
        }}
        onConfirm={() => {
          void deleteAccount();
        }}
      />
    </SettingsSection>
  );
}

export default function AccountSettingsRoute(): ReactElement {
  const session = useSession();
  const account = session.data?.account ?? null;

  if (session.isPending) {
    return (
      <SettingsPage title="Account">
        <RouteFallback label="Loading your account" />
      </SettingsPage>
    );
  }

  if (account === null) {
    return (
      <SettingsPage title="Account">
        <Banner kind="error" title="Could not load your account">
          <p>{messageForApiError(session.error)}</p>
        </Banner>
      </SettingsPage>
    );
  }

  return (
    <SettingsPage
      title="Account"
      lead={
        <p>
          Your username and the end of the line. Project settings, visibility, reminders and export
          live in their own sections.
        </p>
      }
    >
      <UsernameSection account={account} />
      <DeletionSection account={account} />
    </SettingsPage>
  );
}
