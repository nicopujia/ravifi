/**
 * `/create-account` (`functional/02-accounts-projects-and-data.md` § Registration and verification).
 *
 * Registration is open. It takes a username, an email address and a password, all parsed with
 * `registrationSchema` — the same schema the server parses the request with, so the rules the hints
 * describe are the rules that decide.
 *
 * Two server answers belong beside an input rather than above the form: `username_taken` and
 * `email_taken`. Everything else is a form-level sentence.
 *
 * A registered account is signed in but unverified, which is exactly what `/verify-email` exists
 * to explain, so that is where a 201 leads.
 */

import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { registrationSchema, type RegisterRequest, type RegisterResponse } from '@ravifi/shared';
import { Button, TextInput } from '../../ui';
import { api } from '../../lib/api';
import { AuthForm, AuthPage } from './AuthPage';
import { useAdoptSession } from './session';
import { useAuthForm } from './useAuthForm';

interface RegisterValues extends Record<string, string> {
  username: string;
  email: string;
  password: string;
}

export default function CreateAccountRoute(): ReactElement {
  const navigate = useNavigate();
  const adoptSession = useAdoptSession();

  const form = useAuthForm<RegisterValues>({
    initial: { username: '', email: '', password: '' },
    schema: registrationSchema,
    fieldForApiCode: { username_taken: 'username', email_taken: 'email' },
    async submit(values) {
      const body: RegisterRequest = {
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
      };
      const response = await api.post<RegisterResponse>('/api/auth/register', body);
      adoptSession(response.account);
      void navigate('/verify-email', { replace: true });
    },
  });

  return (
    <AuthPage
      title="Create account"
      intro="An account holds one project, its snapshots and its photos. Ravifi sends a verification message to the address you give here."
      error={form.formError}
      footer={
        <p>
          Already registered? <Link to="/sign-in">Sign in</Link>.
        </p>
      }
    >
      <AuthForm
        onSubmit={form.onSubmit}
        onFieldBlur={form.blur}
        actions={
          <Button type="submit" variant="primary" fullWidth loading={form.submitting}>
            Create account
          </Button>
        }
      >
        <TextInput
          id="username"
          label="Username"
          autoComplete="username"
          inputMode="text"
          required
          hint="2 to 30 characters: letters, digits, hyphens and underscores, starting with a letter or digit. It is your public display name and the address of your profile page if you ever make it public."
          value={form.values.username}
          error={form.errors.username}
          onChange={(next) => form.setValue('username', next)}
        />
        <TextInput
          id="email"
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          hint="Used for verification, password recovery and account-security messages only. Reminders are notifications, not email."
          value={form.values.email}
          error={form.errors.email}
          onChange={(next) => form.setValue('email', next)}
        />
        <TextInput
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters. There is no composition rule; length is what matters."
          value={form.values.password}
          error={form.errors.password}
          onChange={(next) => form.setValue('password', next)}
        />
      </AuthForm>
    </AuthPage>
  );
}
