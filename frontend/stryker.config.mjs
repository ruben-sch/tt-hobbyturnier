// Mutation testing for the frontend, see docs/mutation-testing.md
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vite.config.js' },
  // Same scope as the coverage report: app code without tests, fixtures and the entry point
  mutate: ['src/**/*.{js,jsx}', '!src/**/*.test.{js,jsx}', '!src/test/**', '!src/main.jsx'],
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  // Only tests that cover a mutant run against it
  coverageAnalysis: 'perTest',
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  thresholds: { high: 80, low: 60, break: null },
};
