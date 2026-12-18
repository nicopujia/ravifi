/**
 * Cropping a photo, as a person does it on a phone: choose a photo, open Crop, pick a shape, drag
 * the box, save, and get back a stored photo of exactly that shape. A stored photo can be cropped
 * later from its edit page in the same way.
 */
import type { Page } from '@playwright/test';
import { expect, test, fixturePhotoPath, registerAndVerify, uniqueUser } from './helpers';

/** The stored photo's real pixel size, read from the image the page shows. */
async function storedPhotoSize(page: Page, name: RegExp): Promise<{ w: number; h: number }> {
  const img = page.getByRole('img', { name }).first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  return img.evaluate((el: HTMLImageElement) => ({ w: el.naturalWidth, h: el.naturalHeight }));
}

async function dragBy(page: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

test.describe('cropping a photo', () => {
  test.beforeEach(async ({ page }) => {
    await registerAndVerify(page, uniqueUser('crop'));
  });

  test('a new photo is cropped to the chosen shape and stored that way', async ({ page }) => {
    await page.goto('/snapshots/new');
    await page.locator('input[type="file"]').nth(1).setInputFiles(await fixturePhotoPath(1200, 1600, 3));
    await page.getByLabel('Snapshot date').fill('2026-03-01');

    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Crop photo' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('status')).toContainText('the whole photo');

    await dialog.getByRole('button', { name: 'Square' }).click();
    await expect(dialog.getByRole('button', { name: 'Square' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('status')).toContainText('1200 × 1200');

    // Pull the bottom-right corner in: the box shrinks and stays square.
    const box = await dialog.getByRole('group', { name: /^Crop area/ }).boundingBox();
    if (box === null) throw new Error('the crop box has no size');
    await dragBy(page, box.x + box.width - 2, box.y + box.height - 2, -box.width / 3, -box.height / 6);
    const text = (await dialog.getByRole('status').innerText()).match(/(\d+) × (\d+)/);
    expect(text).not.toBeNull();
    const [w, h] = [Number(text?.[1]), Number(text?.[2])];
    expect(w).toBe(h);
    expect(w).toBeLessThan(1200);

    // Move it down by dragging its middle.
    const moved = await dialog.getByRole('group', { name: /^Crop area/ }).boundingBox();
    if (moved === null) throw new Error('the crop box has no size');
    await dragBy(page, moved.x + moved.width / 2, moved.y + moved.height / 2, 0, 60);

    await dialog.getByRole('button', { name: 'Use this crop' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Cropped photo ready.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change crop' })).toBeVisible();

    await page.getByRole('button', { name: /^save snapshot$/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/new'), { timeout: 20_000 });

    await page.goto('/timeline');
    const stored = await storedPhotoSize(page, /^Progress photo from/);
    expect(stored.w).toBe(stored.h);
    expect(stored.w).toBe(w);
  });

  test('dragging across a whole, uncropped photo draws a new box', async ({ page }) => {
    await page.goto('/snapshots/new');
    await page.locator('input[type="file"]').nth(1).setInputFiles(await fixturePhotoPath(1200, 1600, 6));
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Crop photo' });
    await dialog.getByRole('button', { name: 'Free' }).click();
    await expect(dialog.getByRole('status')).toContainText('the whole photo');

    const stage = await dialog.getByRole('img', { name: 'The photo being cropped' }).boundingBox();
    if (stage === null) throw new Error('the photo has no size');
    // From the middle to near the bottom-right: the new box is about a quarter of the photo.
    await dragBy(page, stage.x + stage.width / 2, stage.y + stage.height / 2, stage.width * 0.45, stage.height * 0.45);
    const text = (await dialog.getByRole('status').innerText()).match(/(\d+) × (\d+)/);
    expect(Number(text?.[1])).toBeGreaterThan(450);
    expect(Number(text?.[1])).toBeLessThan(600);
    expect(Number(text?.[2])).toBeGreaterThan(600);
    expect(Number(text?.[2])).toBeLessThan(800);
  });

  test('a stored photo can be cropped later from its edit page, and the shape is remembered', async ({ page }) => {
    await page.goto('/snapshots/new');
    await page.locator('input[type="file"]').nth(1).setInputFiles(await fixturePhotoPath(1200, 1600, 4));
    await page.getByLabel('Snapshot date').fill('2026-03-02');
    await page.getByRole('button', { name: /^save snapshot$/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/new'), { timeout: 20_000 });

    // The edit form shows the stored photo with a Crop button.
    await page.goto('/snapshots/2026-03-02/edit');
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Crop photo' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: '4:5' }).click();
    await dialog.getByRole('button', { name: 'Use this crop' }).click();
    await expect(page.getByText(/Cropped photo ready\. It replaces what is stored when you save\./)).toBeVisible();
    await page.getByRole('button', { name: /^save changes$/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/edit'), { timeout: 20_000 });

    await page.goto('/timeline');
    const stored = await storedPhotoSize(page, /^Progress photo from/);
    expect(stored.w / stored.h).toBeCloseTo(4 / 5, 2);

    // The next crop opens on the shape chosen last time.
    await page.goto('/snapshots/new');
    await page.locator('input[type="file"]').nth(1).setInputFiles(await fixturePhotoPath(1200, 1600, 5));
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Crop photo' }).getByRole('button', { name: '4:5' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
