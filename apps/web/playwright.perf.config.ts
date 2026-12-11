import { defineConfig, devices } from '@playwright/test';

// The performance measurement (S6-3, standard 08): e2e/perf/measure.spec.ts against a server
// already running on the volume database (docs/performance/README.md says how). Not part of
// the normal suite: no global setup, no server of its own, no retries.
//   PERF_URL=http://localhost:3240 PERF_PASSWORD=... PERF_TOTP=... \
//     pnpm -s exec playwright test --config playwright.perf.config.ts
export default defineConfig({
  testDir: 'e2e/perf',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 20 * 60_000,
  reporter: 'list',
  use: {
    baseURL: process.env.PERF_URL ?? 'http://localhost:3240',
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
  },
});
