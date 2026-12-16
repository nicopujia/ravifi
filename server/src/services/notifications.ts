/**
 * Photo reminders by push notification: which devices get them, how often, and sending them.
 *
 * There is no schedule. Once a minute {@link createReminderDispatcher} asks, for each device,
 * whether today is a reminder day where that device is and whether it is between 10:00 and 22:00
 * there. The device's `handledDate` is what keeps that from sending twice:
 *
 * - A date is claimed, in one `UPDATE`, *before* the notification is sent. A crash at the wrong
 *   moment can therefore lose one reminder but can never repeat one.
 * - A claim is given back only when the push service certainly did not take the message, and then
 *   the next ticks try again until the day's window closes.
 * - Anything that could make an already-past 10:00 look new — turning notifications on, another
 *   frequency, another time zone — claims today as well, so a setting never fires a notification.
 */

import { DateTime } from 'luxon';
import {
  REMINDER_HOUR,
  REMINDER_LAST_HOUR,
  addDays,
  isReminderDay,
  nextReminderDay,
  type DateString,
  type NotificationDeviceDto,
  type NotificationDevicePutRequest,
  type NotificationsResponse,
  type ReminderFrequency,
} from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import type { PushSubscriptionRecord, ReminderCandidate } from '../repositories/index.js';
import type { AccountRow, Deps, PushMessage, PushTransport } from '../types.js';

/** Where a reminder leads: the form it is a reminder to fill in. */
const REMINDER_URL = '/snapshots/new';

/** Devices sent to at once, so one slow push service cannot hold up everybody behind it. */
const DISPATCH_CONCURRENCY = 10;

const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 60 * 60_000;

const TEST_TTL_SECONDS = 5 * 60;

/** The same words for everybody. A notification shows on a lock screen, so it says nothing else. */
export function reminderMessage(date: DateString): PushMessage {
  return {
    title: 'Time for a progress photo',
    body: 'Add a snapshot whenever you are ready.',
    url: REMINDER_URL,
    // One per day: should a push service deliver the same message twice, the second replaces the first.
    tag: `ravifi-reminder-${date}`,
  };
}

const TEST_MESSAGE: PushMessage = {
  title: 'Test notification',
  body: 'Ravifi can reach this device.',
  url: '/settings/notifications',
  tag: 'ravifi-test',
};

/** What the clock on the wall says where the device is, or `null` for a zone that does not exist. */
function localTime(now: Date, timeZone: string): DateTime<true> | null {
  const local = DateTime.fromJSDate(now, { zone: timeZone });
  return local.isValid ? (local as DateTime<true>) : null;
}

function later(a: DateString | null, b: DateString): DateString {
  // `YYYY-MM-DD` sorts as text.
  return a !== null && a > b ? a : b;
}

/**
 * The `handledDate` of a device whose settings change at `now`: once it is past 10:00 there, today
 * is over. It never moves backwards, so flying west into yesterday cannot repeat a reminder.
 */
function settledDate(
  now: Date,
  timeZone: string,
  handledDate: DateString | null,
): DateString | null {
  const local = localTime(now, timeZone);
  if (local === null || local.hour < REMINDER_HOUR) return handledDate;
  return later(handledDate, local.toISODate());
}

function nextReminder(
  now: Date,
  device: PushSubscriptionRecord,
  frequency: ReminderFrequency,
): DateString | null {
  const local = localTime(now, device.timeZone);
  if (local === null) return null;
  const today = local.toISODate();
  const from = local.hour < REMINDER_LAST_HOUR ? today : addDays(today, 1);
  const { handledDate } = device;
  return nextReminderDay(
    handledDate === null ? from : later(from, addDays(handledDate, 1)),
    frequency,
  );
}

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */

export interface NotificationService {
  get(account: AccountRow): NotificationsResponse;
  setFrequency(account: AccountRow, frequency: ReminderFrequency): NotificationsResponse;
  /** Turns this device on, or refreshes its keys and time zone if it already was. */
  putDevice(account: AccountRow, input: NotificationDevicePutRequest): NotificationsResponse;
  removeDevice(account: AccountRow, deviceId: string): void;
  /** The half of signing out that belongs here. An unknown endpoint is nothing to complain about. */
  forgetBrowser(account: AccountRow, endpoint: string): void;
  sendTest(account: AccountRow, deviceId: string): Promise<void>;
}

export function createNotificationService(deps: Deps): NotificationService {
  const { pushSubscriptions, accounts } = deps.repos;

  function requirePush(): PushTransport {
    if (deps.push === null) throw new DomainError('push_unavailable');
    return deps.push;
  }

  function response(account: AccountRow): NotificationsResponse {
    const now = deps.clock.now();
    const frequency = account.reminderFrequency;
    return {
      publicKey: deps.config.vapid?.publicKey ?? null,
      frequency,
      devices: pushSubscriptions.listByAccount(account.id).map(
        (device): NotificationDeviceDto => ({
          id: device.id,
          endpoint: device.endpoint,
          timeZone: device.timeZone,
          nextReminder: nextReminder(now, device, frequency),
        }),
      ),
    };
  }

  return {
    get: response,

    setFrequency(account, frequency) {
      if (frequency === account.reminderFrequency) return response(account);

      return deps.withTransaction(() => {
        const updated = accounts.updateReminderFrequency(account.id, frequency);
        if (!updated) throw new DomainError('not_found');
        const now = deps.clock.now();
        for (const device of pushSubscriptions.listByAccount(account.id)) {
          const date = settledDate(now, device.timeZone, device.handledDate);
          if (date !== null) pushSubscriptions.setHandledDate(account.id, device.id, date);
        }
        return response(updated);
      });
    },

    putDevice(account, input) {
      requirePush();
      if (localTime(deps.clock.now(), input.timeZone) === null) {
        throw new DomainError('validation_failed', { fields: { timeZone: 'time_zone_invalid' } });
      }

      return deps.withTransaction(() => {
        const existing = pushSubscriptions.findByEndpoint(input.endpoint);
        // Fresh keys alone change nothing about when the device hears from us.
        const sameTerms =
          existing?.accountId === account.id && existing.timeZone === input.timeZone;
        const handledDate = existing?.handledDate ?? null;
        pushSubscriptions.upsert(account.id, {
          ...input,
          handledDate: sameTerms
            ? handledDate
            : settledDate(deps.clock.now(), input.timeZone, handledDate),
        });
        return response(account);
      });
    },

    removeDevice(account, deviceId) {
      if (!pushSubscriptions.deleteById(account.id, deviceId)) throw new DomainError('not_found');
    },

    forgetBrowser(account, endpoint) {
      pushSubscriptions.deleteByEndpoint(account.id, endpoint);
    },

    async sendTest(account, deviceId) {
      const push = requirePush();
      const device = pushSubscriptions.findById(account.id, deviceId);
      if (!device) throw new DomainError('not_found');

      const result = await push.send({
        endpoint: device.endpoint,
        keys: device.keys,
        message: TEST_MESSAGE,
        ttlSeconds: TEST_TTL_SECONDS,
      });
      if (result.outcome === 'accepted') return;

      deps.logger.warn({ deviceId, ...result }, 'test notification failed');
      if (result.outcome === 'gone') {
        pushSubscriptions.deleteById(account.id, deviceId);
        throw new DomainError('not_found');
      }
      throw new DomainError('push_failed');
    },
  };
}

/* ------------------------------------------------------------------ *
 * The job
 * ------------------------------------------------------------------ */

/**
 * The body of the `reminder-dispatch` job. The waits between retries live in memory: after a
 * restart a device that was waiting is simply tried again straight away.
 */
export function createReminderDispatcher(deps: Deps): () => Promise<void> {
  const { pushSubscriptions } = deps.repos;
  const retries = new Map<string, { attempts: number; notBeforeMs: number }>();

  async function remind(push: PushTransport, device: ReminderCandidate): Promise<void> {
    const now = deps.clock.now();
    const local = localTime(now, device.timeZone);
    if (local === null) return;

    const date = local.toISODate();
    const due =
      local.hour >= REMINDER_HOUR &&
      local.hour < REMINDER_LAST_HOUR &&
      (device.handledDate === null || device.handledDate < date) &&
      isReminderDay(date, device.frequency);
    if (!due) {
      retries.delete(device.id);
      return;
    }

    const waiting = retries.get(device.id);
    if (waiting !== undefined && now.getTime() < waiting.notBeforeMs) return;
    if (!pushSubscriptions.claimDate(device.accountId, device.id, date)) return;

    const windowEnd = local.set({ hour: REMINDER_LAST_HOUR, minute: 0, second: 0, millisecond: 0 });
    const result = await push.send({
      endpoint: device.endpoint,
      keys: device.keys,
      message: reminderMessage(date),
      // A phone that is off until tonight should not get this morning's reminder at midnight.
      ttlSeconds: Math.ceil((windowEnd.toMillis() - local.toMillis()) / 1000),
    });

    if (result.outcome === 'retry') {
      const attempts = (waiting?.attempts ?? 0) + 1;
      const waitMs = Math.min(RETRY_BASE_MS * 2 ** (attempts - 1), RETRY_MAX_MS);
      retries.set(device.id, { attempts, notBeforeMs: now.getTime() + waitMs });
      pushSubscriptions.releaseDate(device, date);
    } else {
      retries.delete(device.id);
    }
    if (result.outcome === 'gone') pushSubscriptions.deleteById(device.accountId, device.id);
    if (result.outcome !== 'accepted') {
      deps.logger.warn({ deviceId: device.id, ...result }, 'reminder not delivered');
    }
  }

  return async () => {
    const { push } = deps;
    if (push === null) return;

    const devices = pushSubscriptions.listForReminders();
    const known = new Set(devices.map((device) => device.id));
    for (const id of retries.keys()) if (!known.has(id)) retries.delete(id);

    for (let start = 0; start < devices.length; start += DISPATCH_CONCURRENCY) {
      await Promise.all(
        devices.slice(start, start + DISPATCH_CONCURRENCY).map(async (device) => {
          try {
            await remind(push, device);
          } catch (error) {
            deps.logger.error({ deviceId: device.id, err: error }, 'reminder failed');
          }
        }),
      );
    }
  };
}
