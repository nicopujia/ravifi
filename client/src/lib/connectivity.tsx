/**
 * The client's single source of connectivity truth
 * (`architecture/06-client-architecture.md` § Connectivity surface).
 *
 * It combines three signals, because no one of them is reliable on its own:
 *
 * - `navigator.onLine`, which is what the platform believes;
 * - the `online` / `offline` events, which several platforms fire late;
 * - the most recent {@link NetworkError}, which is the only proof that a real request failed.
 *
 * Components never read `navigator.onLine`. They read this, so the offline surface, the disabled
 * actions and the retry copy all agree (`functional/06` § Connectivity and offline state).
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { subscribeToNetworkErrors } from './api';

export interface Connectivity {
  /** The platform's view of the connection. */
  online: boolean;
  /** A request failed to reach the server and nothing has succeeded since. */
  recentFailure: boolean;
  /** Record a {@link NetworkError} a caller handled itself. */
  noteNetworkError(): void;
  /** Clear the failure flag after a request succeeds, or when the user dismisses the notice. */
  clearFailure(): void;
}

const ConnectivityContext = createContext<Connectivity | null>(null);

function readOnline(): boolean {
  // Anything that cannot answer is treated as online: claiming "offline" without evidence would
  // disable the whole product.
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function ConnectivityProvider(props: { children: ReactNode }): ReactElement {
  const [online, setOnline] = useState<boolean>(readOnline);
  const [recentFailure, setRecentFailure] = useState(false);

  const noteNetworkError = useCallback(() => {
    setRecentFailure(true);
    // A failed request is evidence the platform flag may be stale, but it is not proof the
    // connection is gone; `online` keeps reporting what the platform says.
    setOnline(readOnline());
  }, []);

  const clearFailure = useCallback(() => {
    setRecentFailure(false);
  }, []);

  useEffect(() => {
    const handleOnline = (): void => {
      setOnline(true);
      // Coming back online retires the stale failure; the next request decides the new truth.
      setRecentFailure(false);
    };
    const handleOffline = (): void => {
      setOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setOnline(readOnline());

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => subscribeToNetworkErrors(noteNetworkError), [noteNetworkError]);

  const value = useMemo<Connectivity>(
    () => ({ online, recentFailure, noteNetworkError, clearFailure }),
    [online, recentFailure, noteNetworkError, clearFailure],
  );

  return <ConnectivityContext value={value}>{props.children}</ConnectivityContext>;
}

export function useConnectivity(): Connectivity {
  const value = useContext(ConnectivityContext);
  if (value === null) {
    throw new Error('useConnectivity must be used inside <ConnectivityProvider>.');
  }
  return value;
}
