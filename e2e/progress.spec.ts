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

/** The two seeded snapshots, against a project starting 2026-01-01. */
const EARLIER = { date: '2026-01-01', weight: '66.4', pullUps: '6', runTime: '5:10' };
const LATER = { date: '2026-06-01', weight: '70.2', pullUps: '11', runTime: '4:30' };
/** 2026-06-01 is the 152nd day of a project that started on 2026-01-01. */
const LATER_DAY = 152;

test.describe('the progress views', () => {
  test.beforeEach(async ({ page }) => {
    const account = uniqueUser('views');
    await registerAndVerify(page, account);
    await createProject(page, { startDate: '2026-01-01', durationDays: 1000 });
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
    await expect(weightTable).toContainText(String(LATER_DAY));

    // Points are focusable in DOM order and arrow keys move between them, with the accessible
    // name of the focused point naming its project day, its date and its value.
    const points = weightChart.getByRole('img');
    await expect(points).toHaveCount(2);

    const first = points.first();
    await first.focus();
    await expect(first).toBeFocused();
    const before = await first.getAttribute('aria-label');
    expect(before).toMatch(/^Project day 1, .*66\.4 kg$/);

    await page.keyboard.press('ArrowRight');
    const second = points.nth(1);
    await expect(second).toBeFocused();
    const after = await second.getAttribute('aria-label');
    expect(after).not.toBe(before);
    expect(after).toMatch(new RegExp(`^Project day ${LATER_DAY}, .*70\\.2 kg$`));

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
    expect(await runPoints.nth(1).getAttribute('aria-label')).toMatch(
      new RegExp(`^Project day ${LATER_DAY}, .*4:30$`),
    );
  });
});
