/**
 * Web Push transport (`architecture/09-reminders-and-push.md` § Transport).
 *
 * The transport itself is complete: VAPID details are supplied per call so an invalid test key
 * pair never aborts start-up, and the result is reduced to the two facts the dispatcher needs —
 * did it succeed, and is the installation gone (`404`/`410`).
 *
 * The scheduler and the dispatch loop are the push increment's work.
 */

import webpush from 'web-push';
import type { Config, PushDelivery, PushSendResult, PushTransport } from '../types.js';

interface WebPushError {
  statusCode?: number;
}

export function createPushTransport(config: Config): PushTransport {
  return {
    async send(delivery: PushDelivery): Promise<PushSendResult> {
      try {
        await webpush.sendNotification(
          {
            endpoint: delivery.endpoint,
            keys: { p256dh: delivery.keys.p256dh, auth: delivery.keys.auth },
          },
          JSON.stringify(delivery.payload),
          {
            TTL: delivery.ttlSeconds,
            ...(delivery.topic ? { topic: delivery.topic } : {}),
            vapidDetails: {
              subject: config.vapidSubject,
              publicKey: config.vapidPublicKey,
              privateKey: config.vapidPrivateKey,
            },
          },
        );
        return { ok: true };
      } catch (error) {
        const statusCode = (error as WebPushError).statusCode ?? 0;
        return { ok: false, statusCode, gone: statusCode === 404 || statusCode === 410 };
      }
    },
  };
}
