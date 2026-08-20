import { defineConfig, devices } from '@playwright/test';

// Layer 3 of .jri/specs/architecture/13-testing-strategy.md: deliberately few, deliberately
// mobile-viewport-first, run against a real `npm run build` and the real built server, with a
// throwaway data directory and a mail sink written to disk.
const PORT = Number(process.env.RAVIFI_E2E_PORT ?? 8411);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'mobile-webkit',
      use: { ...devices['iPhone 13'] },
    },
  ],
  webServer: {
    // Build first, always. The server serves `client/dist` and runs `server/dist`, so without
    // this the suite silently tests whatever was built last — a green run against the previous
    // revision, which is worse than a red one. Set RAVIFI_E2E_SKIP_BUILD=1 to reuse the existing
    // build while iterating on a spec, never in CI.
    command:
      process.env.RAVIFI_E2E_SKIP_BUILD === '1'
        ? 'node e2e/server.mjs'
        : 'npm run build && node e2e/server.mjs',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
