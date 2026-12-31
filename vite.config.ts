import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The long random flights take a few seconds, and longer on a busy machine.
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000 },
});
