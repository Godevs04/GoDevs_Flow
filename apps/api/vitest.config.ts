import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup-env.ts'],
    testTimeout: 30_000,
    // Every file creates its own database with all collections and indexes; on the single shared
    // replica set those DDL operations serialise, so too many files at once starve each other's setup.
    hookTimeout: 120_000,
    maxWorkers: 4,
    pool: 'forks',
    // Business dates are computed in this zone whatever the machine's own zone is (see src/config.ts).
    env: { TZ: 'Asia/Kolkata' },
  },
});
