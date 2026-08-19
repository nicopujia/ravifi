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
        resolve: { alias: { '@ravifi/shared': sharedSrc } },
        test: { name: 'design', environment: 'node', include: ['client/src/styles/**/*.test.ts'] },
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
