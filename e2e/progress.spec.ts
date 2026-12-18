/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`.
 *
 * Deliberately few, deliberately mobile-viewport-first, against a real build. These cover the
 * things no unit or API test can reach: effects, focus, the file chooser, the router blocker, and
 * what a person actually sees.
 */
import type { Page } from '@playwright/test';
import { V1_COLUMNS } from '@ravifi/shared';
import {
  expect,
  test,
  createSnapshot,
  fixturePhotoPath,
  registerAndVerify,
  uniqueUser,
} from './helpers';

/** The two seeded snapshots, 151 days apart. */
const EARLIER = { date: '2026-01-01', weight: '66.4', pullUps: '6', runTime: '5:10' };
const LATER = { date: '2026-06-01', weight: '70.2', pullUps: '11', runTime: '4:30' };

test.describe('the progress views', () => {
  test.beforeEach(async ({ page }) => {
    const account = uniqueUser('views');
    await registerAndVerify(page, account);
    await createSnapshot(page, EARLIER);
    await createSnapshot(page, LATER);
  });

  test('compare keeps two columns and words the run delta as faster', async ({ page }) => {
    await page.goto('/compare');
    await expect(page.getByRole('heading', { name: 'Compare', level: 1 })).toBeVisible();

    const earlierPhoto = page.getByRole('img', { name: /^Earlier progress photo/ });
    const laterPhoto = page.getByRole('img', { name: /^Later progress photo/ });
    await expect(earlierPhoto).toBeVisible();
    await expect(laterPhoto).toBeVisible();

    // The grid that holds the two sides is found from the control inside it rather than by a
    // hashed CSS-module class name: the nearest grid ancestor of the "Earlier snapshot" selector.
    const columns = await page.getByLabel('Earlier snapshot').evaluate((select) => {
      let node = select.parentElement;
      while (node !== null) {
        const style = getComputedStyle(node);
        if (style.display === 'grid') return style.gridTemplateColumns.split(/\s+/).filter(Boolean);
        node = node.parentElement;
      }
      return null;
    });
    expect(columns).not.toBeNull();
    // Two columns at a phone width, and both of them real: a collapsed grid would report `0px`.
    expect(columns).toHaveLength(2);
    for (const track of columns ?? []) expect(Number.parseFloat(track)).toBeGreaterThan(20);

    // …and the photos really are side by side on screen, not merely in a two-column container.
    const left = await earlierPhoto.boundingBox();
    const right = await laterPhoto.boundingBox();
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    if (left === null || right === null) throw new Error('the compare photos have no box');
    expect(right.x).toBeGreaterThan(left.x + left.width - 1);
    expect(left.y).toBeLessThan(right.y + right.height);
    expect(right.y).toBeLessThan(left.y + left.height);

    // Deltas are later minus earlier, signed in the text itself (functional/04 § Deltas).
    const changes = page.getByRole('region', { name: 'Change' });
    await expect(changes).toContainText('151 days apart');
    await expect(changes).toContainText('+3.8 kg');
    await expect(changes).toContainText('+5');
    await expect(changes).toContainText('-0:40');

    // A faster time must read as an improvement without relying on colour — and the word has to
    // be on screen, not only in the accessibility tree, so it cannot be the 1px clip pattern.
    const faster = changes.getByText('faster', { exact: true });
    await expect(faster).toBeVisible();
    const fasterBox = await faster.boundingBox();
    expect(fasterBox?.width ?? 0).toBeGreaterThan(8);

    // Choosing the later snapshot on the left swaps the columns instead of inverting the deltas.
    // Options are oldest first, so index 1 is the later snapshot; picked by position because the
    // label carries a locale-formatted date.
    await page.getByLabel('Earlier snapshot').selectOption({ index: 1 });
    await expect(page.getByLabel('Earlier snapshot')).toHaveValue(
      await page.getByLabel('Later snapshot').inputValue(),
    );
    await expect(changes).toContainText('0:00');
  });

  test('share hands a picture of the two photos to the share sheet', async ({ page }) => {
    // Headless browsers have no share sheet, so this stands in for the phone's: it accepts any
    // picture and records what it was given.
    await page.addInitScript(() => {
      const shared: { name: string; type: string; width: number; height: number }[] = [];
      Object.assign(window, { sharedFiles: shared });
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: (data: ShareData) => (data.files?.length ?? 0) > 0,
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: ShareData) => {
          for (const file of data.files ?? []) {
            const bitmap = await createImageBitmap(file);
            shared.push({ name: file.name, type: file.type, width: bitmap.width, height: bitmap.height });
          }
        },
      });
    });
    await page.goto('/compare');

    const share = page.getByRole('button', { name: 'Share' });
    await expect(share).toBeEnabled();
    await share.click();

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { sharedFiles: unknown[] }).sharedFiles))
      .toHaveLength(1);
    const [file] = await page.evaluate(
      () =>
        (window as unknown as {
          sharedFiles: { name: string; type: string; width: number; height: number }[];
        }).sharedFiles,
    );
    if (file === undefined) throw new Error('nothing was shared');
    expect(file.name).toBe(`ravifi-${EARLIER.date}-vs-${LATER.date}.jpg`);
    expect(file.type).toBe('image/jpeg');
    // Two photo columns side by side: wider than one column, and taller than the caption alone.
    expect(file.width).toBeGreaterThan(2000);
    expect(file.height).toBeGreaterThan(1000);
  });

  test('without a share sheet the button saves the picture instead', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    });
    await page.goto('/compare');

    const save = page.getByRole('button', { name: 'Save picture' });
    await expect(save).toBeEnabled();
    const download = page.waitForEvent('download');
    await save.click();
    expect((await download).suggestedFilename()).toBe(`ravifi-${EARLIER.date}-vs-${LATER.date}.jpg`);
    await expect(page.getByText('The picture was saved to your downloads.')).toBeVisible();
  });

  test('charts expose every point to the keyboard', async ({ page }) => {
    await page.goto('/charts');
    await expect(page.getByRole('heading', { name: 'Charts', level: 1 })).toBeVisible();

    // All five charts exist, always; the two nobody measured show the no-data state rather than
    // an empty frame (functional/04 § Automatic charts).
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(5);
    await expect(page.getByText('Nothing recorded for this metric yet.')).toHaveCount(2);

    // Every drawable chart also publishes its points as a table, so the exact numbers are
    // readable and copyable (functional/08 § Legibility and accessibility).
    const tables = page.locator('table');
    await expect(tables).toHaveCount(3);
    const weightChart = page.getByRole('region', { name: 'Weight' });
    const weightTable = weightChart.locator('table');
    await expect(weightTable).toContainText('66.4 kg');
    await expect(weightTable).toContainText('70.2 kg');
    await expect(weightTable).toContainText('Jun 1, 2026');

    // Points are focusable in DOM order and arrow keys move between them, with the accessible
    // name of the focused point naming its date and its value.
    const points = weightChart.getByRole('img');
    await expect(points).toHaveCount(2);

    const first = points.first();
    await first.focus();
    await expect(first).toBeFocused();
    const before = await first.getAttribute('aria-label');
    expect(before).toMatch(/^Jan 1, 2026, 66\.4 kg$/);

    await page.keyboard.press('ArrowRight');
    const second = points.nth(1);
    await expect(second).toBeFocused();
    const after = await second.getAttribute('aria-label');
    expect(after).not.toBe(before);
    expect(after).toMatch(/^Jun 1, 2026, 70\.2 kg$/);

    // The traversal is bounded at both ends, and ArrowLeft comes back.
    await page.keyboard.press('ArrowRight');
    await expect(second).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(first).toBeFocused();

    // The run chart is keyboard-reachable too, and says the time rather than a bare number.
    const runChart = page.getByRole('region', { name: '1 km run time' });
    const runPoints = runChart.getByRole('img');
    await expect(runPoints).toHaveCount(2);
    await runPoints.first().focus();
    await page.keyboard.press('End');
    await expect(runPoints.nth(1)).toBeFocused();
    expect(await runPoints.nth(1).getAttribute('aria-label')).toMatch(/^Jun 1, 2026, 4:30$/);
  });
});

/**
 * Entries without a photo, through an import because it is the quickest way to make several. The
 * import screen has its own tests, so the file goes straight to the API, from the signed-in
 * browser's own session.
 */
async function importWithoutPhoto(
  page: Page,
  entries: { date: string; weight: string }[],
): Promise<void> {
  const csv = [
    V1_COLUMNS.map((column) => column.name).join(','),
    ...entries.map(({ date, weight }) => `1,snapshot,${date},${weight},,,,,,,`),
  ].join('\n');
  const headers = { 'x-ravifi-client': '1' };
  const preview = await page.request.post('/api/import/preview', {
    headers,
    multipart: { file: { name: 'weights.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } },
  });
  expect(preview.ok(), await preview.text()).toBe(true);
  const { stagingId } = (await preview.json()) as { stagingId: string };
  const confirm = await page.request.post('/api/import/confirm', {
    headers,
    data: { stagingId, conflictPolicy: 'skip' },
  });
  expect(confirm.ok(), await confirm.text()).toBe(true);
}

test('an entry without a photo lives in the charts, and can be opened and deleted there', async ({
  page,
}) => {
  await registerAndVerify(page, uniqueUser('nophoto'));
  await importWithoutPhoto(page, [
    { date: '2025-12-30', weight: '64.1' },
    { date: '2026-07-04', weight: '71.5' },
  ]);

  // With no photo at all, the timeline says so and points to the charts.
  await page.goto('/timeline');
  const main = page.getByRole('main');
  await expect(main.getByText('No photos yet')).toBeVisible();
  await page.goto('/compare');
  await expect(main.getByText('No photos to compare yet')).toBeVisible();

  // The newest photo is the latest, although a newer entry without one exists.
  await createSnapshot(page, EARLIER);
  await page.goto('/timeline');
  await expect(main.getByRole('listitem')).toHaveCount(1);
  await expect(main.getByRole('listitem')).toContainText('Latest');
  await expect(main.getByRole('link', { name: 'Jan 1, 2026' })).toBeVisible();

  // The list starts closed under the charts, opens on a tap, and each row opens its day.
  await page.goto('/charts');
  const row = main.getByRole('link', { name: /Jul 4 2026 71\.5 kg/ });
  await expect(main.getByText('2 entries without a photo')).toBeVisible();
  await expect(row).toBeHidden();
  await main.getByText('2 entries without a photo').click();
  await row.click();
  await page.waitForURL('**/snapshots/2026-07-04');
  await expect(main.getByRole('region', { name: 'Measurements' })).toContainText('71.5 kg');

  // Deleting it returns to the page that listed it.
  await main.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete snapshot' }).click();
  await page.waitForURL('**/charts');
  await expect(main.getByText('1 entry without a photo')).toBeVisible();
});

test('an entry without a photo can be edited without one, and given one later', async ({ page }) => {
  await registerAndVerify(page, uniqueUser('editbare'));
  await importWithoutPhoto(page, [{ date: '2026-07-04', weight: '71.5' }]);
  const main = page.getByRole('main');
  const measurements = main.getByRole('region', { name: 'Measurements' });

  // Numbers alone save, and the result is the entry's own page, still without a photo.
  await page.goto('/snapshots/2026-07-04');
  await main.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByText('Add one, or save only your numbers or a note.')).toBeVisible();
  await page.getByLabel('Weight').fill('70.9');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL(/\/snapshots\/2026-07-04$/);
  await expect(measurements).toContainText('70.9 kg');
  await expect(main.locator('img')).toHaveCount(0);
  await page.goto('/charts');
  await expect(main.getByText('1 entry without a photo')).toBeVisible();

  // A photo can be picked, taken back, and picked again before anything is saved.
  await page.goto('/snapshots/2026-07-04');
  await main.getByRole('link', { name: 'Add photo' }).click();
  const library = page.locator('input[type="file"]').nth(1);
  await library.setInputFiles(await fixturePhotoPath(900, 1200, 4));
  await expect(page.getByText('New photo ready. It is stored when you save.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove this photo' }).click();
  await expect(page.getByText('Add one, or save only your numbers or a note.')).toBeVisible();
  await library.setInputFiles(await fixturePhotoPath(900, 1200, 4));
  await page.getByRole('button', { name: 'Save changes' }).click();

  // With its photo the entry keeps its numbers, joins the timeline and leaves the list.
  await page.waitForURL(/\/snapshots\/2026-07-04$/);
  await expect(main.getByRole('img', { name: /Progress photo from July 4, 2026/ })).toBeVisible();
  await expect(measurements).toContainText('70.9 kg');
  await page.goto('/timeline');
  await expect(main.getByRole('link', { name: 'Jul 4, 2026' })).toBeVisible();
  await page.goto('/charts');
  await expect(main.getByRole('heading', { name: 'Weight' })).toBeVisible();
  await expect(main.getByText(/without a photo/)).toHaveCount(0);
});
