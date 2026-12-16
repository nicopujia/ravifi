/**
 * `/settings/notifications`, driven against the real server.
 *
 * A test browser has no push service to register with, so the browser's two push entry points and
 * its permission are stood in for. Everything after them — what is sent, what the server stores,
 * and what the page then claims — is real. No test notification is sent: that would go out to a
 * real push service.
 */
import type { Page } from '@playwright/test';
import { expect, test, registerAndVerify, uniqueUser } from './helpers';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/e2e-';

async function standInForPush(page: Page, permission: NotificationPermission): Promise<void> {
  await page.addInitScript(
    ({ endpoint, answer }) => {
      const read = (key: string): string | null => localStorage.getItem(`e2e-push-${key}`);
      const write = (key: string, value: string): void => {
        localStorage.setItem(`e2e-push-${key}`, value);
      };

      class FakeNotification {
        static get permission(): string {
          return answer === 'denied' ? 'denied' : (read('permission') ?? 'default');
        }
        static requestPermission(): Promise<string> {
          write('permission', answer);
          return Promise.resolve(answer);
        }
      }
      Object.defineProperty(window, 'Notification', { value: FakeNotification });

      const decode = (text: string): ArrayBuffer =>
        Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
          char.charCodeAt(0),
        ).buffer;
      const bytes = (length: number): ArrayBuffer => new Uint8Array(length).fill(4).buffer;

      const subscription = (): unknown => {
        const key = read('key');
        if (key === null) return null;
        return {
          endpoint: `${endpoint}${read('id') ?? ''}`,
          options: { applicationServerKey: decode(key) },
          getKey: (name: string) => bytes(name === 'auth' ? 16 : 65),
          unsubscribe: () => {
            localStorage.removeItem('e2e-push-key');
            return Promise.resolve(true);
          },
        };
      };
      class FakePushManager {
        getSubscription(): Promise<unknown> {
          return Promise.resolve(subscription());
        }
        subscribe(options: { applicationServerKey: string }): Promise<unknown> {
          write('key', options.applicationServerKey);
          write('id', String(Date.now()));
          return Promise.resolve(subscription());
        }
      }
      Object.defineProperty(window, 'PushManager', { value: FakePushManager });
      Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
        value: new FakePushManager(),
      });
    },
    { endpoint: ENDPOINT, answer: permission },
  );
}

async function devices(page: Page): Promise<{ endpoint: string; timeZone: string }[]> {
  const response = await page.request.get('/api/notifications');
  return ((await response.json()) as { devices: { endpoint: string; timeZone: string }[] }).devices;
}

test.describe('notifications', () => {
  test.use({ timezoneId: 'Europe/Madrid' });

  test('turn on, choose how often, and turn off', async ({ page }) => {
    await standInForPush(page, 'granted');
    await registerAndVerify(page, uniqueUser('notify'));

    await page.goto('/settings');
    await page.getByRole('link', { name: /^Notifications/ }).click();
    await expect(page.getByText('Notifications are off on this device.')).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Every month/ })).toBeChecked();

    await page.getByRole('button', { name: 'Turn on notifications' }).click();
    await expect(page.getByText(/Notifications are on for this device\. The next one comes on/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send a test notification' })).toBeVisible();
    expect(await devices(page)).toMatchObject([{ timeZone: 'Europe/Madrid' }]);

    await page.getByRole('radio', { name: /^Every 3 months/ }).check();
    await expect(page.getByText(/(January|April|July|October) 1, \d{4}/)).toBeVisible();

    // Both the device and the choice are remembered by the server, not by the page.
    await page.reload();
    await expect(page.getByText(/Notifications are on for this device/)).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Every 3 months/ })).toBeChecked();

    await page.getByRole('button', { name: 'Turn off notifications' }).click();
    await expect(page.getByText('Notifications are off on this device.')).toBeVisible();
    expect(await devices(page)).toEqual([]);
  });

  test('signing out takes the device off the account', async ({ page }) => {
    const account = uniqueUser('notifyout');
    await standInForPush(page, 'granted');
    await registerAndVerify(page, account);
    await page.goto('/settings/notifications');
    await page.getByRole('button', { name: 'Turn on notifications' }).click();
    await expect(page.getByText(/Notifications are on for this device/)).toBeVisible();

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL((url) => url.pathname === '/');

    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel(/^Password/).fill(account.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/timeline/);
    expect(await devices(page)).toEqual([]);
  });

  test('a refused permission is stated, not hidden', async ({ page }) => {
    await standInForPush(page, 'denied');
    await registerAndVerify(page, uniqueUser('notifyno'));
    await page.goto('/settings/notifications');
    await expect(page.getByText(/Notifications are blocked for Ravifi on this device/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn on notifications' })).toHaveCount(0);
  });
});
