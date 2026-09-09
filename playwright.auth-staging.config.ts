import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig } from "@playwright/test";

function readEnvFile(filePath: string) {
  if (!existsSync(filePath)) throw new Error(`Missing required Auth staging environment file: ${filePath}`);

  const values: Record<string, string> = {};
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function requireValue(values: Record<string, string>, name: string) {
  const value = values[name]?.trim();
  if (!value) throw new Error(`Missing ${name} in .env.auth-staging.`);
  return value;
}

const workspace = process.cwd();
const staging = readEnvFile(resolve(workspace, ".env.auth-staging"));
const production = existsSync(resolve(workspace, ".env.local")) ? readEnvFile(resolve(workspace, ".env.local")) : {};

const stagingRef = requireValue(staging, "AUTH_STAGING_SUPABASE_PROJECT_REF");
const stagingUrl = requireValue(staging, "AUTH_STAGING_SUPABASE_URL");
const stagingAnonKey = requireValue(staging, "AUTH_STAGING_SUPABASE_ANON_KEY");
const stagingServiceRoleKey = requireValue(staging, "AUTH_STAGING_SUPABASE_SERVICE_ROLE_KEY");
const stagingDatabaseUrl = requireValue(staging, "AUTH_STAGING_DB_URL");

const parsedStagingUrl = new URL(stagingUrl);
if (parsedStagingUrl.protocol !== "https:" || !parsedStagingUrl.hostname.startsWith(`${stagingRef}.`)) {
  throw new Error("Auth staging URL does not match the configured staging project ref.");
}

const productionValues = [
  production.NEXT_PUBLIC_SUPABASE_URL,
  production.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  production.SUPABASE_SERVICE_ROLE_KEY,
  production.SUPABASE_URL,
  production.SUPABASE_ANON_KEY,
].filter(Boolean);

for (const value of [stagingUrl, stagingAnonKey, stagingServiceRoleKey]) {
  if (productionValues.includes(value)) {
    throw new Error("Auth staging safety gate failed: a staging Supabase value matches production.");
  }
}

const baseURL = "http://127.0.0.1:3000";
const sessionSecret = randomBytes(48).toString("base64url");
const loginPepper = randomBytes(48).toString("base64url");
const oidcStateSecret = randomBytes(48).toString("base64url");

Object.assign(process.env, {
  PLAYWRIGHT_NO_COPY_PROMPT: "1",
  RIVANT_AUTH_STAGING_E2E: "1",
  RIVANT_AUTH_STAGING_BASE_URL: baseURL,
  AUTH_STAGING_SUPABASE_PROJECT_REF: stagingRef,
  AUTH_STAGING_SUPABASE_URL: stagingUrl,
  AUTH_STAGING_SUPABASE_ANON_KEY: stagingAnonKey,
  AUTH_STAGING_SUPABASE_SERVICE_ROLE_KEY: stagingServiceRoleKey,
  AUTH_STAGING_DB_URL: stagingDatabaseUrl,
  AUTH_V1_SESSION_SECRET: sessionSecret,
  AUTH_V1_LOGIN_PEPPER: loginPepper,
  AUTH_V1_OIDC_STATE_SECRET: oidcStateSecret,
});

export default defineConfig({
  testDir: "./tests/staging",
  testMatch: "auth-v1-real.spec.ts",
  outputDir: "./output/playwright/auth-staging-results",
  fullyParallel: false,
  workers: 1,
  timeout: 360_000,
  expect: { timeout: 15_000 },
  reporter: "line",
  use: {
    baseURL,
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_APP_MODE: "beta",
      NEXT_PUBLIC_SUPABASE_URL: stagingUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: stagingAnonKey,
      SUPABASE_SERVICE_ROLE_KEY: stagingServiceRoleKey,
      CLIENT_EMAIL_AUTH_ENABLED: "true",
      CLIENT_TELEGRAM_AUTH_ENABLED: "false",
      AUTH_V1_APP_ORIGIN: baseURL,
      AUTH_V1_SESSION_SECRET: sessionSecret,
      AUTH_V1_LOGIN_PEPPER: loginPepper,
      AUTH_V1_OIDC_STATE_SECRET: oidcStateSecret,
      SUPABASE_TELEGRAM_OIDC_PROVIDER: "custom:telegram",
      BETA_ACCESS_CODE: "rivant-auth-staging-client",
      BETA_CLIENT_ACCESS_CODE: "rivant-auth-staging-client",
      BETA_MERCHANT_ACCESS_CODE: "rivant-auth-staging-merchant",
      BETA_ADMIN_ACCESS_CODE: "rivant-auth-staging-admin",
      BETA_SUPPORT_ACCESS_CODE: "rivant-auth-staging-support",
      BETA_SESSION_SECRET: randomBytes(48).toString("base64url"),
      NEXT_PUBLIC_RIVANT_USDT_TRC20_ADDRESS: "TStagingRivantTRC20Address000000001",
      NEXT_PUBLIC_RIVANT_USDT_ERC20_ADDRESS: "0x1111111111111111111111111111111111111111",
    },
  },
});
