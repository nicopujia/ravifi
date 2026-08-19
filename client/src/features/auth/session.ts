/**
 * What the client does with the account projection a successful auth response carries.
 *
 * Two rules live here:
 *
 * 1. A signed-in state is adopted only from a 2xx body. {@link useAdoptSession} drops every cached
 *    read first — anything cached belonged to the previous visitor — and then seeds `['session']`
 *    with the account the server just returned, so no view has to guess while `GET /api/session`
 *    is in flight.
 * 2. Where a fresh session belongs is decided from that same projection rather than by bouncing
 *    through the guards: an unverified account goes to `/verify-email`, a verified account with no
 *    project to `/setup`, and everyone else to the timeline
 *    (`architecture/06-client-architecture.md` § Route table).
 */

import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS, type AccountDto, type SessionResponse } from '@ravifi/shared';

/** Replaces whatever the cache held with the account the server just confirmed. */
export function useAdoptSession(): (account: AccountDto) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (account: AccountDto) => {
      // A new session may belong to a different account than the one the cache was filled for.
      queryClient.clear();
      queryClient.setQueryData<SessionResponse>(QUERY_KEYS.session, { account });
    },
    [queryClient],
  );
}

/** The first route this account can actually use. */
export function destinationFor(account: AccountDto): string {
  if (!account.emailVerified) return '/verify-email';
  if (!account.hasProject) return '/setup';
  return '/timeline';
}

/** The `state` a guard attaches when it sends an anonymous visitor to sign in. */
export function returnPathFrom(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null;
  const from = (state as { from?: unknown }).from;
  // Only an in-app absolute path is followed: an off-site value would be an open redirect.
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) return null;
  return from;
}
