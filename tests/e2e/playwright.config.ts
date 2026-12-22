import { defineConfig, devices } from '@playwright/test';

/**
 * Runs against the real stack: PostgreSQL (pnpm dev:db), API (pnpm dev:api) and web (pnpm dev:web),
 * seeded with `pnpm db:seed:reset`. Servers are reused if already running.
 */
export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]],
  outputDir: '../../test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173',
    channel: process.env.CI ? undefined : 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: process.env.CI ? undefined : 'chrome', viewport: { width: 1440, height: 900 } } }],
  // With E2E_BASE_URL (and API_URL) set, the stack is already running elsewhere: start nothing.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        { command: 'pnpm dev:api', url: 'http://127.0.0.1:4000/readyz', reuseExistingServer: true, cwd: '../..', timeout: 60_000 },
        { command: 'pnpm dev:web', url: 'http://127.0.0.1:5173', reuseExistingServer: true, cwd: '../..', timeout: 60_000 },
      ],
});
