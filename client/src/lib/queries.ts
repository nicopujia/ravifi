/**
 * Every read the client performs, and the one invalidation rule that keeps the progress views
 * consistent (`architecture/06-client-architecture.md` § Data layer).
 *
 * Query keys come from `QUERY_KEYS` in `@ravifi/shared`, so the server's vocabulary and the
 * client's cache cannot drift apart. Defaults (staleTime, retry, refetch on focus) come from
 * `createQueryClient`; nothing here restates them.
 *
 * There is no per-view refetch. Timeline, compare and charts read the same two queries, and every
 * snapshot, project or import mutation calls {@link useInvalidateProgress}.
 */

import { useCallback } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  type AccountDto,
  type ProjectDto,
  type ProjectResponse,
  type PublicProfileDto,
  type PushSubscriptionDto,
  type PushSubscriptionsResponse,
  type SessionResponse,
  type SnapshotDto,
  type SnapshotsResponse,
} from '@ravifi/shared';
import { ApiError, api } from './api';

/** `GET /api/session` — `account` is `null` for an anonymous visitor, which is not an error. */
export function useSession(): UseQueryResult<{ account: AccountDto | null }> {
  return useQuery({
    queryKey: QUERY_KEYS.session,
    queryFn: () => api.get<SessionResponse>('/api/session'),
  });
}

/**
 * `GET /api/project` — resolves to `null` when the account has no active project.
 *
 * A verified account without a project is an ordinary state (it is what `/setup` exists for), so
 * the documented `404 no_active_project` is data, not a failure. Every other error still throws.
 */
export function useProject(): UseQueryResult<ProjectDto | null> {
  return useQuery({
    queryKey: QUERY_KEYS.project,
    queryFn: async () => {
      try {
        const response = await api.get<ProjectResponse>('/api/project');
        return response.project;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'no_active_project') return null;
        throw error;
      }
    },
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

/** `GET /api/public/profiles/:username` — one request carrying project and snapshots together. */
export function usePublicProfile(username: string): UseQueryResult<PublicProfileDto> {
  return useQuery({
    queryKey: QUERY_KEYS.publicProfile(username),
    queryFn: () =>
      api.get<PublicProfileDto>(`/api/public/profiles/${encodeURIComponent(username)}`),
    enabled: username.trim() !== '',
  });
}

/**
 * `GET /api/push/subscriptions` — the installations this account has registered.
 *
 * `enabled` exists for the app-start time-zone report, which runs on every signed-in screen: a
 * browser that cannot hold a subscription has nothing to reconcile, so it asks nothing.
 */
export function usePushSubscriptions(
  options: { enabled?: boolean } = {},
): UseQueryResult<PushSubscriptionDto[]> {
  return useQuery({
    queryKey: QUERY_KEYS.pushSubscriptions,
    queryFn: async () => {
      const response = await api.get<PushSubscriptionsResponse>('/api/push/subscriptions');
      return response.subscriptions;
    },
    enabled: options.enabled ?? true,
  });
}

/**
 * The single invalidation every snapshot, project and import mutation calls on success.
 *
 * Project and snapshots move together — a project range change re-labels every day number, a
 * snapshot save changes deltas and charts — so they are invalidated as a pair and never
 * separately.
 */
export function useInvalidateProgress(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.project }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.snapshots }),
    ]);
  }, [queryClient]);
}

/** Drops every cached read. Used after sign-out and after account deletion. */
export function useResetQueries(): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    queryClient.clear();
  }, [queryClient]);
}
