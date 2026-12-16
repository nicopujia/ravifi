/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`: the
 * `timeline → detail → edit → delete` journey, which is the one scenario that layer names and
 * that no other spec file walks end to end.
 *
 * What only a browser can prove here:
 *
 * - `functional/04-progress-views.md` § Timeline home — cards are ordered by snapshot CALENDAR
 *   date, newest first, regardless of the order they were created in, the date is readable
 *   without opening a card, and blank metrics are absent rather than shown as zero.
 * - `functional/03-snapshots.md` § Viewing, editing, and deleting — the four owner actions exist
 *   on the detail view, an edit round-trips through the server and back into the reading view,
 *   deletion needs an explicit confirmation, and a confirmed deletion removes the entry from the
 *   timeline while leaving its neighbour alone.
 * - The `ui/Dialog` modal itself: focus enters it when it opens, Escape closes it without acting,
 *   and focus returns to the control that opened it. That is native `<dialog>` behaviour, so it
 *   is unverifiable anywhere below this layer.
 */
import {
  expect,
  test,
  createSnapshot,
  registerAndVerify,
  uniqueUser,
} from './helpers';

const FIRST = { date: '2026-01-01', weight: '81.5', pullUps: '3' };
const SECOND = { date: '2026-03-11', weight: '78.2', pullUps: '9' };

test.describe('a snapshot from the timeline to gone', () => {
  test('timeline, detail, edit and delete', async ({ page }) => {
    const account = uniqueUser('life');
    await registerAndVerify(page, account);

    // Created newest first, deliberately: the timeline must sort by snapshot date, never by the
    // order rows were written (`functional/04` § Timeline home).
    await createSnapshot(page, { date: SECOND.date, weight: SECOND.weight, pullUps: SECOND.pullUps });
    await createSnapshot(page, { date: FIRST.date, weight: FIRST.weight, pullUps: FIRST.pullUps });

    /* -- the timeline ---------------------------------------------------------------------- */

    await page.goto('/timeline');
    // Scoped to `main` throughout: the app shell's navigation repeats several of these names,
    // and the timeline is what this scenario is about.
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Timeline', level: 1 })).toBeVisible();
    // Starting a snapshot is always one tap away, in the navigation.
    await expect(
      page.getByRole('navigation').getByRole('link', { name: /^New/ }),
    ).toBeVisible();

    const cards = main.getByRole('listitem');
    await expect(cards).toHaveCount(2);
    // Newest first, and the strongest emphasis says so in words rather than only in colour.
    await expect(cards.nth(0)).toContainText('Latest');
    await expect(cards.nth(0).getByRole('link', { name: 'Mar 11, 2026' })).toBeVisible();
    await expect(cards.nth(1)).not.toContainText('Latest');
    await expect(cards.nth(1).getByRole('link', { name: 'Jan 1, 2026' })).toBeVisible();

    // Filled metrics are on the latest card; the ones never entered are absent, not zero and not a
    // dash. An older card is its photo, its date and its weight.
    await expect(cards.nth(0)).toContainText('78.2 kg');
    await expect(cards.nth(0)).toContainText('Pull-ups');
    await expect(cards.nth(0)).not.toContainText('Push-ups');
    await expect(cards.nth(0)).not.toContainText('1 km time');
    await expect(cards.nth(1)).toContainText('81.5 kg');
    await expect(cards.nth(1)).not.toContainText('Pull-ups');

    /* -- the detail view ------------------------------------------------------------------- */

    await cards.nth(1).getByRole('link', { name: 'Jan 1, 2026' }).click();
    await page.waitForURL(`**/snapshots/${FIRST.date}`);

    await expect(main.getByRole('heading', { name: 'January 1, 2026', level: 1 })).toBeVisible();
    await expect(main.getByRole('img', { name: /Progress photo from January 1, 2026/ })).toBeVisible();
    const measurements = main.getByRole('region', { name: 'Measurements' });
    await expect(measurements).toContainText('81.5 kg');
    await expect(measurements).toContainText('3');
    await expect(measurements).not.toContainText('Push-ups');

    // All four owner actions of `functional/03` § Viewing, editing, and deleting.
    await expect(main.getByRole('link', { name: 'Edit' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Change date' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Replace photo' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();

    /* -- editing --------------------------------------------------------------------------- */

    await main.getByRole('link', { name: 'Edit' }).click();
    await page.waitForURL(`**/snapshots/${FIRST.date}/edit`);
    // The form opens on the stored values, not on blanks.
    await expect(page.getByLabel('Weight')).toHaveValue(FIRST.weight);
    await expect(page.getByLabel('Pull-ups')).toHaveValue(FIRST.pullUps);

    // The existing photo counts: an edit that changes only a number must not demand a new file.
    await page.getByLabel('Weight').fill('80.0');
    await page.getByLabel('Notes').fill('Baseline re-weighed on a flat floor.');
    await page.getByRole('button', { name: 'Save changes' }).click();

    // Saving returns to the reading view, and the value it shows came back from the server.
    await page.waitForURL(`**/snapshots/${FIRST.date}`);
    await expect(main.getByRole('region', { name: 'Measurements' })).toContainText('80 kg');
    await expect(main.getByRole('region', { name: 'Notes' })).toContainText(
      'Baseline re-weighed on a flat floor.',
    );

    // A reload proves the edit was persisted rather than only held in the query cache.
    await page.reload();
    await expect(main.getByRole('region', { name: 'Measurements' })).toContainText('80 kg');

    /* -- deletion, refused once then confirmed --------------------------------------------- */

    const deleteButton = main.getByRole('button', { name: 'Delete', exact: true });
    await deleteButton.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Delete this snapshot?');
    // The confirmation names the entry it is about, so it cannot be answered blind.
    await expect(dialog).toContainText('January 1, 2026');
    await expect(dialog).toContainText('cannot be undone');

    // A native <dialog> shown with showModal(): focus is inside it and the page behind is inert.
    await expect(dialog.locator(':focus')).toBeAttached();

    // And the view behind it is inert. Tabbing repeatedly never reaches an owner action on the
    // detail view: focus either stays inside the dialog or leaves the document altogether for the
    // browser's own chrome, which is what `showModal()` buys over a div-and-an-overlay.
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      const where = await page.evaluate(() => {
        const active = document.activeElement;
        if (active === null || active === document.body) return 'nowhere';
        return active.closest('dialog') === null ? (active.textContent ?? 'unnamed') : 'dialog';
      });
      expect(where).not.toBe('unnamed');
      expect(['dialog', 'nowhere']).toContain(where);
    }

    // Escape is a refusal, not a deletion.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(deleteButton).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/snapshots/${FIRST.date}$`));

    // The explicit "keep it" answer is a refusal too.
    await deleteButton.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(main.getByRole('heading', { name: 'January 1, 2026', level: 1 })).toBeVisible();

    await deleteButton.click();
    await page.getByRole('button', { name: 'Delete snapshot' }).click();

    /* -- gone ------------------------------------------------------------------------------ */

    await page.waitForURL('**/timeline');
    const remaining = main.getByRole('listitem');
    await expect(remaining).toHaveCount(1);
    await expect(remaining.nth(0).getByRole('link', { name: 'Mar 11, 2026' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Jan 1, 2026' })).toHaveCount(0);

    // It is gone from the server too, not just from this render.
    await page.goto(`/snapshots/${FIRST.date}`);
    // The empty state states itself as text, not as a section heading — deliberate in .
    await expect(main.getByText('No snapshot on that date')).toBeVisible();

    // And gone from the comparison selectors, which `functional/03` names explicitly.
    await page.goto('/compare');
    await expect(main.getByText('Jan 1, 2026')).toHaveCount(0);
  });
});

/**
 * `lib/dirty-guard.ts` guards three exits and the router blocker is covered by
 * `snapshot-form.spec.ts`. The third exit — closing or reloading the tab — is a `beforeunload`
 * handler, which exists only in a browser and is invisible to every layer below this one.
 */
test.describe('leaving a dirty snapshot form by closing the tab', () => {
  test('the browser is asked to confirm, and only while there are unsaved changes', async ({
    context,
  }) => {
    const account = uniqueUser('unload');
    const page = await context.newPage();
    await registerAndVerify(page, account);
    await createSnapshot(page, { date: FIRST.date, weight: FIRST.weight });

    await page.goto(`/snapshots/${FIRST.date}/edit`);
    await expect(page.getByLabel('Weight')).toHaveValue(FIRST.weight);

    const prompts: string[] = [];
    page.on('dialog', (dialog) => {
      prompts.push(dialog.type());
      void dialog.dismiss();
    });

    // A form nobody has touched must not nag on the way out.
    const clean = await context.newPage();
    await clean.goto(`/snapshots/${FIRST.date}/edit`);
    await expect(clean.getByLabel('Weight')).toHaveValue(FIRST.weight);
    clean.on('dialog', (dialog) => {
      prompts.push(`clean:${dialog.type()}`);
      void dialog.dismiss();
    });
    await clean.close({ runBeforeUnload: true });
    expect(prompts).toEqual([]);

    // A form with an unsaved edit does.
    await page.getByLabel('Weight').fill('72.0');
    await expect(page.getByLabel('Weight')).toHaveValue('72.0');
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => prompts).toEqual(['beforeunload']);
  });
});
