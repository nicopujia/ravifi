/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`.
 *
 * Deliberately few, deliberately mobile-viewport-first, against a real build. These cover the
 * things no unit or API test can reach: effects, focus, the file chooser, the router blocker, and
 * what a person actually sees.
 */
import { expect, test, createProject, registerAndVerify, uniqueUser } from './helpers';

test.describe('account lifecycle', () => {
  test('sign out is reachable for an account that has no project yet', async ({ page }) => {
    // A verified account with no project must still be able to leave a shared device
    // (`functional/02` § Authentication): neither /settings nor /settings/account may sit behind
    // the active-project guard, which would bounce this account to /setup instead.
    const account = uniqueUser('nosetup');
    await registerAndVerify(page, account);

    await page.goto('/settings');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    const signOut = page.getByRole('button', { name: 'Sign out' });
    await expect(signOut).toBeVisible();

    // The way out of the account itself is reachable too, still without a project.
    await page.goto('/settings/account');
    await expect(page).toHaveURL(/\/settings\/account$/);
    await expect(page.getByRole('button', { name: /^Delete account/ })).toBeVisible();

    // And signing out really ends the session: the guarded route sends the visitor to sign in.
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 });

    await page.goto('/settings');
    await page.waitForURL(/\/sign-in/, { timeout: 15_000 });
  });

  test('sign out and deletion are reachable before the email is verified', async ({ page }) => {
    // Registration signs the account in unverified, so this is the ordinary post-registration
    // state. `functional/02` § Authentication provides sign-out and § Account deletion lets "an
    // authenticated user" delete their own account; § Registration and verification withholds
    // only the project, snapshots and photos. Behind the verified guard there would be no way off
    // a shared device except clearing cookies.
    const account = uniqueUser('unverified');
    await page.goto('/create-account');
    await page.getByLabel('Username').fill(account.username);
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel(/^Password/).fill(account.password);
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForURL(/\/verify-email/, { timeout: 15_000 });

    // The page an unverified account is held on offers the way out.
    await page.getByRole('link', { name: /go to settings/i }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();

    await page.goto('/settings/account');
    await expect(page).toHaveURL(/\/settings\/account$/);
    await expect(page.getByRole('button', { name: /^Delete account/ })).toBeVisible();

    // A project still cannot be stored: verification withholds that and only that.
    await page.goto('/setup');
    await page.waitForURL(/\/verify-email/, { timeout: 15_000 });

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 });
  });

  test('deletion states the consequences, needs the password and the exact username', async ({
    page,
  }) => {
    // `functional/02` § Account deletion fixes all five steps of the flow, and the last of them is
    // a real deletion: the account must not be able to sign in afterwards.
    const account = uniqueUser('del');
    await registerAndVerify(page, account);
    await createProject(page, { startDate: '2026-01-01', durationDays: 1000 });

    await page.goto('/settings/account');

    // The entry point is a disclosure, not a dialog: it stays put and reports its pressed state.
    const entry = page.getByRole('button', { name: /^Delete account/ });
    await expect(entry).toHaveAttribute('aria-expanded', 'false');
    await entry.click();
    await expect(entry).toHaveAttribute('aria-expanded', 'true');

    // Step 1: what is removed. Step 2: that it is irreversible through the live service.
    await expect(page.getByRole('heading', { name: 'What deleting removes' })).toBeVisible();
    await expect(page.getByText(/every snapshot/i).first()).toBeVisible();
    await expect(page.getByText(/every photo you have saved/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'This cannot be undone' })).toBeVisible();
    await expect(page.getByText(/no restore, no grace period/i)).toBeVisible();

    // Steps 3 and 4 gate step 5: nothing destructive is offered until both are satisfied.
    const proceed = page.getByRole('button', { name: /^Delete my account permanently/ });
    await expect(proceed).toBeDisabled();

    const password = page.getByLabel('Your current password');
    const confirmation = page.getByLabel(`Type ${account.username} to confirm`);

    await password.fill(account.password);
    await expect(proceed).toBeDisabled();

    // The username must match exactly, capitalisation included.
    await confirmation.fill(account.username.toUpperCase());
    await expect(page.getByText(/does not match/i)).toBeVisible();
    await expect(proceed).toBeDisabled();

    await confirmation.fill(account.username);
    await expect(proceed).toBeEnabled();

    // A wrong password is refused by the server, inside the dialog, with nothing deleted.
    await password.fill('not-the-right-password');
    await proceed.click();
    let dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Delete my account' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Delete my account' }).click();
    await expect(dialog.getByText(/email and password combination is not correct/i)).toBeVisible();
    await dialog.getByRole('button', { name: 'Keep my account' }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/account$/);

    // Step 5, for real this time.
    await password.fill(account.password);
    await expect(proceed).toBeEnabled();
    await proceed.click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/cannot be undone through Ravifi/i)).toBeVisible();
    await expect(dialog.getByText(new RegExp(account.username))).toBeVisible();
    await dialog.getByRole('button', { name: 'Delete my account' }).click();

    // The session goes with the account.
    await page.waitForURL((url) => url.pathname === '/', { timeout: 20_000 });
    await page.goto('/settings/account');
    await page.waitForURL(/\/sign-in/, { timeout: 15_000 });

    // And the credentials no longer work at all.
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel('Password').fill(account.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText(/email and password combination is not correct/i)).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
  });
});
