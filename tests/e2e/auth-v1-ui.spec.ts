import { expect, test, type Page } from "@playwright/test";

async function loginBetaAdmin(page: Page) {
  await page.goto("/beta-access");
  await page.getByLabel("Код доступа").fill("rivant-admin-e2e");
  await page.getByRole("button", { name: "Войти в закрытую beta" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

const qrCode =
  "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%20220%20220'%3E%3Crect%20width='220'%20height='220'%20fill='white'/%3E%3Cpath%20d='M15%2015h70v70H15zm120%200h70v70h-70zM15%20135h70v70H15zm95-25h25v25h-25zm35%200h25v50h-25zm35%2025h25v70h-25zm-70%2025h45v45h-45z'%20fill='%230f172a'/%3E%3C/svg%3E";

test("email-first client login hides Telegram, requires no password, and explains TOTP", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Войти в Rivant" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Войти через Telegram" })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByText("обязателен TOTP")).toBeVisible();
  await page.screenshot({
    path: "output/playwright/auth-client-login-desktop.png",
    fullPage: true,
    animations: "disabled",
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({
    path: "output/playwright/auth-client-login-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
});

test("disabled Telegram routes fail closed without starting OIDC", async ({ request }) => {
  const start = await request.get("/api/auth/v1/telegram/start", { maxRedirects: 0 });
  expect(start.status()).toBe(404);
  await expect(start.json()).resolves.toEqual({ error: "Telegram login is unavailable." });

  const callback = await request.get("/api/auth/v1/telegram/callback?code=fake-authorization-code", {
    maxRedirects: 0,
  });
  expect(callback.status()).toBe(404);
  await expect(callback.json()).resolves.toEqual({ error: "Telegram login is unavailable." });
});

test("client Email OTP continues only to mandatory client TOTP", async ({ page }) => {
  await page.route("**/api/auth/v1/client/email/start", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }),
  );
  await page.route("**/api/auth/v1/client/email/verify", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, next: "/client/setup-2fa" }),
    }),
  );
  await page.route("**/api/auth/v1/mfa/enroll", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ factorId: "client-factor", qrCode, secret: "JBSWY3DPEHPK3PXP" }),
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill("client@example.com");
  await page.getByRole("button", { name: "Получить код" }).click();
  await page.getByLabel("Код из письма").fill("123456");
  await page.getByRole("button", { name: "Подтвердить код" }).click();
  await expect(page).toHaveURL(/\/client\/setup-2fa$/);
  await expect(page.getByAltText("QR-код для настройки TOTP")).toBeVisible();
});

test("server-inspected merchant invite reaches Supabase MFA and pending activation", async ({ page }) => {
  await page.route("**/api/auth/v1/staff/invite", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ role: "merchant", expiresAt: "2026-08-11T08:00:00.000Z" }),
    }),
  );
  await page.route("**/api/auth/v1/staff/register", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, next: "/staff/setup-2fa", role: "merchant" }),
    }),
  );
  await page.route("**/api/auth/v1/mfa/enroll", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        factorId: "factor-1",
        qrCode,
        secret: "JBSWY3DPEHPK3PXP",
        recovery: "backup_totp_factor",
      }),
    }),
  );
  await page.route("**/api/auth/v1/mfa/verify", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, next: "/merchant/pending-activation", status: "pending_activation" }),
    }),
  );

  await page.goto(`/staff/register?invite=${"A".repeat(43)}`);
  await expect(page.getByRole("heading", { name: "Регистрация исполнителя" })).toBeVisible();
  await page.getByLabel("Логин или email").fill("merchant.stage");
  await page.getByLabel("Пароль", { exact: true }).fill("correct-horse-battery-staple");
  await page.getByLabel("Повторите пароль").fill("correct-horse-battery-staple");
  await page.getByRole("button", { name: "Создать аккаунт и настроить TOTP" }).click();
  await expect(page).toHaveURL(/\/staff\/setup-2fa$/);
  await expect(page.getByAltText("QR-код для настройки TOTP")).toBeVisible();
  await expect(page.getByText("Supabase не выдаёт recovery codes")).toBeVisible();
  await page.screenshot({ path: "output/playwright/auth-merchant-mfa.png", fullPage: true, animations: "disabled" });
  await page.getByLabel("Код из приложения").fill("123456");
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
  await expect(page).toHaveURL(/\/merchant\/pending-activation$/);
  await expect(page.getByText("Статус: pending_activation")).toBeVisible();
});

for (const reason of ["expired", "revoked", "used"] as const) {
  test(`${reason} closed-role invite stays rejected`, async ({ page }) => {
    await page.route("**/api/auth/v1/staff/invite", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ role: "merchant", expiresAt: "2026-08-11T08:00:00.000Z" }),
      }),
    );
    await page.route("**/api/auth/v1/staff/register", (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Registration failed. Check that the invite is active and the login is not already used.",
        }),
      }),
    );
    await page.goto(`/staff/register?invite=${"B".repeat(43)}`);
    await expect(page.getByRole("heading", { name: "Регистрация исполнителя" })).toBeVisible();
    await page.getByLabel("Логин или email").fill(`merchant.${reason}`);
    await page.getByLabel("Пароль", { exact: true }).fill("correct-horse-battery-staple");
    await page.getByLabel("Повторите пароль").fill("correct-horse-battery-staple");
    await page.getByRole("button", { name: "Создать аккаунт и настроить TOTP" }).click();
    await expect(page.locator('div[role="alert"]').filter({ hasText: "invite is active" })).toBeVisible();
    await expect(page).toHaveURL(/\/staff\/register/);
  });
}

test("wrong TOTP is denied without entering the merchant cabinet", async ({ page }) => {
  await page.route("**/api/auth/v1/password/login", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, next: "verify_mfa", role: "merchant" }),
    }),
  );
  await page.route("**/api/auth/v1/mfa/verify", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "The TOTP code is invalid or the MFA session expired." }),
    }),
  );
  await page.goto("/merchant/login");
  await page.getByLabel("Логин или email").fill("merchant.stage");
  await page.getByLabel("Пароль").fill("correct-horse-battery-staple");
  await page.getByRole("button", { name: "Продолжить с 2FA" }).click();
  await page.getByLabel("Шестизначный код").fill("000000");
  await page.getByRole("button", { name: "Подтвердить вход" }).click();
  await expect(page.locator('div[role="alert"]').filter({ hasText: "TOTP code is invalid" })).toBeVisible();
  await expect(page).toHaveURL(/\/merchant\/verify-2fa$/);
});

test("Admin access center separates roles and manages only MFA-verified accounts", async ({ page }) => {
  let active = false;
  const adminData = () => ({
    accounts: [
      {
        profileId: "10000000-0000-4000-8000-000000000010",
        login: "merchant.stage",
        role: "merchant",
        status: active ? "active" : "pending_activation",
        mfaVerified: true,
        registeredAt: "2026-08-08T08:00:00.000Z",
        inviteId: "20000000-0000-4000-8000-000000000010",
        inviteIssuer: "00000000-0000-0000-0000-000000000003",
        mfaRequired: true,
        isBootstrapRoot: false,
      },
    ],
    invites: [],
  });
  await page.route("**/api/auth/v1/admin/access", async (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          invite: {
            id: "20000000-0000-4000-8000-000000000011",
            token: "C".repeat(43),
            role: "merchant",
            expiresAt: "2026-08-11T08:00:00.000Z",
          },
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(adminData()) });
  });
  await page.route("**/api/auth/v1/admin/access/account/activate", (route) => {
    active = true;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  await loginBetaAdmin(page);
  await page.goto("/admin/access");
  await expect(page.getByRole("heading", { name: "Команда / Доступы" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Support" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  await page.getByRole("button", { name: "Пригласить исполнителя" }).click();
  await expect(page.getByText("Показан один раз")).toBeVisible();
  await expect(page.getByText("C".repeat(43))).toBeVisible();
  await page.screenshot({ path: "output/playwright/auth-admin-merchants.png", fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Активировать" }).click();
  await expect(page.getByText("active", { exact: true })).toBeVisible();
});

test("admin/support credential screen communicates mandatory MFA", async ({ page }) => {
  await page.goto("/control/login");
  await expect(page.getByRole("heading", { name: "Admin / Support" })).toBeVisible();
  await expect(page.getByText("обязательного TOTP")).toBeVisible();
  await page.screenshot({ path: "output/playwright/auth-admin-login.png", fullPage: true, animations: "disabled" });
});
