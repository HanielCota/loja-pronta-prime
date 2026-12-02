import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

const { globalSetup: _setup, globalTeardown: _teardown, webServer, ...local } = base;
if (!webServer || Array.isArray(webServer)) {
  throw new Error('The mentorship tests require one web server.');
}

export default defineConfig({
  ...local,
  testMatch: 'sll-mentorship.flow.ts',
  workers: 1,
  // The serial flow shares fixtures and purchase state across its scenarios.
  retries: 0,
  // It runs against `next dev`, which compiles each route on first visit. Without retries, a
  // slow first compile on a busy CI runner exceeded the 30s default in different scenarios.
  timeout: 90_000,
  webServer: {
    ...webServer,
    env: {
      HOTMART_MENTORSHIP_PRODUCT_UCODE: 'mentorship-browser-fixture',
      OPENAI_API_KEY: 'isolated-test-key',
      OPENAI_BASE_URL: 'https://api.openai.com/v1',
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require="${path.resolve('e2e/support/representative-api.cjs').replaceAll('\\', '/')}"`,
    },
  },
  projects: [{ name: 'sll-mentorship', use: { ...devices['Desktop Chrome'] } }],
});
