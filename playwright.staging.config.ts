import { defineConfig } from "@playwright/test";

const baseURL = process.env.RIVANT_STAGING_BASE_URL ?? "http://localhost:3100";

export default defineConfig({
  testDir: "./tests/staging",
  outputDir: "./output/playwright/staging-results",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 12_000 },
  reporter: "line",
  use: {
    baseURL,
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: `${baseURL}/beta-access`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
