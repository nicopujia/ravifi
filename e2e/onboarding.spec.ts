/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`.
 *
 * Deliberately few, deliberately mobile-viewport-first, against a real build. These cover the
 * things no unit or API test can reach: effects, focus, the file chooser, the router blocker, and
 * what a person actually sees.
 */
import {
  expect,
  test,
  createProject,
  createSnapshot,
  pathOf,
  sentMail,
  uniqueUser,
  waitForTokenLink,
} from './helpers';

/** `CLIENT_HEADER` / `CLIENT_HEADER_VALUE` of `@ravifi/shared`: the CSRF header every write needs. */
const CLIENT_HEADER = { 'x-ravifi-client': '1' };

test.describe('registration through the first snapshot', () => {
  /**
   * `functional/02` § Registration and verification: until verification succeeds the account "may
   * authenticate for verification-related purposes but must not create or store a project".
   *
   * Both halves are asserted, because only one of them is a guarantee: the route guard is what a
   * person meets, and the server is what actually refuses.
   */
  test('an unverified account cannot store a project', async ({ page }) => {
    const account = uniqueUser();

    await page.goto('/create-account');
    await page.getByLabel('Username').fill(account.username);
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel(/^Password/).fill(account.password);
    await page.getByRole('button', { name: /create account/i }).click();

    // Registration signs the account in, unverified, and says what that costs.
    await page.waitForURL(/\/verify-email/);
    await expect(page.getByRole('listitem').filter({ hasText: /set up a project/i })).toBeVisible();

    // The router blocker: /setup sits behind RequireVerified and never renders the project form.
    await page.goto('/setup');
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(page.getByLabel('Project name')).toHaveCount(0);

    // And the server refuses the write itself — session cookie, client header and all.
    const refused = await page.request.post('/api/project', {
      headers: CLIENT_HEADER,
      data: { name: 'Blocked', startDate: '2026-01-01', durationDays: 1000 },
    });
    expect(refused.status()).toBe(403);
    const body = (await refused.json()) as { error: { code: string } };
    expect(body.error.code).toBe('email_unverified');
  });

  test('register, verify, set up a project, and log a snapshot with a photo', async ({ page }) => {
    const account = uniqueUser();

    await page.goto('/create-account');
    await page.getByLabel('Username').fill(account.username);
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel(/^Password/).fill(account.password);
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForURL(/\/verify-email/);

    const link = await waitForTokenLink(account.email);
    expect(sentMail().some((m) => m.to === account.email)).toBe(true);

    await page.goto(pathOf(link));
    // Nothing may claim verification before the server answers, so the confirmed state — not the
    // navigation — is what the rest of the flow waits on.
    await expect(page.getByRole('heading', { name: 'Email address confirmed' })).toBeVisible();
    await expect(page.getByRole('link', { name: /set up your project/i })).toBeVisible();

    await createProject(page, { name: 'Journey', startDate: '2026-01-01', durationDays: 1000 });
    await expect(page).toHaveURL(/\/timeline/);
    await expect(page.getByRole('heading', { name: 'Journey', level: 1 })).toBeVisible();

    // The empty state explains that the first snapshot begins the journal — and it must not
    // contradict the rule the very next screen enforces: `functional/03` § Snapshot fields and
    // blank semantics requires a photo for every interactive create or save, so this first copy a
    // new owner reads cannot say the date is the only requirement.
    const emptyState = page.getByText(/The first snapshot begins the journal/i);
    await expect(emptyState).toBeVisible();
    await expect(emptyState).toHaveText(/photo and the date are required/i);
    await expect(emptyState).not.toHaveText(/nothing is required except the date/i);

    // The photo is required and is the first part of the form
    // (`functional/03` § Photo selection and processing).
    await page.goto('/snapshots/new');
    await expect(
      page.getByText(/A photo is required before this snapshot can be saved/i),
    ).toBeVisible();

    await createSnapshot(page, {
      date: '2026-03-01',
      weight: '66.4',
      pullUps: '7',
      runTime: '4:45',
      notes: '# Baseline\n\nFelt *fine*.',
    });

    // A saved snapshot lands on its own detail view, addressed by its calendar date.
    await expect(page).toHaveURL(/\/snapshots\/2026-03-01$/);

    await page.goto('/timeline');
    // The project day is readable without opening the card, and it is the arithmetic of shared's
    // `projectDay`: 2026-03-01 minus 2026-01-01 is 59 days, plus 1 makes Day 60 of 1000.
    await expect(page.getByRole('link', { name: 'Day 60 of 1000' })).toBeVisible();

    // Everything the card carries, read from the card itself: the photo, and only the
    // measurements that were actually taken (`functional/04` § Timeline home).
    const card = page.getByRole('listitem').filter({ hasText: 'Day 60 of 1000' });
    await expect(card.getByRole('img', { name: /Progress photo from/i })).toBeVisible();
    await expect(card.getByText('66.4 kg')).toBeVisible();
    await expect(card.getByText('Pull-ups')).toBeVisible();
    await expect(card.getByText('7', { exact: true })).toBeVisible();
    await expect(card.getByText('1 km time')).toBeVisible();
    await expect(card.getByText('4:45')).toBeVisible();
    // Blank metrics are omitted rather than shown as zero.
    await expect(card.getByText('Push-ups')).toHaveCount(0);
  });
});
