/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`.
 *
 * Deliberately few, deliberately mobile-viewport-first, against a real build. These cover the
 * things no unit or API test can reach: effects, focus, the file chooser, the router blocker, and
 * what a person actually sees.
 *
 * This file owns `functional/06-public-experience-and-pwa.md` § Connectivity and offline state:
 * a save that cannot reach the server fails VISIBLY as text, the form keeps every entered value so
 * it can be retried, nothing claims the change was saved, and nothing is queued for later.
 */
import {
  expect,
  test,
  createProject,
  fixturePhotoPath,
  registerAndVerify,
  uniqueUser,
} from './helpers';

/** The library file input of `PhotoPicker`; the camera input is the first of the pair. */
const LIBRARY_FILE_INPUT = 'input[type="file"]';

test.describe('connectivity', () => {
  // The route interception below has to reach the app's own `fetch`. Once the PWA service worker
  // controls the page, WebKit routes every request through it and Playwright's interception no
  // longer sees them, so this one test runs without the worker. Nothing under test changes: the
  // worker is network-only for `/api/*` and ignores non-GET requests entirely (`client/src/sw.ts`).
  test.describe('a request that never gets an answer', () => {
    test.use({ serviceWorkers: 'block' });

    test('offline shows a text banner and does not claim a save succeeded', async ({ page }) => {
      const account = uniqueUser('offline');
      await registerAndVerify(page, account);
      await createProject(page, { startDate: '2026-01-01', durationDays: 1000 });

      await page.goto('/snapshots/new');
      await page
        .locator(LIBRARY_FILE_INPUT)
        .nth(1)
        .setInputFiles(await fixturePhotoPath(800, 1000, 7));
      // The picker decodes and re-encodes through a canvas, so wait for the selection to be ready
      // rather than for a duration; without it the submit would be refused for a missing photo.
      await expect(page.getByText(/new photo ready/i)).toBeVisible();

      await page.getByLabel('Snapshot date').fill('2026-04-04');
      await page.getByLabel('Weight').fill('81.5');
      await page.getByLabel('Notes').fill('Typed while the connection was about to drop.');

      // Cut the network at the browser, then attempt the save.
      await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
      await page.getByRole('button', { name: 'Save snapshot' }).click();

      // 1. The failure is visible as TEXT, in the form, in the app's own words.
      await expect(page.getByText('This snapshot was not saved')).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByText(/Ravifi cannot reach the server\. Check your connection and try again\./i),
      ).toBeVisible();
      // 2. And the app frame states the connectivity fact itself (`app/OfflineBanner.tsx`).
      await expect(page.getByText('Could not reach the server')).toBeVisible();

      // 3. The form is still the form, with everything that was entered still in it.
      await expect(page).toHaveURL(/\/snapshots\/new$/);
      await expect(page.getByLabel('Snapshot date')).toHaveValue('2026-04-04');
      await expect(page.getByLabel('Weight')).toHaveValue('81.5');
      await expect(page.getByLabel('Notes')).toHaveValue(
        'Typed while the connection was about to drop.',
      );
      await expect(page.getByText(/new photo ready/i)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Save snapshot' })).toBeEnabled();

      // 4. Nothing claims success. The plain `/saved/i` reading is useless here — the honest failure
      //    copy contains "was not saved" — so this asserts the real success affordance instead: the
      //    only success this form produces is a redirect to the snapshot's detail view.
      await expect(page).not.toHaveURL(/\/snapshots\/2026-04-04/);
      expect(await page.textContent('body')).not.toMatch(
        /snapshot saved|changes saved|saved successfully|save complete/i,
      );

      // 5. Nothing was queued for later: with the network back, the server still has no snapshot
      //    for that date until the person deliberately saves again — and then it retries cleanly.
      await page.unroute('**/api/**');
      const stored = await page.request.get('/api/snapshots');
      expect(stored.ok()).toBe(true);
      expect(JSON.stringify(await stored.json())).not.toContain('2026-04-04');

      await page.getByRole('button', { name: 'Save snapshot' }).click();
      await page.waitForURL(/\/snapshots\/2026-04-04$/, { timeout: 20_000 });
      await expect(page.getByText('81.5 kg')).toBeVisible();
    });
  });

  test('a browser that reports no connection disables saving and says so', async ({
    page,
    context,
  }) => {
    const account = uniqueUser('nonet');
    await registerAndVerify(page, account);
    await createProject(page, { startDate: '2026-01-01', durationDays: 1000 });

    await page.goto('/snapshots/new');
    await page.getByLabel('Snapshot date').fill('2026-05-05');
    await expect(page.getByRole('button', { name: 'Save snapshot' })).toBeEnabled();

    await context.setOffline(true);
    try {
      // The offline state is stated in words, twice: once by the app frame and once by the form
      // whose save it has just taken away (`functional/06` § Connectivity and offline state).
      await expect(page.getByText('You are offline')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Saving is unavailable right now')).toBeVisible();
      // Disabled VISIBLY, not silently: the control is still there, and it is off.
      await expect(page.getByRole('button', { name: 'Save snapshot' })).toBeDisabled();
      // Whatever was typed is still typed, ready to be retried after reconnection.
      await expect(page.getByLabel('Snapshot date')).toHaveValue('2026-05-05');
      expect(await page.textContent('body')).not.toMatch(
        /snapshot saved|changes saved|saved successfully|save complete/i,
      );
    } finally {
      await context.setOffline(false);
    }

    // Coming back retires the notice and returns the action.
    await expect(page.getByText('You are offline')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Save snapshot' })).toBeEnabled();
    await expect(page.getByLabel('Snapshot date')).toHaveValue('2026-05-05');
  });
});
