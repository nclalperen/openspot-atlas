import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
/** A second copy of the site, built as if the API were online. The tests answer in its place. */
export const OWNER_SITE = `http://localhost:${PORT}/owner/`;
export const OWNER_API = 'http://localhost:4199';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}/`, locale: 'en-GB', trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // Uses the small offline catalogue, so results do not depend on live data.
    command: [
      'rm -rf dist-e2e && cp -r dist dist-e2e',
      `VITE_API_BASE=${OWNER_API} npx vite build --outDir dist-e2e/owner --logLevel error`,
      'node ../scripts/copy_data.mjs ../pipeline/dist dist-e2e/data',
      'cp -r dist-e2e/data dist-e2e/owner/data',
      `npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    ].join(' && '),
    port: PORT,
    reuseExistingServer: false,
  },
});
