import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

type ClosedRole = "merchant" | "support" | "admin";
type StagingUser = {
  id: string;
  login: string;
  password: string;
  totpSecret: string;
  lastTotpCode: string;
  role: ClosedRole;
};

const baseURL = requiredEnv("RIVANT_AUTH_STAGING_BASE_URL");
const supabaseUrl = requiredEnv("AUTH_STAGING_SUPABASE_URL");
const anonKey = requiredEnv("AUTH_STAGING_SUPABASE_ANON_KEY");
const serviceRoleKey = requiredEnv("AUTH_STAGING_SUPABASE_SERVICE_ROLE_KEY");
const databaseUrl = requiredEnv("AUTH_STAGING_DB_URL");
const loginPepper = requiredEnv("AUTH_V1_LOGIN_PEPPER");

if (process.env.RIVANT_AUTH_STAGING_E2E !== "1") {
  throw new Error("Real Auth staging E2E requires the explicit staging safety flag.");
}

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

function randomPassword() {
  return `Rv1!${randomBytes(24).toString("base64url")}`;
}

function authEmailForLogin(login: string) {
  const normalized = login.trim().toLowerCase();
  if (normalized.includes("@")) return normalized;
  const digest = createHmac("sha256", loginPepper).update(normalized, "utf8").digest("hex");
  return `m-${digest.slice(0, 48)}@login.rivant.invalid`;
}

function decodeBase32(value: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const character of value.replaceAll("=", "").toUpperCase()) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("Supabase returned an invalid TOTP secret.");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) {
    bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2));
  }
  return Buffer.from(bytes);
}

function totpCode(secret: string, timestamp = Date.now()) {
  const counter = Math.floor(timestamp / 30_000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", decodeBase32(secret)).update(message).digest();
  const byte = (index: number) => {
    const value = digest[index];
    if (value === undefined) throw new Error("TOTP digest was unexpectedly short.");
    return value;
  };
  const offset = byte(digest.length - 1) & 0x0f;
  const binary =
    ((byte(offset) & 0x7f) << 24) |
    ((byte(offset + 1) & 0xff) << 16) |
    ((byte(offset + 2) & 0xff) << 8) |
    (byte(offset + 3) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

async function nextTotpCode(secret: string, previous: string) {
  const deadline = Date.now() + 32_000;
  while (Date.now() < deadline) {
    const code = totpCode(secret);
    if (code !== previous) return code;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("A fresh TOTP window was not reached.");
}

function runStagingSql(sql: string, failureMessage: string) {
  const connection = new URL(databaseUrl);
  const result = spawnSync(
    "psql",
    [
      "--host",
      connection.hostname,
      "--port",
      connection.port || "5432",
      "--username",
      decodeURIComponent(connection.username),
      "--dbname",
      connection.pathname.replace(/^\//u, "") || "postgres",
      "--no-password",
      "--set",
      "ON_ERROR_STOP=1",
      "--quiet",
    ],
    {
      input: sql,
      encoding: "utf8",
      env: { ...process.env, PGPASSWORD: decodeURIComponent(connection.password), PGSSLMODE: "require" },
    },
  );
  if (result.status !== 0) throw new Error(failureMessage);
}

function runBootstrapSql(userId: string, login: string) {
  if (!/^[0-9a-f-]{36}$/iu.test(userId) || !/^[a-z0-9.@_-]{3,128}$/u.test(login)) {
    throw new Error("Unsafe bootstrap input rejected.");
  }
  runStagingSql(
    `
begin;
insert into public.profiles (id, role, display_name, status, metadata)
values ('${userId}'::uuid, 'admin', '${login}', 'active', '{"auth_version":"v1","source":"auth_staging_e2e"}'::jsonb);
insert into public.staff_auth_accounts (
  profile_id, login_identifier, role, status, mfa_required, mfa_verified_at, is_bootstrap_root
) values (
  '${userId}'::uuid, '${login}', 'admin', 'active', true, now(), true
);
commit;`,
    "The reviewed staging bootstrap transaction failed.",
  );
}

function cleanupStagingUsers(userIds: string[]) {
  if (userIds.length === 0) return;
  if (userIds.some((id) => !/^[0-9a-f-]{36}$/iu.test(id))) throw new Error("Unsafe staging cleanup input rejected.");
  const rows = userIds.map((id) => `('${id}'::uuid)`).join(", ");
  runStagingSql(
    `
begin;
create temporary table auth_staging_e2e_cleanup (profile_id uuid primary key) on commit drop;
insert into auth_staging_e2e_cleanup (profile_id) values ${rows};
delete from public.auth_v1_sessions
where profile_id in (select profile_id from auth_staging_e2e_cleanup);
delete from public.staff_auth_accounts
where profile_id in (select profile_id from auth_staging_e2e_cleanup);
delete from public.staff_invites
where used_by in (select profile_id from auth_staging_e2e_cleanup)
   or created_by in (select profile_id from auth_staging_e2e_cleanup);
delete from auth.users
where id in (select profile_id from auth_staging_e2e_cleanup);
commit;`,
    "Auth staging E2E cleanup failed.",
  );
}

async function enrollTotp(login: string, password: string) {
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const signedIn = await client.auth.signInWithPassword({ email: authEmailForLogin(login), password });
  if (signedIn.error || !signedIn.data.user) throw new Error("Staging bootstrap password sign-in failed.");
  const enrolled = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Rivant staging bootstrap" });
  if (enrolled.error || !enrolled.data.totp?.secret) throw new Error("Staging bootstrap TOTP enrollment failed.");
  const code = totpCode(enrolled.data.totp.secret);
  const verified = await client.auth.mfa.challengeAndVerify({ factorId: enrolled.data.id, code });
  if (verified.error) throw new Error("Staging bootstrap TOTP verification failed.");
  const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance.error || assurance.data.currentLevel !== "aal2") {
    throw new Error("Staging bootstrap did not establish Supabase AAL2.");
  }
  await client.auth.signOut();
  return { secret: enrolled.data.totp.secret, code };
}

async function createBootstrapAdmin(service: SupabaseClient) {
  const existing = await service
    .from("staff_auth_accounts")
    .select("profile_id", { count: "exact", head: true })
    .eq("role", "admin")
    .eq("status", "active");
  if (existing.error) throw new Error("Existing staging Admin count could not be checked.");

  const suffix = randomBytes(8).toString("hex");
  const login = `stgadmin.${suffix}@staging.rivant.test`;
  const password = randomPassword();
  const created = await service.auth.admin.createUser({
    email: authEmailForLogin(login),
    password,
    email_confirm: true,
    user_metadata: { auth_v1_kind: "staging_bootstrap" },
  });
  if (created.error || !created.data.user) throw new Error("Staging bootstrap Auth user could not be created.");

  try {
    const mfa = await enrollTotp(login, password);
    runBootstrapSql(created.data.user.id, login);
    return {
      user: {
        id: created.data.user.id,
        login,
        password,
        totpSecret: mfa.secret,
        lastTotpCode: mfa.code,
        role: "admin" as const,
      },
      removeAfterRun: (existing.count ?? 0) > 0,
    };
  } catch (error) {
    await service.auth.admin.deleteUser(created.data.user.id);
    throw error;
  }
}

async function loginWithTotp(page: Page, user: StagingUser) {
  await page.goto(user.role === "merchant" ? "/merchant/login" : "/control/login");
  await page.getByLabel("Логин или email").fill(user.login);
  const passwordField = page.getByLabel("Пароль");
  await passwordField.fill(user.password);
  const loginResponsePromise = page.waitForResponse(
    (response) => response.url().endsWith("/api/auth/v1/password/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Продолжить с 2FA" }).click();
  const loginResponse = await loginResponsePromise;
  const requestHeaders = await loginResponse.request().allHeaders();
  const requestOrigin = requestHeaders.origin ?? "missing";
  const requestReferer = requestHeaders.referer ?? "missing";
  const fetchSite = requestHeaders["sec-fetch-site"] ?? "missing";
  await passwordField.fill("");
  if (!loginResponse.ok()) {
    throw new Error(
      `Auth v1 password login returned ${loginResponse.status()} (origin: ${requestOrigin}; referer: ${requestReferer}; sec-fetch-site: ${fetchSite}; expected: ${baseURL}).`,
    );
  }
  await expect(page).toHaveURL(user.role === "merchant" ? /\/merchant\/verify-2fa$/u : /\/control\/verify-2fa$/u);
  const code = await nextTotpCode(user.totpSecret, user.lastTotpCode);
  user.lastTotpCode = code;
  await page.getByLabel("Шестизначный код").fill(code);
  await page.getByRole("button", { name: "Подтвердить вход" }).click();
  const expectedPath = user.role === "merchant" ? "/merchant" : user.role === "admin" ? "/admin" : "/support-center";
  await expect(page).toHaveURL(new RegExp(`${expectedPath.replace("/", "\\/")}$`, "u"));
}

async function createInvite(adminPage: Page, role: ClosedRole) {
  const response = await adminPage.request.post("/api/auth/v1/admin/access", {
    headers: { Origin: baseURL },
    data: { role, lifetimeHours: 24 },
  });
  if (response.status() !== 201) throw new Error(`Staging ${role} invite creation failed.`);
  const payload = (await response.json()) as {
    invite?: { id?: unknown; token?: unknown; role?: unknown; expiresAt?: unknown };
  };
  const invite = payload.invite;
  if (
    !invite ||
    typeof invite.id !== "string" ||
    typeof invite.token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(invite.token) ||
    invite.role !== role
  ) {
    throw new Error(`Staging ${role} invite response was invalid.`);
  }
  return { id: invite.id, token: invite.token };
}

async function registerClosedRole(context: BrowserContext, service: SupabaseClient, adminPage: Page, role: ClosedRole) {
  const invite = await createInvite(adminPage, role);
  const storedInvite = await service.from("staff_invites").select("token_hash").eq("id", invite.id).single();
  if (storedInvite.error || storedInvite.data.token_hash !== createHash("sha256").update(invite.token).digest("hex")) {
    throw new Error(`Staging ${role} invite was not stored as the expected hash.`);
  }
  if (storedInvite.data.token_hash === invite.token) throw new Error("A raw invite token was stored in the database.");

  const suffix = randomBytes(8).toString("hex");
  const login = `stg${role}.${suffix}@staging.rivant.test`;
  const password = randomPassword();
  const page = await context.newPage();

  const injectedRole = await page.request.post("/api/auth/v1/staff/register", {
    headers: { Origin: baseURL },
    data: { inviteToken: invite.token, login, password, confirmPassword: password, role: "admin" },
  });
  expect(injectedRole.status()).toBe(400);

  await page.goto("/staff/register");
  await page.getByLabel("Invite token").fill(invite.token);
  await expect(page.getByText(`Роль подтверждена сервером: ${role}.`)).toBeVisible();
  await page.getByLabel("Логин или email").fill(login);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByLabel("Повторите пароль").fill(password);
  const enrollmentResponse = page.waitForResponse(
    (response) => response.url().endsWith("/api/auth/v1/mfa/enroll") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Создать аккаунт и настроить TOTP" }).click();
  const enrollment = await enrollmentResponse;
  if (!enrollment.ok()) throw new Error(`Staging ${role} TOTP enrollment failed.`);
  const enrollmentPayload = (await enrollment.json()) as { secret?: unknown };
  if (typeof enrollmentPayload.secret !== "string") throw new Error("TOTP enrollment did not return a secret.");

  const aal1DeniedPath = role === "merchant" ? "/api/merchant/deals" : "/api/auth/v1/admin/access";
  const aal1Denied = await page.request.get(aal1DeniedPath);
  expect([401, 403]).toContain(aal1Denied.status());

  const currentCode = totpCode(enrollmentPayload.secret);
  const wrongCode = currentCode === "000000" ? "000001" : "000000";
  await page.getByLabel("Код из приложения").fill(wrongCode);
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "TOTP" })).toBeVisible();
  await page.getByLabel("Код из приложения").fill(currentCode);
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
  await expect(page).toHaveURL(
    role === "merchant" ? /\/merchant\/pending-activation$/u : /\/staff\/pending-activation$/u,
  );

  const account = await service
    .from("staff_auth_accounts")
    .select("profile_id, role, status, mfa_verified_at")
    .eq("login_identifier", login)
    .single();
  if (
    account.error ||
    account.data.role !== role ||
    account.data.status !== "pending_activation" ||
    !account.data.mfa_verified_at
  ) {
    throw new Error(`Staging ${role} pending account state was invalid.`);
  }

  const pendingPath =
    role === "merchant"
      ? "/api/merchant/deals"
      : role === "support"
        ? "/api/support/cases"
        : "/api/auth/v1/admin/access";
  const pendingDenied = await page.request.get(pendingPath);
  expect(pendingDenied.status()).toBe(403);

  const reuse = await page.request.post("/api/auth/v1/staff/register", {
    headers: { Origin: baseURL },
    data: {
      inviteToken: invite.token,
      login: `reuse.${suffix}`,
      password,
      confirmPassword: password,
    },
  });
  expect(reuse.status()).toBe(409);

  if (role === "admin") {
    const selfActivation = await page.request.post("/api/auth/v1/admin/access/account/activate", {
      headers: { Origin: baseURL },
      data: { subjectId: account.data.profile_id },
    });
    expect(selfActivation.status()).toBe(403);
  }

  const activation = await adminPage.request.post("/api/auth/v1/admin/access/account/activate", {
    headers: { Origin: baseURL },
    data: { subjectId: account.data.profile_id },
  });
  expect(activation.status()).toBe(200);

  return {
    page,
    user: {
      id: account.data.profile_id,
      login,
      password,
      totpSecret: enrollmentPayload.secret,
      lastTotpCode: currentCode,
      role,
    } satisfies StagingUser,
  };
}

test("real staging validates closed-role Auth v1, AAL2, activation, suspension, and beta isolation", async ({
  browser,
}) => {
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const createdUserIds = new Set<string>();
  const bootstrap = await createBootstrapAdmin(service);
  createdUserIds.add(bootstrap.user.id);

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();

  try {
    await loginWithTotp(adminPage, bootstrap.user);
    expect((await adminPage.request.get("/api/auth/v1/admin/access")).status()).toBe(200);

    const revoked = await createInvite(adminPage, "support");
    const revokeResponse = await adminPage.request.post("/api/auth/v1/admin/access/invite/revoke", {
      headers: { Origin: baseURL },
      data: { inviteId: revoked.id },
    });
    expect(revokeResponse.status()).toBe(200);
    const revokedInspection = await adminPage.request.post("/api/auth/v1/staff/invite", {
      headers: { Origin: baseURL },
      data: { inviteToken: revoked.token },
    });
    expect(revokedInspection.status()).toBe(404);

    const registered = new Map<ClosedRole, { user: StagingUser; page: Page }>();
    for (const role of ["merchant", "support", "admin"] as const) {
      const registrationContext = await browser.newContext();
      const account = await registerClosedRole(registrationContext, service, adminPage, role);
      createdUserIds.add(account.user.id);
      registered.set(role, account);
    }

    const activePages = new Map<ClosedRole, Page>();
    for (const role of ["merchant", "support", "admin"] as const) {
      const registeredAccount = registered.get(role);
      if (!registeredAccount) throw new Error(`Staging ${role} account was not registered.`);
      const context = await browser.newContext();
      const page = await context.newPage();
      await loginWithTotp(page, registeredAccount.user);
      activePages.set(role, page);
    }

    const merchantPage = activePages.get("merchant");
    const supportPage = activePages.get("support");
    const newAdminPage = activePages.get("admin");
    if (!merchantPage || !supportPage || !newAdminPage) throw new Error("Active role pages were not established.");

    expect((await merchantPage.request.get("/api/merchant/deals")).status()).toBe(200);
    expect((await supportPage.request.get("/api/support/cases")).status()).toBe(200);
    expect((await newAdminPage.request.get("/api/auth/v1/admin/access")).status()).toBe(200);

    for (const nonAdminPage of [merchantPage, supportPage]) {
      const forbiddenInvite = await nonAdminPage.request.post("/api/auth/v1/admin/access", {
        headers: { Origin: baseURL },
        data: { role: "admin", lifetimeHours: 24 },
      });
      expect(forbiddenInvite.status()).toBe(403);
    }

    const forbiddenRelease = await supportPage.request.post(`/api/admin/deals/${randomUUID()}/release-usdt`, {
      headers: { Origin: baseURL, "Idempotency-Key": randomUUID() },
      data: { txHash: "staging-support-forbidden", network: "TRC20" },
    });
    expect(forbiddenRelease.status()).toBe(403);

    const merchant = registered.get("merchant")?.user;
    if (!merchant) throw new Error("Staging Merchant was not registered.");
    const suspended = await adminPage.request.post("/api/auth/v1/admin/access/account/suspend", {
      headers: { Origin: baseURL },
      data: { subjectId: merchant.id },
    });
    expect(suspended.status()).toBe(200);
    expect((await merchantPage.request.get("/api/merchant/deals")).status()).toBe(401);
    const reactivated = await adminPage.request.post("/api/auth/v1/admin/access/account/reactivate", {
      headers: { Origin: baseURL },
      data: { subjectId: merchant.id },
    });
    expect(reactivated.status()).toBe(200);

    const betaContext = await browser.newContext();
    const betaPage = await betaContext.newPage();
    const betaLogin = await betaPage.request.post("/api/beta-access", {
      // Next dev normalizes request.url to localhost internally; the legacy
      // beta endpoint compares directly against that internal URL.
      headers: { Origin: "http://localhost:3000" },
      data: { code: "rivant-auth-staging-admin" },
    });
    expect(betaLogin.status()).toBe(200);
    expect((await betaPage.request.get("/api/admin/deals")).status()).toBe(200);
    expect((await betaPage.request.get("/api/auth/v1/admin/access")).status()).toBe(403);
    await betaContext.addCookies([{ name: "rivant_auth_v1_session", value: "malformed", url: baseURL }]);
    expect((await betaPage.request.get("/api/admin/deals")).status()).toBe(401);

    await adminPage.goto("/admin/access");
    await expect(adminPage.getByRole("heading", { name: /Команда|Доступ/u })).toBeVisible();
    await expect(adminPage.getByText("Загрузка…")).toHaveCount(0);
    await adminPage.screenshot({
      path: "output/playwright/auth-staging/team-access-real-1440x900.png",
      fullPage: true,
    });
  } finally {
    const cleanupIds = [...createdUserIds].filter((id) => id !== bootstrap.user.id || bootstrap.removeAfterRun);
    cleanupStagingUsers(cleanupIds);
  }
});
