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
  registerAndVerify,
  uniqueUser,
} from './helpers';

test.describe('public profiles', () => {
  test('a public profile is readable signed out and carries no owner action', async ({
    page,
    browser,
  }) => {
    const account = uniqueUser('pub');
    await registerAndVerify(page, account);
    await createProject(page, { startDate: '2026-01-01', durationDays: 1000 });
    await createSnapshot(page, { date: '2026-01-15', weight: '68', notes: 'A quiet week.' });

    await page.goto('/settings/profile');

    // The control must state the exposure BEFORE it is used: the section that carries the switch
    // spells out what a public profile shows, and the profile is private until it is used.
    await expect(page.getByText(/your profile is/i).first()).toContainText(/private/i);
    const control = page.getByRole('button', { name: /make profile public/i });
    await expect(control).toBeVisible();
    const section = page.getByRole('region', { name: 'Make your profile public', exact: true });
    await expect(section.getByText(/every body photo you have saved/i)).toBeVisible();
    await expect(section.getByText(/every measurement you have recorded/i)).toBeVisible();
    await expect(section.getByText(/markdown notes attached to your snapshots/i)).toBeVisible();

    // …and again in the confirmation, which is what actually switches it.
    await control.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/anyone with the link/i);
    await expect(dialog.getByText(/every body photo you have saved/i)).toBeVisible();
    await dialog.getByRole('button', { name: /make it public/i }).click();

    // Ravifi presents the stable, username-based URL to the owner for copying or sharing.
    const profileUrl = `${new URL(page.url()).origin}/u/${account.username}`;
    await expect(page.getByRole('link', { name: profileUrl })).toBeVisible();
    await expect(page.getByRole('button', { name: /copy link/i })).toBeVisible();

    // A signed-out visitor in a clean context.
    const anon = await browser.newContext();
    const visitor = await anon.newPage();
    const shell = await visitor.goto(profileUrl);
    await expect(visitor.getByRole('heading', { name: /day 15 of 1000/i })).toBeVisible();
    await expect(visitor.getByText('68 kg')).toBeVisible();
    await expect(visitor.getByRole('img', { name: /progress photo from/i })).toBeVisible();

    // The third noindex layer is the page-level meta tag; the shell response carries the
    // response-level directive that is the second.
    await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect(shell?.headers()['x-robots-tag']).toMatch(/noindex/);

    // No owner control is reachable, and none is merely hidden.
    for (const name of [
      /new snapshot/i,
      /edit/i,
      /delete/i,
      /settings/i,
      /sign out/i,
      /import/i,
      /export/i,
      /make profile/i,
    ]) {
      expect(await visitor.getByRole('button', { name }).count()).toBe(0);
      expect(await visitor.getByRole('link', { name }).count()).toBe(0);
    }
    expect(await visitor.textContent('body')).not.toContain(account.email);

    // The read-only views a visitor DOES get are the owner's own views.
    await visitor.getByRole('link', { name: 'Compare' }).click();
    await visitor.waitForURL(/\/compare$/);
    // Comparison is public, selectors included, even with a single snapshot to select.
    await expect(visitor.getByText(/only one snapshot so far/i)).toBeVisible();
    await expect(visitor.getByLabel('Earlier snapshot')).toBeVisible();
    await expect(visitor.getByLabel('Later snapshot')).toBeVisible();
    await visitor.getByRole('link', { name: 'Charts' }).click();
    await visitor.waitForURL(/\/charts$/);
    await expect(visitor.locator('main')).not.toBeEmpty();

    // Going private takes effect immediately for every request after it.
    await page.getByRole('button', { name: /make profile private/i }).click();
    await expect(page.getByText(/your profile is private/i).first()).toBeVisible();

    await visitor.goto(profileUrl);
    await expect(visitor.getByText(/this journal is not available/i)).toBeVisible();
    expect(await visitor.getByText('68 kg').count()).toBe(0);

    // Leaving the profile must not leave the rest of the app marked noindex: the tag the route
    // added is removed again on the way out.
    await visitor.getByRole('link', { name: /about ravifi/i }).click();
    await visitor.waitForURL((url) => url.pathname === '/');
    await expect(visitor.getByRole('link', { name: /create account/i }).first()).toBeVisible();
    expect(await visitor.locator('meta[name="robots"]').count()).toBe(0);
    await anon.close();
  });
});
