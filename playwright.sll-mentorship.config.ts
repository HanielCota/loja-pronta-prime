import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

const { globalSetup: _setup, globalTeardown: _teardown, ...local } = base;
export default defineConfig({
  ...local,
  testMatch: 'sll-mentorship.flow.ts',
  workers: 1,
  timeout: 180_000,
  projects: [{ name: 'sll-mentorship', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    ...base.webServer,
    command: 'bun run dev',
    env: {
      OPENAI_API_KEY: 'isolated-test-key',
      OPENAI_BASE_URL: 'https://api.openai.com/v1',
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require="${path.resolve('e2e/support/representative-api.cjs').replaceAll('\\', '/')}"`,
    },
  },
});
