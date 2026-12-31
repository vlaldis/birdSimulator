import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const node = { process: 'readonly', console: 'readonly', require: 'readonly', __dirname: 'readonly', URL: 'readonly', Response: 'readonly', setTimeout: 'readonly' };

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['electron/**/*.cjs', 'tools/**/*.mjs'], languageOptions: { globals: node }, rules: { '@typescript-eslint/no-require-imports': 'off' } },
  {
    // The simulation stays pure so that it can be tested without a window.
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['three', 'three/*', '**/render/**', '**/input/**', 'electron'] }],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'localStorage', 'performance', 'Date', 'globalThis', 'fetch', 'setTimeout', 'setInterval', 'requestAnimationFrame'],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Pass a seeded random source in.' }],
    },
  },
);
