/**
 * Every read the client performs, and the one invalidation rule that keeps the progress views
 * consistent (`architecture/06-client-architecture.md` § Data layer).
 *
 * Query keys come from `QUERY_KEYS` in `@ravifi/shared`, so the server's vocabulary and the
 * client's cache cannot drift apart. Defaults (staleTime, retry, refetch on focus) come from
 * `createQueryClient`; nothing here restates them.
 *
 * There is no per-view refetch. Timeline, compare and charts read the same query, and every
 * snapshot or import mutation calls {@link useInvalidateProgress}.
 */

import { useCallback } from 'react';
import { queryOptions, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  type AccountDto,
  type NotificationsResponse,
  type PublicProfileDto,
  type SessionResponse,
  type SnapshotDto,
  type SnapshotsResponse,
} from '@ravifi/shared';
import { api } from './api';

/** `GET /api/session` — `account` is `null` for an anonymous visitor, which is not an error. */
export function useSession(): UseQueryResult<{ account: AccountDto | null }> {
  return useQuery({
    queryKey: QUERY_KEYS.session,
    queryFn: () => api.get<SessionResponse>('/api/session'),
  });
}

/** `GET /api/snapshots` — the complete list, newest first, notes included, no pagination. */
export function useSnapshots(): UseQueryResult<SnapshotDto[]> {
  return useQuery({
    queryKey: QUERY_KEYS.snapshots,
    queryFn: async () => {
      const response = await api.get<SnapshotsResponse>('/api/snapshots');
      return response.snapshots;
    },
  });
}

/** `GET /api/notifications` — shared by the settings page and the report made at app start. */
export const notificationsQuery = queryOptions({
  queryKey: QUERY_KEYS.notifications,
  queryFn: () => api.get<NotificationsResponse>('/api/notifications'),
});

export function useNotifications(): UseQueryResult<NotificationsResponse> {
  return useQuery(notificationsQuery);
}

/** `GET /api/public/profiles/:username` — one request carrying the whole journal. */
export function usePublicProfile(username: string): UseQueryResult<PublicProfileDto> {
  return useQuery({
    queryKey: QUERY_KEYS.publicProfile(username),
    queryFn: () =>
      api.get<PublicProfileDto>(`/api/public/profiles/${encodeURIComponent(username)}`),
    enabled: username.trim() !== '',
  });
}

/** The single invalidation every snapshot and import mutation calls on success. */
export function useInvalidateProgress(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.snapshots }),
    [queryClient],
  );
}

/** Drops every cached read. Used after sign-out and after account deletion. */
export function useResetQueries(): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    queryClient.clear();
  }, [queryClient]);
}
