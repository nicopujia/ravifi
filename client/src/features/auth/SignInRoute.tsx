/**
 * `/sign-in` — email and password (`functional/02-accounts-projects-and-data.md` § Authentication).
 *
 * The form is parsed with `signInSchema`, which deliberately asks only that a password was typed:
 * an account created under an older policy must still be able to sign in, and the form must not
 * leak the current policy. A wrong pair comes back as `invalid_credentials`, which is about the
 * pair rather than about one input, so it is shown above the form and never says which half was
 * wrong.
 *
 * Success is adopted only from the 2xx body, and the visitor lands where that account can actually
 * go: back to the page a guard sent them away from, or the first route their account is ready for.
 */

import type { ReactElement } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { signInSchema, type SignInRequest, type SignInResponse } from '@ravifi/shared';
import { Button, TextInput } from '../../ui';
import { api } from '../../lib/api';
import { AuthForm, AuthPage } from './AuthPage';
import { destinationFor, returnPathFrom, useAdoptSession } from './session';
import { useAuthForm } from './useAuthForm';

interface SignInValues extends Record<string, string> {
  email: string;
  password: string;
}

export default function SignInRoute(): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const adoptSession = useAdoptSession();
  const returnPath = returnPathFrom(location.state);

  const form = useAuthForm<SignInValues>({
    initial: { email: '', password: '' },
    schema: signInSchema,
    async submit(values) {
      const body: SignInRequest = { email: values.email.trim(), password: values.password };
      const response = await api.post<SignInResponse>('/api/auth/sign-in', body);
      adoptSession(response.account);
      // A returning visitor goes back to what they asked for — unless the account is not ready for
      // it yet, because an unverified account has to verify first whatever it was aiming at.
      const ready = destinationFor(response.account);
      void navigate(ready === '/timeline' ? (returnPath ?? ready) : ready, { replace: true });
    },
  });

  return (
    <AuthPage
      title="Sign in"
      intro="Use the email address and password you registered with."
      error={form.formError}
      footer={
        <>
          <p>
            No account yet? <Link to="/create-account">Create account</Link>.
          </p>
          <p>
            Forgotten your password? <Link to="/forgot-password">Reset it by email</Link>.
          </p>
        </>
      }
    >
      <AuthForm
        onSubmit={form.onSubmit}
        onFieldBlur={form.blur}
        actions={
          <Button type="submit" variant="primary" fullWidth loading={form.submitting}>
            Sign in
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
        <TextInput
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={form.values.password}
          error={form.errors.password}
          onChange={(next) => form.setValue('password', next)}
        />
      </AuthForm>
    </AuthPage>
  );
}
