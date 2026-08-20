/**
 * Layer 3 of `.jri/specs/architecture/13-testing-strategy.md`.
 *
 * Deliberately few, deliberately mobile-viewport-first, against a real build. These cover the
 * things no unit or API test can reach: effects, focus, the file chooser, the router blocker, and
 * what a person actually sees.
 */
import { expect, test } from './helpers';

test.describe('the public entrance', () => {
  test('the landing page describes the product and offers plain navigation', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Ravifi', level: 1 })).toBeVisible();

    // Navigation, not conversion: both are ordinary links, and neither is a button competing
    // for a conversion.
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Create account' })).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in|create account/i })).toHaveCount(0);

    // The support address is shown in the page itself; the plain shell's footer repeats it, and
    // both must be ordinary `mailto:` links.
    const support = page.getByRole('link', { name: 'nicolas+ravifi@pujia.ar' });
    await expect(main.getByRole('link', { name: 'nicolas+ravifi@pujia.ar' })).toBeVisible();
    for (const link of await support.all()) {
      await expect(link).toHaveAttribute('href', 'mailto:nicolas+ravifi@pujia.ar');
    }

    // `functional/06` forbids hype, testimonials, pricing rhetoric and fitness slogans.
    const body = ((await page.textContent('body')) ?? '').toLowerCase();
    for (const banned of [
      'unlock',
      'transform your body',
      'crush',
      'beast',
      'no excuses',
      'testimonial',
      'free trial',
      'sign up now',
      'get started today',
      'revolutionary',
      'the best way',
    ]) {
      expect(body, `landing copy must not contain "${banned}"`).not.toContain(banned);
    }
  });

  test('the page does not scroll horizontally on a phone', async ({ page }) => {
    await page.goto('/');
    // The route chunk is lazily loaded: measure the page, not the Suspense fallback.
    await expect(page.getByRole('heading', { name: 'Ravifi', level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
