import { defineConfig, devices } from '@playwright/test';

// The release checks against an install made from the README (docs/release/README.md): a
// fresh machine, set up through the browser, then a backup restored on a second fresh
// machine. No web server of its own and no test database: RELEASE_URL names the install.
export default defineConfig({
  testDir: './e2e/release',
  // Its own folder, so a release check never shares artefacts with the main suite.
  outputDir: './test-results-release',
  timeout: 300_000,
  retries: 0,
  workers: 1,
  reporter: [['line']],
  use: {
    baseURL: process.env.RELEASE_URL ?? 'http://localhost:3031',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
  },
});
