import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative addresses, so that the built game runs in the desktop window and under any web address.
  base: './',
  plugins: [
    {
      name: 'dev-server-connection',
      // Only the dev server: its page needs a connection that reloads it. The built game keeps the strict policy.
      apply: 'serve',
      transformIndexHtml: (html) => html.replace("connect-src 'none'", "connect-src 'self' ws://localhost:*"),
    },
  ],
  test: { include: ['src/**/*.test.ts'] },
});
