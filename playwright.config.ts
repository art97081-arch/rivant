import { defineConfig } from "@playwright/test";

const port = 3100;

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./output/playwright/results",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}/beta-access`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_APP_MODE: "beta",
      BETA_ACCESS_CODE: "rivant-client-e2e",
      BETA_CLIENT_ACCESS_CODE: "rivant-client-e2e",
      BETA_MERCHANT_ACCESS_CODE: "rivant-merchant-e2e",
      BETA_ADMIN_ACCESS_CODE: "rivant-admin-e2e",
      BETA_SUPPORT_ACCESS_CODE: "rivant-support-e2e",
      BETA_SESSION_SECRET: "rivant-client-e2e-secret-at-least-32-bytes",
      NEXT_PUBLIC_RIVANT_USDT_TRC20_ADDRESS: "TTestRivantTRC20Address00000000001",
      NEXT_PUBLIC_RIVANT_USDT_ERC20_ADDRESS: "0x1111111111111111111111111111111111111111",
    },
  },
});
