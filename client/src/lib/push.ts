/**
 * Reminder enablement, derived from real browser state and the server's record — never assumed
 * (`architecture/09-reminders-and-push.md` § Enablement state in the client,
 * `functional/05-reminders.md` § Enabling notifications).
 *
 * The six states are the whole vocabulary the reminders view renders from. `enabled` requires two
 * independent facts to be true at once: the browser holds a `PushSubscription`, and the server
 * holds an enabled record for that same endpoint. Anything less is `disabled`, so no code path can
 * tell a person reminders are on when nothing would arrive.
 *
 * Every installation reports its IANA time zone when it subscribes and on every app start; the
 * schedule is computed server-side from that zone.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  type PushPublicKeyResponse,
  type PushSubscriptionDto,
  type PushSubscriptionResponse,
} from '@ravifi/shared';
import { ApiError, NetworkError, api } from './api';
import { isInstalledDisplayMode } from './install';
import { messageForApiError } from './messages';
import { usePushSubscriptions } from './queries';

export type PushState =
  | 'unsupported'
  | 'not_installed'
  | 'permission_default'
  | 'permission_denied'
  | 'enabled'
  | 'disabled';

export interface PushEnablement {
  state: PushState;
  busy: boolean;
  error: string | null;
  refresh(): Promise<void>;
  enable(): Promise<void>;
  disable(): Promise<void>;
  /** The IANA zone this installation reports, e.g. `Europe/Madrid`. */
  timeZone: string;
}

/* ------------------------------------------------------------------ *
 * Capability and key helpers
 * ------------------------------------------------------------------ */

function pushIsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function resolveTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const normalized = (value + padding).replaceAll('-', '+').replaceAll('_', '/');
  const raw = atob(normalized);
  // Backed by a plain `ArrayBuffer`, which is what `applicationServerKey` accepts.
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

function bytesToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function sameKey(existing: ArrayBuffer | null | undefined, wanted: Uint8Array<ArrayBuffer>): boolean {
  if (!existing) return false;
  const current = new Uint8Array(existing);
  if (current.length !== wanted.length) return false;
  return current.every((byte, index) => byte === wanted[index]);
}

/* ------------------------------------------------------------------ *
 * State derivation
 * ------------------------------------------------------------------ */

/** The part of the state that needs no async work; `null` means "the async part decides". */
function synchronousState(): PushState | null {
  if (!pushIsSupported()) return 'unsupported';
  // Reminders belong to an installation, so a browser tab has nothing to enable.
  if (!isInstalledDisplayMode()) return 'not_installed';
  if (Notification.permission === 'denied') return 'permission_denied';
  if (Notification.permission === 'default') return 'permission_default';
  return null;
}

interface DerivedState {
  state: PushState;
  /** The server record matching the browser's current subscription, when there is one. */
  record: PushSubscriptionDto | null;
}

async function deriveState(subscriptions: PushSubscriptionDto[] | undefined): Promise<DerivedState> {
  const early = synchronousState();
  if (early !== null) return { state: early, record: null };

  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return { state: 'disabled', record: null };

  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return { state: 'disabled', record: null };

  const record = subscriptions?.find((entry) => entry.endpoint === subscription.endpoint) ?? null;
  if (!record) return { state: 'disabled', record: null };

  return { state: record.enabled ? 'enabled' : 'disabled', record };
}

function messageForPushError(error: unknown): string {
  if (error instanceof ApiError || error instanceof NetworkError) return messageForApiError(error);
  if (error instanceof DOMException) {
    return 'This browser refused to create a notification subscription. Try again, or check your notification settings.';
  }
  return messageForApiError(error);
}

/* ------------------------------------------------------------------ *
 * The hooks
 * ------------------------------------------------------------------ */

/**
 * Endpoints whose time zone has already been reported in this browsing session, keyed by endpoint.
 *
 * It is module-level because two hooks now share the fact — {@link usePushTimeZoneReport}, which
 * may be mounted on any signed-in screen, and {@link usePushEnablement}, which sends the zone with
 * the subscribe request — and "already reported" is a property of the installation, not of a
 * component instance.
 */
const reportedZones = new Map<string, string>();

/**
 * Whether this app start owes the server a time-zone report for the installation it is running on.
 *
 * Pure so the rule is testable without a browser: only an *enabled* installation is scheduled at
 * all, only a genuinely different zone is worth a request, and each zone is reported once per
 * session per endpoint.
 */
export function shouldReportTimeZone(
  derived: { state: PushState; record: PushSubscriptionDto | null },
  timeZone: string,
  reported: ReadonlyMap<string, string> = reportedZones,
): boolean {
  const record = derived.record;
  if (!record || derived.state !== 'enabled') return false;
  if (record.timeZone === timeZone) return false;
  return reported.get(record.endpoint) !== timeZone;
}

/**
 * Report this installation's time zone to the server on app start, and return it.
 *
 * `functional/05` § Delivery time and local time: an enabled installation's notifications follow
 * the zone that installation is *currently* in, and Ravifi has to notice when it changes.
 * `architecture/09` § Installation identity fixes the mechanism — "the client reports it on
 * subscribe and on every app start" — so this cannot live only on the reminders settings screen:
 * a person who moves time zones and then uses nothing but the timeline would keep getting the
 * 8:00 AM push in the zone they left. {@link AppShell} mounts it once for every signed-in route,
 * and {@link usePushEnablement} calls it so the settings screen behaves exactly as before.
 *
 * A browser that cannot hold a subscription at all (not installed, unsupported, permission not
 * granted) has nothing to reconcile and asks the server nothing.
 */
export function usePushTimeZoneReport(): string {
  const queryClient = useQueryClient();
  const timeZone = useMemo(resolveTimeZone, []);
  const [couldBeSubscribed] = useState(() => synchronousState() === null);
  const subscriptions = usePushSubscriptions({ enabled: couldBeSubscribed }).data;

  const invalidateSubscriptions = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.pushSubscriptions });
  }, [queryClient]);

  useEffect(() => {
    let cancelled = false;

    async function reportTimeZone(): Promise<void> {
      const derived = await deriveState(subscriptions);
      if (cancelled) return;
      const record = derived.record;
      if (!shouldReportTimeZone(derived, timeZone) || !record) return;
      reportedZones.set(record.endpoint, timeZone);
      try {
        await api.patch<PushSubscriptionResponse>(`/api/push/subscriptions/${record.id}`, {
          timeZone,
        });
        await invalidateSubscriptions();
      } catch {
        // A failed time-zone report is not something to interrupt the person with; the schedule
        // keeps using the stored zone until the next start.
        reportedZones.delete(record.endpoint);
      }
    }

    void reportTimeZone();
    return () => {
      cancelled = true;
    };
  }, [invalidateSubscriptions, subscriptions, timeZone]);

  return timeZone;
}

export function usePushEnablement(): PushEnablement {
  const queryClient = useQueryClient();
  const subscriptionsQuery = usePushSubscriptions();
  const subscriptions = subscriptionsQuery.data;

  const timeZone = usePushTimeZoneReport();
  const [state, setState] = useState<PushState>(() => synchronousState() ?? 'disabled');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // `refresh`, `enable` and `disable` are stable identities a caller can safely put in an effect,
  // so the query handle and its data are read through refs rather than through dependencies.
  const refetchRef = useRef(subscriptionsQuery.refetch);
  refetchRef.current = subscriptionsQuery.refetch;
  const subscriptionsRef = useRef<PushSubscriptionDto[] | undefined>(subscriptions);
  subscriptionsRef.current = subscriptions;

  const apply = useCallback(
    async (list: PushSubscriptionDto[] | undefined): Promise<DerivedState> => {
      const derived = await deriveState(list);
      setState(derived.state);
      return derived;
    },
    [],
  );

  const invalidateSubscriptions = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.pushSubscriptions });
  }, [queryClient]);

  const refresh = useCallback(async () => {
    const result = await refetchRef.current();
    await apply(result.data);
  }, [apply]);

  // Re-derive whenever the server's list changes, including its first arrival.
  useEffect(() => {
    void apply(subscriptions);
  }, [apply, subscriptions]);

  const enable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      if (!pushIsSupported()) {
        setState('unsupported');
        return;
      }
      if (!isInstalledDisplayMode()) {
        setState('not_installed');
        return;
      }

      const permission =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission;

      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'permission_denied' : 'permission_default');
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const { publicKey } = await api.get<PushPublicKeyResponse>('/api/push/public-key');
      const applicationServerKey = base64UrlToBytes(publicKey);

      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
        // The VAPID key rotated: the old subscription can never be delivered to again.
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });

      const p256dh = bytesToBase64Url(subscription.getKey('p256dh'));
      const auth = bytesToBase64Url(subscription.getKey('auth'));
      if (!p256dh || !auth) {
        setError('This browser did not provide the keys needed to send notifications.');
        setState('disabled');
        return;
      }

      const put = await api.put<PushSubscriptionResponse>('/api/push/subscriptions', {
        endpoint: subscription.endpoint,
        keys: { p256dh, auth },
        timeZone,
      });

      // `PUT` is an upsert that preserves the stored enabled flag, so an installation that was
      // switched off before must be switched back on explicitly.
      if (!put.subscription.enabled) {
        await api.patch<PushSubscriptionResponse>(
          `/api/push/subscriptions/${put.subscription.id}`,
          { enabled: true },
        );
      }

      reportedZones.set(subscription.endpoint, timeZone);
      await invalidateSubscriptions();
      await refresh();
    } catch (caught) {
      setError(messageForPushError(caught));
      // Never leave the UI claiming success after a failure: re-derive from what is actually true.
      await apply(subscriptionsRef.current).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }, [apply, invalidateSubscriptions, refresh, timeZone]);

  const disable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const registration = pushIsSupported()
        ? await navigator.serviceWorker.getRegistration()
        : undefined;
      const subscription = registration ? await registration.pushManager.getSubscription() : null;

      const endpoint = subscription?.endpoint;
      const record = endpoint
        ? (subscriptionsRef.current?.find((entry) => entry.endpoint === endpoint) ?? null)
        : null;

      if (record) await api.del(`/api/push/subscriptions/${record.id}`);
      if (subscription) await subscription.unsubscribe();
      if (endpoint) reportedZones.delete(endpoint);

      await invalidateSubscriptions();
      await refresh();
    } catch (caught) {
      setError(messageForPushError(caught));
      await apply(subscriptionsRef.current).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }, [apply, invalidateSubscriptions, refresh]);

  return { state, busy, error, refresh, enable, disable, timeZone };
}
