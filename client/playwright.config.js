import { defineConfig, devices } from '@playwright/test';

// Browser tests run the real API and client against a disposable local PostgreSQL database. They need the same
// SAFETY_TEST_DATABASE_URL as the server's integration tests (a local server, database probashi_shield_test);
// server/e2e/prepare.js resets the separate probashi_shield_test_e2e database before each project.
const testServer = process.env.SAFETY_TEST_DATABASE_URL;
if (!testServer) {
  throw new Error('Set SAFETY_TEST_DATABASE_URL to the disposable local test server before running the browser tests.');
}
// The API runs as the least-privilege probashi_app role, as recommended for deployment.
const apiDatabase = new URL(testServer);
apiDatabase.pathname = '/probashi_shield_test_e2e';
apiDatabase.username = 'probashi_app';
apiDatabase.password = 'disposable-test-app-role';

const apiPort = 5055;
const webPort = 5175;

export default defineConfig({
  testDir: './e2e',
  // One shared database: projects and tests run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e-report' }]],
  outputDir: 'e2e-results',
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    // The installed Chrome; set PLAYWRIGHT_CHANNEL=chromium after `npx playwright install chromium` instead.
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-en-light', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 }, lang: 'en', theme: 'light' } },
    { name: 'mobile-bn-dark', use: { ...devices['Pixel 7'], lang: 'bn', theme: 'dark' } },
  ],
  webServer: [
    {
      command: 'node index.js',
      cwd: '../server',
      port: apiPort,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PORT: String(apiPort),
        DATABASE_URL: apiDatabase.toString(),
        JWT_SECRET: 'disposable-e2e-signing-secret-not-for-any-real-environment',
        CLIENT_ORIGINS: `http://127.0.0.1:${webPort}`,
        DEMO_MODE: 'true',
        GEMINI_API_KEY: '',
        JOURNEY_SWEEP_INTERVAL_MS: '0',
        NODE_ENV: 'test',
      },
    },
    {
      // A production build served by `vite preview`, as on Vercel. The dev server pre-bundles dependencies on
      // first use and can reload pages mid-test, which made a fresh CI runner exceed the test timeout.
      command: `npx vite build --outDir e2e-dist --emptyOutDir && npx vite preview --outDir e2e-dist --host 127.0.0.1 --port ${webPort} --strictPort`,
      port: webPort,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { VITE_API_URL: `http://127.0.0.1:${apiPort}/api`, VITE_DEMO_MODE: 'true' },
    },
  ],
});
