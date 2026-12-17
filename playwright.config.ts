import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/ui',
  outputDir: 'test-results',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel: 'chromium',
    launchOptions: { args: ['--no-sandbox'] },
  },
  webServer: {
    command: 'npx vite preview --config src/ui/vite.config.ts --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
  },
});
