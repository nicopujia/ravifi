/**
 * Push-subscription use cases (`functional/05-reminders.md` § Enabling notifications,
 * `architecture/09-reminders-and-push.md` § Installation identity).
 *
 * One row is one installation and the push `endpoint` is its identity, so `PUT` is an upsert on
 * the endpoint: re-subscribing after a browser key rotation updates the same installation instead
 * of creating a second one that would deliver twice.
 *
 * Recomputation is triggered from here, but only for the three changes that can move a schedule —
 * a new installation, an enable, a new time zone. An unconditional recompute would be worse than
 * redundant: it re-evaluates today's already-due rows as `suppressed`, so a client that `PUT`s its
 * subscription on every app start could silently cancel the notification it is about to receive.
 */

import type {
  PushSubscriptionDto,
  PushSubscriptionPatchRequest,
  PushSubscriptionPutRequest,
} from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { toPushSubscriptionDto } from '../repositories/index.js';
import type { Deps } from '../types.js';
import { isValidTimeZone, recomputeSchedule } from './reminders.js';

export interface PushService {
  /** The VAPID application server key the browser needs to subscribe. */
  publicKey(): string;
  list(accountId: string): PushSubscriptionDto[];
  /** Upsert keyed by `endpoint`; enabled state of an existing installation is preserved. */
  subscribe(accountId: string, input: PushSubscriptionPutRequest): PushSubscriptionDto;
  patch(
    accountId: string,
    subscriptionId: string,
    patch: PushSubscriptionPatchRequest,
  ): PushSubscriptionDto;
  remove(accountId: string, subscriptionId: string): void;
}

/**
 * The shared schema accepts any IANA-shaped string; only the zone database can say whether it
 * names a real zone, and scheduling cannot proceed without one.
 */
function assertTimeZone(timeZone: string): void {
  if (isValidTimeZone(timeZone)) return;
  throw new DomainError('validation_failed', {
    fields: { timeZone: 'time_zone_invalid' },
    message: 'That time zone is not recognised.',
  });
}

export function createPushService(deps: Deps): PushService {
  return {
    publicKey() {
      return deps.config.vapidPublicKey;
    },

    list(accountId) {
      return deps.repos.pushSubscriptions.listByAccount(accountId).map(toPushSubscriptionDto);
    },

    subscribe(accountId, input) {
      assertTimeZone(input.timeZone);

      return deps.withTransaction(() => {
        const previous = deps.repos.pushSubscriptions
          .listByAccount(accountId)
          .find((candidate) => candidate.endpoint === input.endpoint);

        const record = deps.repos.pushSubscriptions.upsertByEndpoint(accountId, {
          endpoint: input.endpoint,
          keys: input.keys,
          timeZone: input.timeZone,
        });

        if (!previous) {
          // The endpoint is new to this account. If the same browser was previously signed in as
          // somebody else, the row survives the account change and its schedule must not.
          deps.repos.reminderSchedule.deleteBySubscription(record.id);
        }

        if (!previous || previous.timeZone !== input.timeZone) {
          recomputeSchedule(deps, accountId);
        }

        return toPushSubscriptionDto(record);
      });
    },

    patch(accountId, subscriptionId, patch) {
      if (patch.timeZone !== undefined) assertTimeZone(patch.timeZone);

      return deps.withTransaction(() => {
        const existing = deps.repos.pushSubscriptions.findById(accountId, subscriptionId);
        if (!existing) throw new DomainError('not_found');

        const updated = deps.repos.pushSubscriptions.update(accountId, subscriptionId, {
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.timeZone !== undefined ? { timeZone: patch.timeZone } : {}),
        });
        if (!updated) throw new DomainError('not_found');

        const enablementChanged =
          patch.enabled !== undefined && patch.enabled !== existing.enabled;
        const zoneChanged = patch.timeZone !== undefined && patch.timeZone !== existing.timeZone;
        if (enablementChanged || zoneChanged) recomputeSchedule(deps, accountId);

        return toPushSubscriptionDto(updated);
      });
    },

    remove(accountId, subscriptionId) {
      deps.withTransaction(() => {
        // Schedule rows cascade with the installation, so removal needs no recomputation.
        if (!deps.repos.pushSubscriptions.deleteById(accountId, subscriptionId)) {
          throw new DomainError('not_found');
        }
      });
    },
  };
}
