import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 20_000,
  expect: { timeout: 6000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:3010', trace: 'retain-on-failure', locale: 'de-DE', actionTimeout: 6000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node -e "fs.rmSync(\'data/e2e\',{recursive:true,force:true})" && node server/main.ts',
    url: 'http://localhost:3010/api/health',
    env: { PORT: '3010', DATA_DIR: 'data/e2e', ADMIN_PASSWORD: 'e2e-passwort' },
  },
});
