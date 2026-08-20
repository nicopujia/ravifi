/**
 * `/verify-email` — both halves of verification
 * (`functional/02-accounts-projects-and-data.md` § Registration and verification).
 *
 * 1. **The token landing.** Arriving from the link in the message, the route reads `?token=` and
 *    confirms it once. Nothing claims success before the server answers 2xx: while the request is
 *    in flight the page says it is checking, and a rejected token says so and offers another
 *    message rather than pretending.
 * 2. **The explanation.** `RequireVerified` sends a signed-in but unverified account here, so this
 *    is also the page that has to say exactly what is blocked and exactly how to unblock it.
 *
 * Requesting another message needs a session — the endpoint identifies the account from the cookie
 * — so a visitor with no session is told to sign in first instead of being shown a button that
 * cannot work.
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AccountDto, EmailVerificationConfirmResponse } from '@ravifi/shared';
import { Banner, Button, LinkButton, Spinner } from '../../ui';
import { api } from '../../lib/api';
import { messageForApiError } from '../../lib/messages';
import { useSession } from '../../lib/queries';
import { AuthPage, authStyles } from './AuthPage';
import { destinationFor, useAdoptSession } from './session';

type ConfirmState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'confirmed'; account: AccountDto }
  | { status: 'failed'; message: string };

type ResendState =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'sent' }
  | { status: 'failed'; message: string };

/** The one action that can bring a new message, plus the honest state of the last attempt. */
function ResendSection(props: { canRequest: boolean }): ReactElement {
  const [state, setState] = useState<ResendState>({ status: 'idle' });

  if (!props.canRequest) {
    return (
      <p>
        Sending another message needs your session. <Link to="/sign-in">Sign in</Link> and this page
        will offer it.
      </p>
    );
  }

  return (
    <div className={authStyles.actions}>
      <Button
        variant="primary"
        loading={state.status === 'sending'}
        onClick={() => {
          setState({ status: 'sending' });
          void api
            .post<void>('/api/auth/email-verification/resend')
            // 202 accepted is the only thing that may be reported as sent.
            .then(() => {
              setState({ status: 'sent' });
            })
            .catch((error: unknown) => {
              setState({ status: 'failed', message: messageForApiError(error) });
            });
        }}
      >
        Send another verification message
      </Button>

      {state.status === 'sent' ? (
        <Banner kind="success" title="Message sent">
          <p>
            Ravifi has sent another verification message to your address. It can take a minute to
            arrive; check the spam folder if it does not.
          </p>
        </Banner>
      ) : null}

      {state.status === 'failed' ? (
        <Banner kind="error" title="Not sent">
          <p>{state.message}</p>
        </Banner>
      ) : null}
    </div>
  );
}

/** What an unverified account cannot do yet, stated as the list it is. */
function BlockedList(): ReactElement {
  return (
    <>
      <p>Until the address is confirmed, this account cannot:</p>
      <ul className={authStyles.list}>
        <li>set up a project;</li>
        <li>create or edit snapshots, or store photos;</li>
        <li>import or export a project file; or</li>
        <li>turn on measurement-day reminders.</li>
      </ul>
      <p>
        Signing in keeps working, and nothing you have already entered is lost. Open the link in the
        message Ravifi sent you, and this page will confirm it.
      </p>
    </>
  );
}

export default function VerifyEmailRoute(): ReactElement {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const session = useSession();
  const adoptSession = useAdoptSession();

  const [confirm, setConfirm] = useState<ConfirmState>({ status: 'idle' });
  /** The token this route has already sent, so a re-render never confirms twice. */
  const attempted = useRef<string | null>(null);

  useEffect(() => {
    if (token === null || token === '') return;
    if (attempted.current === token) return;
    attempted.current = token;

    setConfirm({ status: 'confirming' });
    void api
      .post<EmailVerificationConfirmResponse>('/api/auth/email-verification/confirm', { token })
      .then((response) => {
        adoptSession(response.account);
        setConfirm({ status: 'confirmed', account: response.account });
      })
      .catch((error: unknown) => {
        setConfirm({ status: 'failed', message: messageForApiError(error) });
      });
  }, [token, adoptSession]);

  const account = session.data?.account ?? null;
  const signedIn = account !== null;

  /* -- the token landing ------------------------------------------------------------------- */

  if (token !== null && token !== '') {
    if (confirm.status === 'confirming' || confirm.status === 'idle') {
      return (
        <AuthPage title="Verify your email">
          <div className={authStyles.body} role="status" aria-live="polite">
            <Spinner />
            <p>Confirming your email address…</p>
          </div>
        </AuthPage>
      );
    }

    if (confirm.status === 'confirmed') {
      return (
        <AuthPage title="Email address confirmed">
          <div className={authStyles.body}>
            <Banner kind="success" title="Confirmed">
              <p>
                {confirm.account.email} is confirmed. This account can now set up its project and
                store snapshots.
              </p>
            </Banner>
            <div className={authStyles.actions}>
              <LinkButton to={destinationFor(confirm.account)} variant="primary" replace>
                {confirm.account.hasProject ? 'Go to your timeline' : 'Set up your project'}
              </LinkButton>
            </div>
          </div>
        </AuthPage>
      );
    }

    return (
      <AuthPage title="Verify your email" error={confirm.message}>
        <div className={authStyles.body}>
          <p>
            Verification links expire, and each one can be used once. Nothing has changed on the
            account. Request another message and open the newest link.
          </p>
          <ResendSection canRequest={signedIn} />
        </div>
      </AuthPage>
    );
  }

  /* -- the explanation --------------------------------------------------------------------- */

  if (session.isPending) {
    return (
      <AuthPage title="Verify your email">
        <div className={authStyles.body} role="status" aria-live="polite">
          <Spinner />
          <p>Checking your account…</p>
        </div>
      </AuthPage>
    );
  }

  if (session.isError) {
    return (
      <AuthPage title="Verify your email" error={messageForApiError(session.error)}>
        <div className={authStyles.actions}>
          <Button
            variant="primary"
            onClick={() => {
              void session.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </AuthPage>
    );
  }

  if (account !== null && account.emailVerified) {
    return (
      <AuthPage title="Email address confirmed">
        <div className={authStyles.body}>
          <p>{account.email} is already confirmed. There is nothing to do here.</p>
          <div className={authStyles.actions}>
            <LinkButton to={destinationFor(account)} variant="primary" replace>
              {account.hasProject ? 'Go to your timeline' : 'Set up your project'}
            </LinkButton>
          </div>
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      title="Verify your email"
      intro={
        account === null
          ? 'Open the link in the message Ravifi sent you to confirm your address.'
          : `Ravifi sent a verification message to ${account.email}. Opening the link in it confirms this account.`
      }
      footer={
        account === null ? (
          <p>
            <Link to="/sign-in">Sign in</Link> or{' '}
            <Link to="/create-account">create an account</Link>.
          </p>
        ) : (
          // Verification withholds the project and its snapshots, never the account controls
          // themselves (`functional/02` § Authentication, § Account deletion). This is the page an
          // unverified account is held on, so it is the page that has to offer the way out —
          // otherwise signing out on a shared device would mean clearing cookies.
          <p>
            Not your account, or done with this device?{' '}
            <Link to="/settings">Go to settings</Link> to sign out or delete it.
          </p>
        )
      }
    >
      <div className={authStyles.body}>
        <BlockedList />
        <ResendSection canRequest={signedIn} />
      </div>
    </AuthPage>
  );
}
