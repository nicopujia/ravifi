/**
 * Notifications on this device: whether they are on, and turning them on and off.
 *
 * "On" needs three facts at once, and each is asked for rather than remembered: the browser gave
 * permission, it holds a push subscription made with this server's key, and the server has that
 * same subscription on this account. Anything less reads as off, so the page never claims a
 * notification is coming when none would arrive.
 */

import { useCallback, useEffect, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  type NotificationDeviceDto,
  type NotificationDevicePutRequest,
  type NotificationsResponse,
} from '@ravifi/shared';
import { ApiError, api } from './api';
import { isInstalledDisplayMode } from './install';
import { messageForApiError } from './messages';
import { notificationsQuery } from './queries';

export type PushState =
  /** The server has no push keys. */
  | 'unavailable'
  | 'unsupported'
  /** No support in a browser tab. On an iPhone that changes once the app is installed. */
  | 'not_installed'
  | 'blocked'
  | 'off'
  | 'on';

/** What the browser says about itself. */
export interface BrowserPush {
  supported: boolean;
  installed: boolean;
  permission: NotificationPermission;
  /** `key` is the server key the subscription was made with, as base64url. */
  subscription: { endpoint: string; key: string | null } | null;
}

/**
 * A subscription made with an older server key can never be delivered to again. A browser that
 * will not say which key it used gets the benefit of the doubt.
 */
function usesKey(key: string | null, publicKey: string): boolean {
  return key === null || key === publicKey;
}

export function derivePushState(
  browser: BrowserPush,
  server: NotificationsResponse,
): { state: PushState; device: NotificationDeviceDto | null } {
  const { subscription } = browser;
  if (server.publicKey === null) return { state: 'unavailable', device: null };
  if (!browser.supported) {
    return { state: browser.installed ? 'unsupported' : 'not_installed', device: null };
  }
  if (browser.permission === 'denied') return { state: 'blocked', device: null };

  const device = server.devices.find((entry) => entry.endpoint === subscription?.endpoint) ?? null;
  const on =
    device !== null &&
    browser.permission === 'granted' &&
    subscription !== null &&
    usesKey(subscription.key, server.publicKey);
  return on ? { state: 'on', device } : { state: 'off', device: null };
}

/* ------------------------------------------------------------------ *
 * The browser
 * ------------------------------------------------------------------ */

function pushIsSupported(): boolean {
  return (
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  );
}

export function bytesToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (buffer === null) return null;
  const binary = String.fromCharCode(...new Uint8Array(buffer));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** This browser's push subscription, or `null`. */
async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushIsSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function readBrowser(): Promise<BrowserPush> {
  const supported = pushIsSupported();
  const subscription = await currentSubscription().catch(() => null);
  return {
    supported,
    installed: isInstalledDisplayMode(),
    permission: supported ? Notification.permission : 'default',
    subscription: subscription && {
      endpoint: subscription.endpoint,
      key: bytesToBase64Url(subscription.options.applicationServerKey),
    },
  };
}

function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Tells the server about `subscription` and where this device is, and keeps its answer. */
async function report(queryClient: QueryClient, subscription: PushSubscription): Promise<void> {
  const body: NotificationDevicePutRequest = {
    endpoint: subscription.endpoint,
    keys: {
      p256dh: bytesToBase64Url(subscription.getKey('p256dh')) ?? '',
      auth: bytesToBase64Url(subscription.getKey('auth')) ?? '',
    },
    timeZone: timeZone(),
  };
  const response = await api.put<NotificationsResponse>('/api/notifications/devices', body);
  queryClient.setQueryData(QUERY_KEYS.notifications, response);
}

/** True while {@link subscribe} runs, so the report below leaves its subscription alone. */
let subscribing = false;

async function subscribe(queryClient: QueryClient, publicKey: string): Promise<void> {
  subscribing = true;
  try {
    if ((await navigator.serviceWorker.getRegistration()) === undefined) {
      throw new Error('No service worker is registered.');
    }
    const { pushManager } = await navigator.serviceWorker.ready;
    let subscription = await pushManager.getSubscription();
    if (
      subscription &&
      !usesKey(bytesToBase64Url(subscription.options.applicationServerKey), publicKey)
    ) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    });
    await report(queryClient, subscription);
  } finally {
    subscribing = false;
  }
}

/* ------------------------------------------------------------------ *
 * App start and sign-out
 * ------------------------------------------------------------------ */

/**
 * Keeps the server's record of this device true, on every start of the signed-in app:
 *
 * - a device that moved reports its new time zone, so 10:00 stays 10:00 where it is; and
 * - a subscription this account does not know was left by somebody who used this browser before.
 *   It is dropped, so their reminders stop appearing here.
 */
export function usePushReport(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    async function run(): Promise<void> {
      const subscription = await currentSubscription();
      if (subscription === null) return;
      const { devices } = await queryClient.fetchQuery(notificationsQuery);
      if (subscribing) return;
      const device = devices.find((entry) => entry.endpoint === subscription.endpoint);
      if (device === undefined) await subscription.unsubscribe();
      else if (device.timeZone !== timeZone()) await report(queryClient, subscription);
    }
    // Nothing a person could act on; the next start tries again.
    run().catch(() => undefined);
  }, [queryClient]);
}

/** Signs out, taking this device off the account's notifications with it. */
export async function signOut(): Promise<void> {
  const subscription = await currentSubscription().catch(() => null);
  await api.post('/api/auth/sign-out', subscription ? { endpoint: subscription.endpoint } : undefined);
  // The server has already forgotten it; this only tidies up the browser.
  subscription?.unsubscribe().catch(() => undefined);
}

/* ------------------------------------------------------------------ *
 * The settings page
 * ------------------------------------------------------------------ */

/**
 * A new release's service worker waits until every Ravifi window closes, and until then the old
 * one receives the pushes, possibly without knowing what to do with them. Opening this page lets
 * the new one take over. `registerSW` reloads the page when that happens, so it is done on
 * arrival and not in the middle of a button press.
 */
function useNewestWorker(): void {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    let registration: ServiceWorkerRegistration | undefined;
    let stopped = false;

    function promote(): void {
      if (stopped) return;
      registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
      registration?.installing?.addEventListener('statechange', promote);
    }

    navigator.serviceWorker.getRegistration().then(
      (found) => {
        registration = found;
        registration?.addEventListener('updatefound', promote);
        promote();
      },
      () => undefined,
    );
    return () => {
      stopped = true;
      registration?.removeEventListener('updatefound', promote);
    };
  }, []);
}

export interface PushDevice {
  /** `null` until the browser has answered. */
  state: PushState | null;
  device: NotificationDeviceDto | null;
  busy: 'switch' | 'test' | null;
  error: string | null;
  /** The push service accepted the last test. */
  testSent: boolean;
  turnOn(): Promise<void>;
  turnOff(): Promise<void>;
  sendTest(): Promise<void>;
}

export function usePushDevice(server: NotificationsResponse): PushDevice {
  const queryClient = useQueryClient();
  const [browser, setBrowser] = useState<BrowserPush | null>(null);
  const [busy, setBusy] = useState<PushDevice['busy']>(null);
  const [error, setError] = useState<string | null>(null);
  const [testSent, setTestSent] = useState(false);
  useNewestWorker();

  const refresh = useCallback(async () => {
    setBrowser(await readBrowser());
  }, []);

  // Coming back to the page covers a permission changed in the device's own settings.
  useEffect(() => {
    void refresh();
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const { state, device } =
    browser === null ? { state: null, device: null } : derivePushState(browser, server);

  async function run(kind: 'switch' | 'test', action: () => Promise<void>): Promise<void> {
    setBusy(kind);
    setError(null);
    setTestSent(false);
    try {
      await action();
    } catch (caught) {
      setError(
        caught instanceof DOMException
          ? 'This browser could not register for notifications. Check your connection and try again.'
          : messageForApiError(caught),
      );
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  /** The device is missing on the server. Reading the list again makes the page say "off". */
  async function reload(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.notifications });
  }

  return {
    state,
    device,
    busy,
    error,
    testSent,

    turnOn: () =>
      run('switch', async () => {
        // First, while the press of the button still counts as the reason for asking.
        const permission = await Notification.requestPermission();
        if (permission === 'default') {
          setError('Notifications stay off until you allow them when this device asks.');
        }
        if (permission !== 'granted' || server.publicKey === null) return;
        await subscribe(queryClient, server.publicKey);
      }),

    turnOff: () =>
      run('switch', async () => {
        if (device === null) return;
        try {
          await api.del(`/api/notifications/devices/${device.id}`);
        } catch (caught) {
          if (!(caught instanceof ApiError && caught.code === 'not_found')) throw caught;
        }
        await (await currentSubscription())?.unsubscribe().catch(() => undefined);
        await reload();
      }),

    sendTest: () =>
      run('test', async () => {
        if (device === null) return;
        try {
          await api.post(`/api/notifications/devices/${device.id}/test`);
          setTestSent(true);
        } catch (caught) {
          if (!(caught instanceof ApiError && caught.code === 'not_found')) throw caught;
          setError('This device was no longer registered, so notifications are off. Turn them on again.');
          await reload();
        }
      }),
  };
}
