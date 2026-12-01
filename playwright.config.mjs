import { defineConfig } from '@playwright/test';
import process from 'node:process';

const port = Number(process.env.PDR_TEST_PORT || 4197);
const browserPath = process.env.PDR_BROWSER_PATH;
const config = defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.pw.mjs',
  timeout: 60000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    headless: true,
    launchOptions: browserPath ? { executablePath: browserPath } : {},
  },
  webServer: {
    command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: { VITE_SUPABASE_URL: 'http://127.0.0.1:4198', VITE_SUPABASE_PUBLISHABLE_KEY: 'test-only-key' },
  },
});

export default config;
