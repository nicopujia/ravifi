/**
 * The one TanStack Query client (`architecture/06-client-architecture.md` § Data layer).
 *
 * Queries are cheap to refetch and the server is the source of truth, so they go stale after 30
 * seconds, retry once and refetch when the window regains focus.
 *
 * Mutations do **not** retry. A write that failed must surface to the person who asked for it;
 * repeating it silently is how a duplicate snapshot or a second deletion happens. There is no
 * persisted cache and no offline queue: the client holds cache, never a queue
 * (`functional/06` § Connectivity and offline state).
 */

import { QueryClient } from '@tanstack/react-query';

export const QUERY_STALE_TIME_MS = 30_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: QUERY_STALE_TIME_MS,
        retry: 1,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: false,
        // `networkMode: 'always'` (TanStack's default is 'online') is what keeps the promise in
        // the doc comment above. Left on 'online', an offline mutation is never sent, sits in the
        // cache as `isPaused` with no error, and is replayed by `resumePausedMutations()` when the
        // connection returns — an offline queue, which `functional/06` § Connectivity and offline
        // state forbids. On 'always' the request is attempted, `api.ts` rejects it immediately
        // with a NetworkError, and the caller shows a visible failure.
        networkMode: 'always',
      },
    },
  });
}
