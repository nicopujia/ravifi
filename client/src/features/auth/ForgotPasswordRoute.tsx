/**
 * `/forgot-password` — request a recovery link
 * (`functional/02-accounts-projects-and-data.md` § Authentication).
 *
 * The endpoint answers `202` whether or not the address belongs to an account, and this page keeps
 * that promise: the confirmation is worded so it reveals nothing either way. It says a message has
 * been sent *if* the address is registered, which is exactly what the server guarantees, and it
 * still only appears after a 2xx.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { passwordResetRequestSchema, type PasswordResetRequestRequest } from '@ravifi/shared';
import { Banner, Button, TextInput } from '../../ui';
import { api } from '../../lib/api';
import { AuthForm, AuthPage, authStyles } from './AuthPage';
import { useAuthForm } from './useAuthForm';

interface ForgotValues extends Record<string, string> {
  email: string;
}

export default function ForgotPasswordRoute(): ReactElement {
  const [requestedFor, setRequestedFor] = useState<string | null>(null);

  const form = useAuthForm<ForgotValues>({
    initial: { email: '' },
    schema: passwordResetRequestSchema,
    async submit(values) {
      const address = values.email.trim();
      const body: PasswordResetRequestRequest = { email: address };
      await api.post<void>('/api/auth/password-reset/request', body);
      setRequestedFor(address);
    },
  });

  if (requestedFor !== null) {
    return (
      <AuthPage
        title="Check your email"
        footer={
          <p>
            <Link to="/sign-in">Back to sign in</Link>
          </p>
        }
      >
        <div className={authStyles.body}>
          <Banner kind="success" title="Request received">
            <p>
              If {requestedFor} belongs to a Ravifi account, a message with a recovery link is on
              its way. The link works once and expires, so use the newest message you receive.
            </p>
          </Banner>
          <p>
            Ravifi does not say whether an address is registered, so this is the same answer either
            way. If nothing arrives, check the spam folder, then try another address.
          </p>
          <div className={authStyles.actions}>
            <Button
              onClick={() => {
                setRequestedFor(null);
              }}
            >
              Use a different address
            </Button>
          </div>
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      title="Reset your password"
      intro="Give the email address of your account. Ravifi sends a link that lets you set a new password."
      error={form.formError}
      footer={
        <p>
          Remembered it? <Link to="/sign-in">Back to sign in</Link>.
        </p>
      }
    >
      <AuthForm
        onSubmit={form.onSubmit}
        onFieldBlur={form.blur}
        actions={
          <Button type="submit" variant="primary" fullWidth loading={form.submitting}>
            Send recovery link
          </Button>
        }
      >
        <TextInput
          id="email"
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="username"
          required
          value={form.values.email}
          error={form.errors.email}
          onChange={(next) => form.setValue('email', next)}
        />
      </AuthForm>
    </AuthPage>
  );
}
