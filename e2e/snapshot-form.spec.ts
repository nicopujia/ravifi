/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`.
 *
 * Deliberately few, deliberately mobile-viewport-first, against a real build. These cover the
 * things no unit or API test can reach: effects, focus, the file chooser, the router blocker, and
 * what a person actually sees.
 *
 * The snapshot form, from `functional/03-snapshots.md`:
 *
 * - § Photo selection and processing — a photo is required for every interactive save, and its
 *   absence is reported about the photo specifically rather than as a generic form failure.
 * - § Explicit save and unsaved changes — a dirty form warns before the router takes the person
 *   somewhere else, and answering "keep editing" (Escape) leaves every entered value in place.
 * - § Snapshot fields and blank semantics — a blank metric is stored and displayed as missing,
 *   never as zero, while a deliberately entered `0` is a real observation and survives a round
 *   trip through the server and back into the edit form.
 */
import type { Page } from '@playwright/test';
import {
  expect,
  test,
  createProject,
  createSnapshot,
  fixturePhotoPath,
  registerAndVerify,
  uniqueUser,
} from './helpers';

/**
 * The picker renders two real file inputs — camera first, library second — driven by the
 * "Take photo" and "Choose from library" buttons. Both are visually hidden and never tabbed to,
 * which is exactly why this has to be an end-to-end test: `setInputFiles` drives a hidden input
 * the same way the device picker would.
 */
function libraryInput(page: Page) {
  return page.locator('input[type="file"]').nth(1);
}

test.describe('the snapshot form', () => {
  test.beforeEach(async ({ page }) => {
    const account = uniqueUser('form');
    await registerAndVerify(page, account);
    await createProject(page, { startDate: '2026-01-01', durationDays: 1000 });
  });

  /*
   * `functional/05-reminders.md` § Snapshot-independent ritual. Every milestone push carries
   * `?date=<milestone>`, and activating it must open Ravifi at THAT date's snapshot flow — push
   * delivery may be delayed and a notification can sit in the tray for days, so "today" is not the
   * milestone date. When the date is already taken, Ravifi opens the existing snapshot rather than
   * attempting a duplicate.
   */
  test('a reminder deep link opens the milestone date, not today', async ({ page }) => {
    await page.goto('/snapshots/new?date=2026-04-10');
    await expect(page.getByLabel('Snapshot date')).toHaveValue('2026-04-10');

    // A link that is malformed or outside the project is ignored rather than trusted.
    await page.goto('/snapshots/new?date=2025-12-31');
    await expect(page.getByLabel('Snapshot date')).not.toHaveValue('2025-12-31');
    await page.goto('/snapshots/new?date=nonsense');
    await expect(page.getByLabel('Snapshot date')).not.toHaveValue('');
  });

  test('a reminder deep link for a taken date opens that snapshot instead of a duplicate', async ({
    page,
  }) => {
    await createSnapshot(page, { date: '2026-04-10', weight: '81.5' });

    await page.goto('/snapshots/new?date=2026-04-10');

    await expect(page).toHaveURL(/\/snapshots\/2026-04-10$/);
    await expect(page.getByRole('button', { name: 'Save snapshot' })).toHaveCount(0);
  });

  test('will not save without a photo, and says so about the photo specifically', async ({
    page,
  }) => {
    await page.goto('/snapshots/new');
    await page.getByLabel('Snapshot date').fill('2026-02-02');
    await page.getByLabel('Weight').fill('70');
    await page.getByRole('button', { name: 'Save snapshot' }).click();

    // Still on the form, and the complaint names the photo rather than the form as a whole.
    await expect(page).toHaveURL(/\/snapshots\/new/);
    const photoError = page.getByRole('alert').filter({ hasText: /photo/i });
    await expect(photoError).toBeVisible();
    await expect(photoError).toHaveText(/Add a photo before saving this snapshot\./);

    // § Numeric input and validation: a rejection never erases what was already entered.
    await expect(page.getByLabel('Weight')).toHaveValue('70');
    await expect(page.getByLabel('Snapshot date')).toHaveValue('2026-02-02');

    // Choosing a photo answers the complaint, and the same submission then goes through.
    await libraryInput(page).setInputFiles(await fixturePhotoPath(900, 1200, 3));
    await expect(page.getByText('New photo ready. It replaces what is stored when you save.')).toBeVisible();
    await expect(photoError).toHaveCount(0);
    await page.getByRole('button', { name: 'Save snapshot' }).click();
    await page.waitForURL(/\/snapshots\/2026-02-02$/, { timeout: 20_000 });
  });

  test('warns before discarding unsaved changes', async ({ page }) => {
    await page.goto('/snapshots/new');
    await libraryInput(page).setInputFiles(await fixturePhotoPath(900, 1200, 3));
    // The picker decodes and re-encodes through a canvas, so wait for the result, not a timeout.
    await expect(page.getByText('New photo ready. It replaces what is stored when you save.')).toBeVisible();
    await page.getByLabel('Weight').fill('71.5');

    // Navigating away in-app must be blocked by the router blocker behind the dirty guard.
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Timeline' })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Discard unsaved changes?');
    await expect(dialog).toContainText(/have not been saved/i);
    await expect(dialog.getByRole('button', { name: 'Discard changes' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeVisible();

    // Escape keeps the user on the form with their values intact.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/snapshots\/new/);
    await expect(page.getByLabel('Weight')).toHaveValue('71.5');
    await expect(page.getByText('New photo ready. It replaces what is stored when you save.')).toBeVisible();

    // And the guard is still armed: it warns again rather than letting the second attempt through.
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Timeline' })
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await page.waitForURL(/\/timeline/, { timeout: 15_000 });
  });

  test('a blank metric stays blank rather than becoming zero', async ({ page }) => {
    // Pull-ups were tested and none were managed; push-ups and the pistols were not tested at all.
    await createSnapshot(page, { date: '2026-02-10', weight: '70', pullUps: '0' });
    await page.goto('/snapshots/2026-02-10');

    const main = page.locator('main');
    await expect(main.getByRole('heading', { name: 'Measurements' })).toBeVisible();

    // A tested zero is a real observation and is shown as `0`.
    const pullUps = main.locator('dt', { hasText: /^Pull-ups$/ });
    await expect(pullUps).toBeVisible();
    await expect(pullUps.locator('xpath=following-sibling::dd[1]')).toHaveText('0');

    // An untested metric is simply absent — not a zero, not a dash, not a "not tested" row.
    await expect(main.getByText('Push-ups', { exact: true })).toHaveCount(0);
    await expect(main.getByText('Pistol squats, left', { exact: true })).toHaveCount(0);
    await expect(main.getByText('Pistol squats, right', { exact: true })).toHaveCount(0);
    await expect(main.getByText('1 km time', { exact: true })).toHaveCount(0);

    // The distinction survives back into the form: `0` is still `0`, blank is still blank.
    await page.goto('/snapshots/2026-02-10/edit');
    await expect(page.getByLabel('Pull-ups')).toHaveValue('0');
    await expect(page.getByLabel('Strict push-ups')).toHaveValue('');
    await expect(page.getByLabel('Pistol squats, left')).toHaveValue('');
    await expect(page.getByLabel('1 km run time')).toHaveValue('');
  });
});
