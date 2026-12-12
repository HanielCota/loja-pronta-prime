import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

const { globalSetup: _setup, globalTeardown: _teardown, webServer, ...local } = base;
if (!webServer || Array.isArray(webServer)) throw new Error('Expected a single web server');
const themes = ['light', 'dark'] as const;
export default defineConfig({
  ...local,
  testMatch: 'automatic-store.flow.ts',
  workers: 1,
  webServer: {
    ...webServer,
    command: 'node node_modules/next/dist/bin/next start --hostname 127.0.0.1',
    env: {
      SELLBRIDGE_AUTOMATIC_SETUP: 'on',
      SELLBRIDGE_BRIDGE_ORIGIN: 'https://sellbridge.example.invalid',
      SELLBRIDGE_BRIDGE_SECRET: 'b'.repeat(32),
      SELLBRIDGE_WEBHOOK_SECRET: 'w'.repeat(32),
      SELLBRIDGE_DEV_API_KEY: 'sb_dev_test',
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS ?? '') +
        ' --require="' +
        path.resolve('e2e/support/automatic-store-api.cjs').replaceAll('\\', '/') +
        '"',
    },
  },
  projects: themes.flatMap((colorScheme) => [
    { name: 'desktop-' + colorScheme, use: { ...devices['Desktop Chrome'], colorScheme } },
    { name: 'mobile-' + colorScheme, use: { ...devices['Pixel 7'], colorScheme } },
  ]),
});
