/**
 * `MemoryPush` — records deliveries and can be told to answer a given status for one endpoint, so
 * subscription pruning (`410`) and backoff (`500`) are covered without a push service
 * (`architecture/13-testing-strategy.md` § Layer 2).
 */

import type { PushDelivery, PushSendResult, PushTransport } from '../../src/types.js';

export class MemoryPush implements PushTransport {
  readonly sent: PushDelivery[] = [];
  private readonly failures = new Map<string, number>();

  failWith(endpoint: string, statusCode: number): void {
    this.failures.set(endpoint, statusCode);
  }

  succeedFor(endpoint: string): void {
    this.failures.delete(endpoint);
  }

  async send(delivery: PushDelivery): Promise<PushSendResult> {
    this.sent.push(delivery);
    const statusCode = this.failures.get(delivery.endpoint);
    if (statusCode === undefined) return { ok: true };
    return { ok: false, statusCode, gone: statusCode === 404 || statusCode === 410 };
  }

  deliveriesTo(endpoint: string): PushDelivery[] {
    return this.sent.filter((delivery) => delivery.endpoint === endpoint);
  }

  clear(): void {
    this.sent.length = 0;
    this.failures.clear();
  }
}
