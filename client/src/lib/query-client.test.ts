/**
 * The query client's write policy.
 *
 * `functional/06-public-experience-and-pwa.md` § Connectivity and offline state requires that an
 * offline create/edit/delete/import/export **fail visibly** and that nothing is queued for later
 * synchronization. TanStack Query's default `networkMode: 'online'` does the opposite: it parks
 * the mutation as `isPaused` — no request, no error, a pending spinner — and replays it from the
 * mutation cache as soon as connectivity returns. These tests pin the policy that prevents that.
 */

import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';

import { createQueryClient } from './query-client';

afterEach(() => {
  onlineManager.setOnline(true);
});

/** Runs one mutation through an observer, exactly as a component would. */
async function runMutation(
  client: ReturnType<typeof createQueryClient>,
  mutationFn: () => Promise<unknown>,
): Promise<{ calls: number; result: PromiseSettledResult<unknown> }> {
  const calls = { count: 0 };
  const observer = new MutationObserver(client, {
    mutationFn: async () => {
      calls.count += 1;
      return mutationFn();
    },
  });
  const settled = await Promise.race([
    observer.mutate().then(
      (value): PromiseSettledResult<unknown> => ({ status: 'fulfilled', value }),
      (reason: unknown): PromiseSettledResult<unknown> => ({ status: 'rejected', reason }),
    ),
    // A paused mutation never settles, so the race needs a loser to prove it.
    new Promise<PromiseSettledResult<unknown>>((resolve) => {
      setTimeout(() => {
        resolve({ status: 'rejected', reason: new Error('PAUSED: never settled') });
      }, 50);
    }),
  ]);
  return { calls: calls.count, result: settled };
}

describe('mutation defaults', () => {
  it('declares the write policy the offline rule depends on', () => {
    const defaults = createQueryClient().getDefaultOptions().mutations;
    expect(defaults?.retry).toBe(false);
    // Anything other than 'always' reintroduces the paused-mutation queue.
    expect(defaults?.networkMode).toBe('always');
  });

  it('fails an offline write instead of pausing it', async () => {
    const client = createQueryClient();
    onlineManager.setOnline(false);

    const { calls, result } = await runMutation(client, () => {
      return Promise.reject(new Error('The browser reports no network connection.'));
    });

    // The request was attempted and the failure reached the caller: a visible failure, not a
    // spinner that never resolves.
    expect(calls).toBe(1);
    expect(result.status).toBe('rejected');
    expect(client.getMutationCache().getAll().some((m) => m.state.isPaused)).toBe(false);
  });

  it('never replays a failed offline write when the connection returns', async () => {
    const client = createQueryClient();
    onlineManager.setOnline(false);

    let attempts = 0;
    await runMutation(client, () => {
      attempts += 1;
      return Promise.reject(new Error('offline'));
    });
    expect(attempts).toBe(1);

    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await new Promise((resolve) => setTimeout(resolve, 20));

    // The client holds a cache, never a queue.
    expect(attempts).toBe(1);
  });
});
