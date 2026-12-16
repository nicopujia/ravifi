/**
 * `MemoryPush` — records every delivery and answers whatever a test told it to for an endpoint, so
 * no test ever talks to a push service.
 */

import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import type { NotificationDevicePutRequest } from '@ravifi/shared';
import type { PushDelivery, PushSendResult, PushTransport, VapidConfig } from '../../src/types.js';

type Answer = PushSendResult | (() => Promise<PushSendResult>);

export class MemoryPush implements PushTransport {
  readonly sent: PushDelivery[] = [];
  private readonly answers = new Map<string, Answer>();

  answer(endpoint: string, answer: Answer): void {
    this.answers.set(endpoint, answer);
  }

  async send(delivery: PushDelivery): Promise<PushSendResult> {
    this.sent.push(delivery);
    const answer = this.answers.get(delivery.endpoint) ?? { outcome: 'accepted' };
    return typeof answer === 'function' ? answer() : answer;
  }

  countTo(endpoint: string): number {
    return this.sent.filter((delivery) => delivery.endpoint === endpoint).length;
  }
}

/** A fresh pair per call, so nothing here can be mistaken for a real server's keys. */
export function generateVapid(): VapidConfig {
  return { ...webpush.generateVAPIDKeys(), subject: 'mailto:support@example.test' };
}

/** Real key material, because the real transport encrypts with it. */
export function fixtureDevice(name: string, timeZone = 'UTC'): NotificationDevicePutRequest {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    keys: {
      p256dh: createECDH('prime256v1').generateKeys('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
    timeZone,
  };
}
