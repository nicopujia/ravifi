/**
 * `/reset-password` — the recovery-link landing
 * (`functional/02-accounts-projects-and-data.md` § Authentication).
 *
 * The token comes from `?token=` and is submitted with the new password, so an invalid or expired
 * link is rejected by the server and the password is left exactly as it was. Nothing here reports a
 * changed password before the 200 arrives.
 *
 * A successful reset revokes the account's other sessions and issues one for this browser, so the
 * page adopts the returned account and continues into the app rather than asking for a sign-in the
 * server has already performed.
 */

import type { ReactElement } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  passwordResetConfirmSchema,
  type AccountResponse,
  type PasswordResetConfirmRequest,
} from '@ravifi/shared';
import { Banner, Button, LinkButton, TextInput } from '../../ui';
import { api } from '../../lib/api';
import { AuthForm, AuthPage, authStyles } from './AuthPage';
import { destinationFor, useAdoptSession } from './session';
import { useAuthForm } from './useAuthForm';

interface ResetValues extends Record<string, string> {
  token: string;
  password: string;
}

export default function ResetPasswordRoute(): ReactElement {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const navigate = useNavigate();
  const adoptSession = useAdoptSession();

  const form = useAuthForm<ResetValues>({
    initial: { token, password: '' },
    schema: passwordResetConfirmSchema,
    async submit(values) {
      const body: PasswordResetConfirmRequest = { token: values.token, password: values.password };
      const response = await api.post<AccountResponse>('/api/auth/password-reset/confirm', body);
      adoptSession(response.account);
      void navigate(destinationFor(response.account), { replace: true });
    },
  });

  if (token === '') {
    return (
      <AuthPage title="Reset your password">
        <div className={authStyles.body}>
          <Banner kind="error" title="This link is incomplete">
            <p>
              The address has no recovery token in it, so there is nothing to check. Copy the whole
              link from the message, or ask for a new one.
            </p>
          </Banner>
          <div className={authStyles.actions}>
            <LinkButton to="/forgot-password" variant="primary">
              Request a new link
            </LinkButton>
          </div>
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      title="Set a new password"
      intro="Choose the password you will sign in with from now on. Ravifi signs you in here and ends every other session on your account."
      error={form.formError}
      footer={
        <p>
          Link expired? <Link to="/forgot-password">Request a new one</Link>.
        </p>
      }
    >
      <AuthForm
        onSubmit={form.onSubmit}
        onFieldBlur={form.blur}
        actions={
          <Button type="submit" variant="primary" fullWidth loading={form.submitting}>
            Set new password
          </Button>
        }
      >
        <TextInput
          id="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          autoFocus
          hint="At least 10 characters. There is no composition rule; length is what matters."
          value={form.values.password}
          error={form.errors.password}
          onChange={(next) => form.setValue('password', next)}
        />
      </AuthForm>
    </AuthPage>
  );
}
