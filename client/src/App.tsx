/**
 * The application root: the providers every route depends on, wrapped around the router.
 *
 * Three things live here and nowhere else — the TanStack Query client (the only cache), the
 * connectivity provider (the only source of offline truth) and the outermost error boundary that
 * keeps a render failure from leaving a blank page.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { ErrorBoundary } from './app/ErrorBoundary';
import { ConnectivityProvider } from './lib/connectivity';
import { createQueryClient } from './lib/query-client';
import { createAppRouter } from './routes';

export default function App(): ReactElement {
  // Created once per application instance: a client rebuilt on render would drop every cache
  // entry and refetch the whole app on any state change.
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(createAppRouter);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ConnectivityProvider>
          <RouterProvider router={router} />
        </ConnectivityProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
