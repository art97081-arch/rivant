import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  BETA_SESSION_COOKIE,
  BETA_SESSION_VERSION,
  createBetaSessionToken,
} from "../../lib/auth/beta-session-core";

const clientId = "00000000-0000-0000-0000-000000000001";
const merchantId = "00000000-0000-0000-0000-000000000002";
const adminId = "00000000-0000-0000-0000-000000000003";
const supportId = "00000000-0000-0000-0000-000000000004";
const canonicalWalletAddress = "TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrM";
const baseURL = process.env.RIVANT_STAGING_BASE_URL ?? "http://localhost:3100";
const screenshotDir = path.join(process.cwd(), "output/playwright/staging-real");

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for real staging E2E.`);
  return value;
}

const roleCodes = {
  client: () => required("BETA_CLIENT_ACCESS_CODE"),
  merchant: () => required("BETA_MERCHANT_ACCESS_CODE"),
  admin: () => required("BETA_ADMIN_ACCESS_CODE"),
  support: () => required("BETA_SUPPORT_ACCESS_CODE"),
};

let db: SupabaseClient;
let completedDealId = "";
let supportDealId = "";
let supportCaseId = "";

function visibleButton(page: Page, name: string) {
  return page.locator("button:visible").filter({ hasText: name });
}

async function screenshot(page: Page, name: string) {
  await page.screenshot({ path: path.join(screenshotDir, name), fullPage: true, animations: "disabled" });
}

async function login(browser: Browser, role: keyof typeof roleCodes) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${baseURL}/beta-access`);
  await page.getByLabel("Код доступа").fill(roleCodes[role]());
  await page.getByRole("button", { name: "Войти в закрытую beta" }).click();
  await expect(page).toHaveURL(`${baseURL}/`);
  return { context, page };
}

async function createDeal(page: Page, amount: number, marker: string, doubleClick = false) {
  await page.goto(`${baseURL}/`);
  await page.locator("#exchange-amount").fill(String(amount));
  await page.locator("#desktop-payout-recipient").fill(`+7 900 100-${marker.padStart(2, "0")}-00`);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const action = visibleButton(page, "Начать обмен");
    if (doubleClick && attempt === 0) await action.dblclick();
    else await action.click();
    const created = await page
      .waitForURL(/\/deal\/[0-9a-f-]{36}$/, { timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (created) return new URL(page.url()).pathname.split("/").at(-1)!;
    const rapiraUnavailable = await page
      .getByRole("alert")
      .filter({ hasText: "Rapira" })
      .first()
      .isVisible()
      .catch(() => false);
    if (!rapiraUnavailable) throw new Error("Deal creation failed without the expected Rapira retry state.");
    await page.waitForTimeout(1_500);
  }
  throw new Error("Rapira remained unavailable after four bounded staging retries.");
}

async function reportUsdt(page: Page, dealId: string) {
  await page.goto(`${baseURL}/deal/${dealId}`);
  await visibleButton(page, "Я отправил USDT").click();
  await expect(page.locator("h2:visible").filter({ hasText: "Проверяем USDT" })).toBeVisible();
}

async function adminConfirmAndAssign(page: Page, dealId: string, capture = false) {
  await page.goto(`${baseURL}/admin`);
  await expect(page.getByRole("heading", { name: "Операционные очереди" })).toBeVisible();
  if (capture) await screenshot(page, "admin-dashboard-1440x900.png");
  await page.goto(`${baseURL}/admin/deals/${dealId}`);
  await page.getByRole("button", { name: "Подтвердить поступление USDT" }).click();
  await page.getByLabel("Причина подтверждения").fill("Staging: входящая транзакция проверена");
  await page.getByRole("button", { name: "Подтвердить USDT", exact: true }).click();
  await expect(page.getByText("Назначить исполнителя", { exact: true }).first()).toBeVisible();
  if (capture) await screenshot(page, "admin-deal-before-assignment-1440x900.png");
  await page.getByRole("button", { name: "Назначить исполнителя" }).click();
  await page.getByText("Beta Merchant", { exact: true }).click();
  await page.getByRole("button", { name: "Назначить исполнителя" }).last().click();
  await expect(page.getByText("Исполнитель назначен", { exact: true }).first()).toBeVisible();
}

async function merchantAcceptAndStart(page: Page, dealId: string, parts: 1 | 2 | 3, capture = false) {
  await page.goto(`${baseURL}/merchant`);
  await expect(page.getByRole("main").getByRole("heading", { name: "Панель мерчанта" })).toBeVisible();
  if (capture) await screenshot(page, "merchant-dashboard-1440x900.png");
  await page.goto(`${baseURL}/merchant/deals/${dealId}`);
  await expect(page.getByText("Реквизиты скрыты до принятия заявки.")).toBeVisible();
  await expect(page.getByText(canonicalWalletAddress, { exact: true })).toHaveCount(0);
  if (capture) await screenshot(page, "merchant-before-accept-1440x900.png");
  await visibleButton(page, "Принять заявку").click();
  await expect(page.getByText(/\+7 900 100-/).first()).toBeVisible();
  await expect(page.locator("span:visible").filter({ hasText: /30:00|29:5\d/ }).first()).toBeVisible();
  await page.getByRole("button", { name: parts === 1 ? "1 платёж" : `${parts} платежа` }).click();
  await visibleButton(page, "Создать план выплаты").click();
  await expect(visibleButton(page, "Зафиксировать план")).toBeVisible();
  await visibleButton(page, "Зафиксировать план").click();
  if (capture) await screenshot(page, "merchant-payout-plan-1440x900.png");
  await visibleButton(page, "Начать выплату").click();
  await expect(visibleButton(page, "Перевод выполнен")).toBeVisible();
  if (capture) await screenshot(page, "merchant-active-payout-1440x900.png");
}

async function merchantSendAll(page: Page, parts: 1 | 2 | 3, proofPrefix: string) {
  for (let sequence = 1; sequence <= parts; sequence += 1) {
    await page.getByLabel(`Proof reference — часть ${sequence}`).fill(`${proofPrefix}-${sequence}`);
    await visibleButton(page, "Перевод выполнен").click();
  }
  await visibleButton(page, "Фиат переведён").click();
  await expect(
    page.locator("strong:visible").filter({ hasText: /^Ожидаем подтверждение клиента$/ }).first(),
  ).toBeVisible();
}

async function clientConfirmRub(page: Page, dealId: string) {
  await page.goto(`${baseURL}/deal/${dealId}`);
  await expect(page.locator("h2:visible").filter({ hasText: "Проверьте RUB" })).toBeVisible();
  await visibleButton(page, "RUB получены").click();
  await expect(page.locator("h2:visible").filter({ hasText: "Готовим выдачу USDT" })).toBeVisible();
}

async function expectAdminWalletBlock(page: Page, dealId: string, text: string) {
  await page.goto(`${baseURL}/admin/deals/${dealId}`);
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByRole("button", { name: "Выдача USDT заблокирована" })).toBeDisabled();
}

async function releaseDeal(page: Page, dealId: string, txHash: string, capture = false) {
  await page.goto(`${baseURL}/admin/deals/${dealId}`);
  await expect(page.getByText("Выдача разрешена backend")).toBeVisible();
  await page.getByRole("button", { name: "Выдать USDT исполнителю" }).click();
  const dialog = page.getByRole("dialog", { name: "Финальная выдача USDT" });
  await expect(dialog.getByText(canonicalWalletAddress, { exact: true })).toBeVisible();
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", "Закрыть");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Выдать USDT исполнителю" }).click();
  if (capture) await screenshot(page, "admin-release-wallet-modal-1440x900.png");
  await page.getByLabel("TXID", { exact: true }).fill(txHash);
  await page.getByLabel(/Я проверил TXID/).check();
  await page.getByRole("button", { name: "Перейти к финальному подтверждению" }).click();
  await expect(page.getByText(/Вы подтверждаете, что вручную отправили/)).toBeVisible();
  await page.getByRole("button", { name: "Да, зафиксировать выдачу" }).click();
  await expect(page.locator("span:visible").filter({ hasText: /^Завершена$/ }).first()).toBeVisible();
}

function round8(value: number) {
  return Number(value.toFixed(8));
}

async function verifyPricing(dealId: string) {
  const { data: snapshot, error } = await db
    .from("deal_pricing_snapshots")
    .select("*")
    .eq("deal_id", dealId)
    .single();
  expect(error).toBeNull();
  expect(snapshot).toBeTruthy();
  const { data: tier, error: tierError } = await db
    .from("pricing_tiers")
    .select("tier_key, economy_percent, merchant_percent")
    .eq("id", snapshot!.pricing_tier_id)
    .single();
  expect(tierError).toBeNull();
  expect(tier?.tier_key).toBe("beta_medium");
  expect(Number(snapshot!.rivant_percent)).toBe(3.5);
  expect(Number(snapshot!.merchant_percent)).toBe(Number(tier!.merchant_percent));
  expect(Number(snapshot!.client_bonus_percent)).toBe(
    Number(tier!.economy_percent) - 3.5 - Number(tier!.merchant_percent),
  );
  const expectedRate = round8(Number(snapshot!.rapira_rate) * (1 + Number(snapshot!.client_bonus_percent) / 100));
  const expectedUsdt = round8(Number(snapshot!.rub_amount) / expectedRate);
  const expectedRivant = round8(expectedUsdt * 0.035);
  expect(Number(snapshot!.client_rate)).toBe(expectedRate);
  expect(Number(snapshot!.usdt_amount)).toBe(expectedUsdt);
  expect(Number(snapshot!.rivant_usdt_amount)).toBe(expectedRivant);
  expect(Number(snapshot!.merchant_usdt_payout_amount)).toBe(round8(expectedUsdt - expectedRivant));
  expect(Date.parse(snapshot!.quote_created_at) - Date.parse(snapshot!.rapira_rate_fetched_at)).toBeLessThanOrEqual(60_000);
  const originalRate = snapshot!.client_rate;
  const mutation = await db.from("deal_pricing_snapshots").update({ client_rate: "1.00000000" }).eq("deal_id", dealId);
  expect(mutation.error).toBeTruthy();
  const { data: unchanged } = await db
    .from("deal_pricing_snapshots")
    .select("client_rate")
    .eq("deal_id", dealId)
    .single();
  expect(String(unchanged!.client_rate)).toBe(String(originalRate));
  return snapshot!;
}

async function verifyCompletedDeal(dealId: string, partsCount: number, txHash: string, pricing: Record<string, unknown>) {
  const [dealResult, planResult, partsResult, eventsResult, auditsResult, requestsResult] = await Promise.all([
    db.from("deals").select("*").eq("id", dealId).single(),
    db.from("deal_payout_plans").select("*").eq("deal_id", dealId).single(),
    db.from("deal_payout_parts").select("*").eq("deal_id", dealId).order("sequence_no"),
    db.from("deal_events").select("id, request_id, event_type").eq("deal_id", dealId),
    db.from("audit_logs").select("id, request_id, action, payload").eq("deal_id", dealId),
    db.from("deal_rpc_requests").select("request_id, action").eq("deal_id", dealId),
  ]);
  for (const result of [dealResult, planResult, partsResult, eventsResult, auditsResult, requestsResult]) {
    expect(result.error).toBeNull();
  }
  const deal = dealResult.data!;
  expect(deal.status).toBe("completed");
  expect(deal.usdt_release_tx_hash).toBe(txHash);
  expect(deal.usdt_release_wallet_address).toBe(canonicalWalletAddress);
  expect(String(deal.usdt_release_amount)).toBe(String(pricing.merchant_usdt_payout_amount));
  expect(planResult.data!.status).toBe("fully_sent");
  expect(partsResult.data).toHaveLength(partsCount);
  expect(partsResult.data!.every((part) => part.sent_at && part.proof_reference)).toBe(true);
  const sum = partsResult.data!.reduce((total, part) => total + Number(part.amount_rub), 0);
  expect(sum).toBe(Number(deal.rub_amount));
  expect(eventsResult.data!.length).toBeGreaterThan(8);
  expect(auditsResult.data!.length).toBeGreaterThan(8);
  expect(requestsResult.data!.length).toBeGreaterThan(8);
  const releaseAudit = auditsResult.data!.find((row) => row.action === "release_usdt");
  expect(releaseAudit?.payload).toMatchObject({
    merchant_id: merchantId,
    merchant_wallet_address: canonicalWalletAddress,
    network: "TRC20",
    tx_hash: txHash,
  });
  expect(Number(releaseAudit!.payload.merchant_payout_amount)).toBe(Number(pricing.merchant_usdt_payout_amount));
  expect(Number(releaseAudit!.payload.rivant_retained_amount)).toBe(
    round8(Number(pricing.usdt_amount) - Number(pricing.merchant_usdt_payout_amount)),
  );
}

function staticFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const entry = path.join(directory, name);
    return statSync(entry).isDirectory() ? staticFiles(entry) : [entry];
  });
}

test.beforeAll(() => {
  if (process.env.RIVANT_STAGING_E2E !== "1") {
    throw new Error("Refusing to run real staging E2E without RIVANT_STAGING_E2E=1.");
  }
  db = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
});

test.describe.serial("real staging cross-role flow", () => {
  test("Client → Admin → Merchant → Client → Admin completes 1/2/3 part deals", async ({ browser }) => {
    test.setTimeout(420_000);
    const client = await login(browser, "client");
    const admin = await login(browser, "admin");
    const merchant = await login(browser, "merchant");
    const issues: string[] = [];
    for (const page of [client.page, admin.page, merchant.page]) {
      page.on("pageerror", (error) => issues.push(error.message));
      page.on("response", (response) => {
        const url = new URL(response.url());
        const handledRapiraRetry =
          response.status() === 502 && response.request().method() === "POST" && url.pathname === "/api/deals";
        const handledDuplicateSubmit =
          response.status() === 400 && response.request().method() === "POST" && url.pathname === "/api/deals";
        if (response.status() >= 400 && !handledRapiraRetry && !handledDuplicateSubmit) {
          issues.push(`http ${response.status()}: ${response.request().method()} ${url.pathname}`);
        }
      });
      page.on("console", (message) => {
        const genericNetworkFailure =
          message.type() === "error" && message.text().startsWith("Failed to load resource:");
        if (["warning", "error"].includes(message.type()) && !genericNetworkFailure) {
          issues.push(`${message.type()}: ${message.text()}`);
        }
      });
    }

    await client.page.goto(`${baseURL}/`);
    await screenshot(client.page, "client-home-1440x900.png");
    const before = await db.from("deals").select("id", { count: "exact", head: true }).eq("client_id", clientId);
    expect(before.error).toBeNull();

    for (const parts of [1, 2, 3] as const) {
      const dealId = await createDeal(client.page, 25_000, String(parts), parts === 1);
      if (parts === 1) {
        completedDealId = dealId;
        await screenshot(client.page, "client-deal-waiting-usdt-1440x900.png");
      }
      const count = await db.from("deals").select("id", { count: "exact", head: true }).eq("client_id", clientId);
      expect(count.count).toBe((before.count ?? 0) + parts);
      const pricing = await verifyPricing(dealId);
      await reportUsdt(client.page, dealId);
      await adminConfirmAndAssign(admin.page, dealId, parts === 1);
      await merchantAcceptAndStart(merchant.page, dealId, parts, parts === 1);

      const { data: acceptedDeal } = await db
        .from("deals")
        .select("merchant_accepted_at, payout_due_at")
        .eq("id", dealId)
        .single();
      expect(Date.parse(acceptedDeal!.payout_due_at) - Date.parse(acceptedDeal!.merchant_accepted_at)).toBe(1_800_000);

      await merchantSendAll(merchant.page, parts, `staging-proof-${parts}`);
      if (parts === 1) {
        await admin.page.goto(`${baseURL}/admin/deals/${dealId}`);
        await screenshot(admin.page, "admin-payout-inspection-1440x900.png");
        await client.page.goto(`${baseURL}/deal/${dealId}`);
        await screenshot(client.page, "client-rub-sent-1440x900.png");
      }
      await clientConfirmRub(client.page, dealId);
      if (parts === 1) await screenshot(client.page, "client-usdt-release-pending-1440x900.png");

      if (parts === 1) {
        const deleteWallet = await db.from("merchant_release_wallets").delete().eq("merchant_id", merchantId);
        expect(deleteWallet.error).toBeNull();
        await expectAdminWalletBlock(
          admin.page,
          dealId,
          "Подтверждённый кошелёк исполнителя отсутствует",
        );
        const mismatch = await db.from("merchant_release_wallets").insert({
          merchant_id: merchantId,
          network: "ERC20",
          address: "0x2222222222222222222222222222222222222222",
          is_active: true,
          verification_status: "verified",
          verified_at: new Date().toISOString(),
          verified_by: adminId,
        });
        expect(mismatch.error).toBeNull();
        await expectAdminWalletBlock(
          admin.page,
          dealId,
          "Сеть кошелька исполнителя не совпадает с сетью сделки",
        );
        expect((await db.from("merchant_release_wallets").delete().eq("merchant_id", merchantId)).error).toBeNull();
        const unverified = await db.from("merchant_release_wallets").insert({
          id: "15000000-0000-0000-0000-000000000002",
          merchant_id: merchantId,
          network: "TRC20",
          address: canonicalWalletAddress,
          is_active: false,
          verification_status: "pending",
        });
        expect(unverified.error).toBeNull();
        await expectAdminWalletBlock(
          admin.page,
          dealId,
          "Кошелёк исполнителя неактивен или не подтверждён",
        );
        const restore = await db
          .from("merchant_release_wallets")
          .update({
            is_active: true,
            verification_status: "verified",
            verified_at: new Date().toISOString(),
            verified_by: adminId,
          })
          .eq("merchant_id", merchantId)
          .eq("network", "TRC20");
        expect(restore.error).toBeNull();
      }

      const txHash = `staging-ui-release-${parts}-${Date.now()}`;
      await releaseDeal(admin.page, dealId, txHash, parts === 1);
      if (parts === 1) await screenshot(admin.page, "admin-completed-1440x900.png");
      await merchant.page.goto(`${baseURL}/merchant/deals/${dealId}`);
      await expect(merchant.page.locator("strong:visible").filter({ hasText: txHash }).first()).toBeVisible();
      await expect(merchant.page.locator("strong:visible").filter({ hasText: /^Завершено$/ }).first()).toBeVisible();
      if (parts === 1) await screenshot(merchant.page, "merchant-completed-1440x900.png");
      await client.page.goto(`${baseURL}/deal/${dealId}`);
      await expect(client.page.locator("h2:visible").filter({ hasText: "Сделка завершена" })).toBeVisible();
      if (parts === 1) await screenshot(client.page, "client-completed-1440x900.png");
      await verifyCompletedDeal(dealId, parts, txHash, pricing);
    }

    expect(issues).toEqual([]);
    await Promise.all([client.context.close(), admin.context.close(), merchant.context.close()]);
  });

  test("support, SLA and overdue remain fail-closed", async ({ browser }) => {
    test.setTimeout(300_000);
    const client = await login(browser, "client");
    const admin = await login(browser, "admin");
    const merchant = await login(browser, "merchant");
    const support = await login(browser, "support");

    supportDealId = await createDeal(client.page, 25_000, "9");
    await reportUsdt(client.page, supportDealId);
    await adminConfirmAndAssign(admin.page, supportDealId);
    await merchantAcceptAndStart(merchant.page, supportDealId, 2);

    const dueDates = [20 * 60, 9 * 60, 4 * 60, -60];
    for (const seconds of dueDates) {
      const dueAt = new Date(Date.now() + seconds * 1000).toISOString();
      expect((await db.from("deals").update({ payout_due_at: dueAt }).eq("id", supportDealId)).error).toBeNull();
      await merchant.page.reload();
      if (seconds > 10 * 60) await expect(merchant.page.locator("span.text-slate-950:visible").filter({ hasText: /19:|20:/ }).first()).toBeVisible();
      else if (seconds > 5 * 60) await expect(merchant.page.locator("span.text-amber-600:visible").first()).toBeVisible();
      else if (seconds > 0) await expect(merchant.page.locator("span.text-red-600:visible").first()).toBeVisible();
      else await expect(merchant.page.locator("p:visible").filter({ hasText: "SLA просрочен. Статус автоматически не меняется." }).first()).toBeVisible();
    }

    const beforeEvents = await db
      .from("deal_events")
      .select("id", { count: "exact", head: true })
      .eq("deal_id", supportDealId)
      .eq("event_type", "sla_overdue");
    await admin.page.goto(`${baseURL}/admin/overdue`);
    await expect(admin.page.locator("span:visible").filter({ hasText: "SLA просрочен" }).first()).toBeVisible();
    await admin.page.reload();
    const afterEvents = await db
      .from("deal_events")
      .select("id", { count: "exact", head: true })
      .eq("deal_id", supportDealId)
      .eq("event_type", "sla_overdue");
    expect(afterEvents.count).toBe(beforeEvents.count);
    expect((await db.from("deals").select("status").eq("id", supportDealId).single()).data!.status).toBe(
      "rub_payout_in_progress",
    );

    await merchant.page.goto(`${baseURL}/merchant/deals/${supportDealId}`);
    await merchantSendAll(merchant.page, 2, "support-proof");
    await client.page.goto(`${baseURL}/deal/${supportDealId}`);
    await visibleButton(client.page, "Обратиться в поддержку").first().click();
    const supportDialog = client.page.getByRole("dialog", { name: "Обращение в поддержку" });
    await supportDialog.getByLabel("Причина").selectOption("payment_delayed");
    await supportDialog.getByLabel("Комментарий").fill("Staging support review");
    await supportDialog.getByRole("button", { name: "Отправить обращение" }).click();
    await expect(client.page.locator("h2:visible").filter({ hasText: "Обращение принято" })).toBeVisible();
    const supportResult = await db
      .from("deal_support_cases")
      .select("id")
      .eq("deal_id", supportDealId)
      .single();
    supportCaseId = supportResult.data!.id;

    await admin.page.goto(`${baseURL}/admin/deals/${supportDealId}`);
    await expect(admin.page.getByText(canonicalWalletAddress, { exact: true })).toBeVisible();
    await expect(admin.page.getByRole("button", { name: /Выдать USDT/ })).toHaveCount(0);
    await pageSupportOverrideBlocked(admin.page);

    await support.page.goto(`${baseURL}/support-center`);
    await screenshot(support.page, "support-queue-1440x900.png");
    await support.page.goto(`${baseURL}/support-center/${supportCaseId}`);
    await expect(support.page.getByText("Выдача USDT недоступна поддержке")).toBeVisible();
    await expect(support.page.getByText(canonicalWalletAddress, { exact: true })).toHaveCount(0);
    await support.page.getByRole("button", { name: "Начать review" }).click();
    await screenshot(support.page, "support-case-review-1440x900.png");
    await support.page.getByRole("button", { name: "Зафиксировать решение" }).click();
    await support.page.getByLabel("Результат проверки").fill("Платёж и proof проверены в staging.");
    await support.page.getByLabel("Причина решения").fill("Клиенту разрешено повторно проверить поступление.");
    await support.page.getByLabel("Следующий статус").selectOption("rub_sent");
    await support.page.getByRole("button", { name: "Сохранить решение" }).click();
    await expect(support.page.getByText(/Обращение закрыто/)).toBeVisible();
    await screenshot(support.page, "support-resolution-1440x900.png");

    const supportRelease = await support.page.evaluate(async (dealId) => {
      const response = await fetch(`/api/admin/deals/${dealId}/release-usdt`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ txHash: "support-forbidden", network: "TRC20" }),
      });
      return response.status;
    }, supportDealId);
    expect(supportRelease).toBe(403);
    expect((await db.from("deals").select("status").eq("id", supportDealId).single()).data!.status).toBe("rub_sent");

    await Promise.all([client.context.close(), admin.context.close(), merchant.context.close(), support.context.close()]);
  });

  test("sessions, role isolation, response privacy and responsive layouts pass", async ({ browser }) => {
    test.setTimeout(240_000);
    const client = await login(browser, "client");
    const merchant = await login(browser, "merchant");
    const admin = await login(browser, "admin");
    const support = await login(browser, "support");

    const noSession = await browser.newContext();
    const noSessionPage = await noSession.newPage();
    await noSessionPage.goto(`${baseURL}/beta-access`);
    expect(await noSessionPage.evaluate(async (id) => (await fetch(`/api/deals/${id}`)).status, completedDealId)).toBe(401);
    expect(await client.page.evaluate(async () => (await fetch("/api/admin/deals")).status)).toBe(403);

    const forged = await browser.newContext();
    await forged.addCookies([{ name: BETA_SESSION_COOKIE, value: "v1.forged", url: baseURL }]);
    const forgedPage = await forged.newPage();
    await forgedPage.goto(`${baseURL}/beta-access`);
    expect(await forgedPage.evaluate(async (id) => (await fetch(`/api/deals/${id}`)).status, completedDealId)).toBe(401);

    const now = Math.floor(Date.now() / 1000);
    const expired = createBetaSessionToken(
      {
        subjectId: clientId,
        role: "client",
        issuedAt: now - 7200,
        expiresAt: now - 3600,
        sessionVersion: BETA_SESSION_VERSION,
      },
      required("BETA_SESSION_SECRET"),
    );
    const expiredContext = await browser.newContext();
    await expiredContext.addCookies([{ name: BETA_SESSION_COOKIE, value: expired, url: baseURL }]);
    const expiredPage = await expiredContext.newPage();
    await expiredPage.goto(`${baseURL}/beta-access`);
    expect(await expiredPage.evaluate(async (id) => (await fetch(`/api/deals/${id}`)).status, completedDealId)).toBe(401);
    await expiredContext.close();

    expect((await db.from("deals").update({ client_id: supportId }).eq("id", completedDealId)).error).toBeNull();
    expect(await client.page.evaluate(async (id) => (await fetch(`/api/deals/${id}`)).status, completedDealId)).toBe(403);
    expect((await db.from("deals").update({ client_id: clientId }).eq("id", completedDealId)).error).toBeNull();

    const unassignedDealId = await createDeal(client.page, 25_000, "foreign-merchant");
    expect(
      await merchant.page.evaluate(async (id) => (await fetch(`/api/merchant/deals/${id}`)).status, unassignedDealId),
    ).toBe(403);

    const ownResponse = await client.page.evaluate(async (id) => {
      const response = await fetch(`/api/deals/${id}`, { headers: { "x-rivant-client-id": "spoofed" } });
      return { status: response.status, cache: response.headers.get("cache-control"), body: await response.text() };
    }, completedDealId);
    expect(ownResponse.status).toBe(200);
    expect(ownResponse.cache).toContain("private");
    expect(ownResponse.cache).toContain("no-store");
    expect(ownResponse.body).not.toContain(canonicalWalletAddress);
    const merchantBody = await merchant.page.evaluate(async (id) => (await fetch(`/api/merchant/deals/${id}`)).text(), completedDealId);
    const supportBody = await support.page.evaluate(async (id) => (await fetch(`/api/support/cases/${id}`)).text(), supportCaseId);
    expect(merchantBody).not.toContain(canonicalWalletAddress);
    expect(supportBody).not.toContain(canonicalWalletAddress);

    const invalid = await client.page.evaluate(async () => {
      const response = await fetch("/api/deals/not-a-uuid");
      return { status: response.status, body: await response.text() };
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).not.toMatch(/postgres|sqlstate|stack|relation .* does not exist/i);

    const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");
    for (const file of staticFiles(path.join(process.cwd(), ".next/static"))) {
      expect(readFileSync(file).includes(serviceKey), `service role leaked into ${file}`).toBe(false);
    }

    const responsivePages: Array<[Page, string]> = [
      [client.page, `/deal/${completedDealId}`],
      [merchant.page, `/merchant/deals/${completedDealId}`],
      [admin.page, `/admin/deals/${completedDealId}`],
      [support.page, `/support-center/${supportCaseId}`],
    ];
    for (const [page, target] of responsivePages) {
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto(`${baseURL}${target}`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    }

    await Promise.all([
      client.context.close(),
      merchant.context.close(),
      admin.context.close(),
      support.context.close(),
      noSession.close(),
      forged.close(),
    ]);
  });
});

async function pageSupportOverrideBlocked(page: Page) {
  await page.getByRole("button", { name: "Разрешить обращение" }).click();
  await page.getByLabel("Результат проверки").fill("Проверено");
  await page.getByLabel(/Ручное решение администратора/).check();
  await expect(page.getByRole("button", { name: "Зафиксировать решение" })).toBeDisabled();
  await page.keyboard.press("Escape");
}
