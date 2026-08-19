/*
 * Landing and auth markup.
 *
 * `@testing-library/react` is not a dependency of this repository, so as in `ui/ui.test.ts` these
 * render through `react-dom/server`: no DOM, but enough to prove what the markup promises —
 * accessible names, autocomplete tokens that let a password manager work, and the fact that the
 * landing page is navigation and description rather than a sales page. Interaction (typing,
 * blurring, submitting) is the Playwright suite's job.
 */

import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { ConnectivityProvider } from '../../lib/connectivity';
import LandingRoute from '../landing/LandingRoute';
import CreateAccountRoute from './CreateAccountRoute';
import ForgotPasswordRoute from './ForgotPasswordRoute';
import ResetPasswordRoute from './ResetPasswordRoute';
import SignInRoute from './SignInRoute';
import VerifyEmailRoute from './VerifyEmailRoute';
import { destinationFor, returnPathFrom } from './session';

/**
 * `react-dom/server` prints JSX prop names verbatim, so `autoComplete` reaches the HTML in camel
 * case; HTML attribute names are case-insensitive, so the browser reads it as `autocomplete`
 * either way. Attribute assertions therefore compare against the lower-cased markup.
 */
function attributes(html: string): string {
  return html.toLowerCase();
}

function render(element: ReactElement, path = '/'): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        ConnectivityProvider,
        null,
        createElement(MemoryRouter, { initialEntries: [path] }, element),
      ),
    ),
  );
}

describe('landing page', () => {
  const html = render(createElement(LandingRoute));

  it('offers sign in and account creation as plain navigation links', () => {
    expect(html).toContain('<a href="/sign-in"');
    expect(html).toContain('>Sign in</a>');
    expect(html).toContain('<a href="/create-account"');
    expect(html).toContain('>Create account</a>');
    // Never a button-shaped call to action.
    expect(html).not.toContain('<button');
  });

  it('shows the support address as a mailto link', () => {
    expect(html).toContain('href="mailto:nicolas+ravifi@pujia.ar"');
    expect(html).toContain('nicolas+ravifi@pujia.ar');
  });

  it('links to the install guidance and the published format', () => {
    expect(html).toContain('href="/docs/install"');
    expect(html).toContain('href="/docs/csv-format"');
  });

  it('describes the product without hype', () => {
    const forbidden = [
      'best',
      'amazing',
      'transform',
      'crush',
      'beast',
      'unlock',
      'journey',
      'free trial',
      'sign up now',
      'get started today',
    ];
    const text = html.toLowerCase();
    for (const word of forbidden) expect(text).not.toContain(word);
  });
});

describe('sign in', () => {
  const html = render(createElement(SignInRoute), '/sign-in');

  it('names both inputs and lets a password manager fill them', () => {
    expect(html).toContain('for="email"');
    expect(attributes(html)).toContain('autocomplete="username"');
    expect(html).toContain('for="password"');
    expect(attributes(html)).toContain('autocomplete="current-password"');
    expect(html).toContain('type="password"');
  });

  it('offers registration and recovery', () => {
    expect(html).toContain('href="/create-account"');
    expect(html).toContain('href="/forgot-password"');
  });
});

describe('create account', () => {
  const html = render(createElement(CreateAccountRoute), '/create-account');

  it('asks for a username, an email address and a new password', () => {
    expect(html).toContain('for="username"');
    expect(html).toContain('for="email"');
    expect(attributes(html)).toContain('autocomplete="new-password"');
  });

  it('states the username and password rules as text', () => {
    expect(html).toContain('2 to 30 characters');
    expect(html).toContain('At least 10 characters');
  });
});

describe('forgot password', () => {
  it('asks only for the address and says nothing about whether it exists', () => {
    const html = render(createElement(ForgotPasswordRoute), '/forgot-password');
    expect(html).toContain('for="email"');
    expect(html).not.toContain('Message sent');
    expect(html).not.toContain('Request received');
  });
});

describe('reset password', () => {
  it('refuses a link with no token instead of showing a form', () => {
    const html = render(createElement(ResetPasswordRoute), '/reset-password');
    expect(html).toContain('This link is incomplete');
    expect(html).not.toContain('type="password"');
    expect(html).toContain('href="/forgot-password"');
  });

  it('asks for a new password when the link carries a token', () => {
    const html = render(createElement(ResetPasswordRoute), '/reset-password?token=abc123');
    expect(html).toContain('type="password"');
    expect(attributes(html)).toContain('autocomplete="new-password"');
    expect(html).not.toContain('This link is incomplete');
  });
});

describe('verify email', () => {
  it('explains what is blocked while the session is still unknown', () => {
    const html = render(createElement(VerifyEmailRoute), '/verify-email');
    // No session answer yet, so the page says it is checking and claims nothing either way.
    expect(html).toContain('Checking your account');
    expect(html).not.toContain('confirmed.');
  });

  it('never claims a token was accepted before the server answers', () => {
    const html = render(createElement(VerifyEmailRoute), '/verify-email?token=abc123');
    expect(html).toContain('Confirming your email address');
    expect(html).not.toContain('Confirmed');
  });
});

describe('session helpers', () => {
  const account = {
    id: 'a',
    username: 'nico',
    email: 'nico@example.test',
    emailVerified: true,
    profilePublic: false,
    publicProfileUrl: 'https://example.test/u/nico',
    hasProject: true,
    createdAt: '2026-08-19T00:00:00.000Z',
  };

  it('routes an account to the first place it can use', () => {
    expect(destinationFor(account)).toBe('/timeline');
    expect(destinationFor({ ...account, hasProject: false })).toBe('/setup');
    expect(destinationFor({ ...account, emailVerified: false })).toBe('/verify-email');
  });

  it('follows only an in-app return path', () => {
    expect(returnPathFrom({ from: '/charts' })).toBe('/charts');
    expect(returnPathFrom({ from: '//evil.example' })).toBeNull();
    expect(returnPathFrom({ from: 'https://evil.example' })).toBeNull();
    expect(returnPathFrom(null)).toBeNull();
  });
});
