/**
 * The Web Push transport.
 *
 * `web-push` encrypts and signs; the request itself is made here, because the dispatcher has to
 * know whether a failed request could have been accepted. A reminder is only retried when it
 * certainly was not.
 */

import webpush from 'web-push';
import type { PushDelivery, PushSendResult, PushTransport, VapidConfig } from '../types.js';

/** For the whole request. Connecting has its own, shorter limit inside `fetch`. */
const SEND_TIMEOUT_MS = 20_000;

/** Failures that happen before a connection exists, so nothing can have been accepted. */
const NEVER_CONNECTED = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** The cause's code and nothing else: a message or a stack can carry the endpoint. */
function failureCode(error: unknown): string {
  const { cause, name } = error as { cause?: { code?: unknown }; name?: unknown };
  return String(cause?.code ?? name ?? 'unknown');
}

export function createPushTransport(vapid: VapidConfig): PushTransport {
  return {
    async send(delivery: PushDelivery): Promise<PushSendResult> {
      try {
        const request = webpush.generateRequestDetails(
          { endpoint: delivery.endpoint, keys: delivery.keys },
          JSON.stringify(delivery.message),
          { TTL: delivery.ttlSeconds, vapidDetails: vapid },
        );
        // `fetch` works this one out itself.
        const { 'Content-Length': _length, ...headers } = request.headers;

        const response = await fetch(request.endpoint, {
          method: 'POST',
          headers: headers as Record<string, string>,
          body: request.body,
          redirect: 'manual',
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        await response.body?.cancel();

        const reason = String(response.status);
        if (response.ok) return { outcome: 'accepted' };
        if (response.status === 404 || response.status === 410) return { outcome: 'gone', reason };
        if (response.status === 429 || response.status >= 500) return { outcome: 'retry', reason };
        return { outcome: 'failed', reason };
      } catch (error) {
        const reason = failureCode(error);
        return { outcome: NEVER_CONNECTED.has(reason) ? 'retry' : 'failed', reason };
      }
    },
  };
}
