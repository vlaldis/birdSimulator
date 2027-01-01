import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  // Waiting for a state ends as soon as it is there; a busy computer draws only a few pictures per second.
  expect: { timeout: 15_000 },
});
