import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

const sharedSrc = fileURLToPath(new URL('./shared/src/index.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { '@ravifi/shared': sharedSrc } },
  test: {
    projects: [
      {
        resolve: { alias: { '@ravifi/shared': sharedSrc } },
        test: { name: 'shared', environment: 'node', include: ['shared/src/**/*.test.ts'] },
      },
      {
        // The client's pure layers: the token palettes, the fetch/error boundary, the markdown
        // renderer, the message table and the chart geometry. There is no DOM here (no jsdom
        // dependency), so component rendering is covered by Playwright in `npm run test:e2e`
        // rather than pretended at in a unit test.
        resolve: { alias: { '@ravifi/shared': sharedSrc } },
        test: {
          name: 'client',
          environment: 'node',
          include: ['client/src/**/*.test.ts', 'client/src/**/*.test.tsx'],
        },
      },
      {
        resolve: { alias: { '@ravifi/shared': sharedSrc } },
        test: {
          name: 'server',
          environment: 'node',
          include: ['server/src/**/*.test.ts', 'server/test/**/*.test.ts'],
          hookTimeout: 30000,
          testTimeout: 30000,
          pool: 'forks',
        },
      },
    ],
  },
});
