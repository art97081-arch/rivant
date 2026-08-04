import { expect, test, type Page, type Route } from "@playwright/test";

type DealStatus =
  | "waiting_for_usdt"
  | "client_reported_usdt_sent"
  | "usdt_received"
  | "executor_assigned"
  | "executor_accepted"
  | "rub_payout_in_progress"
  | "rub_sent"
  | "usdt_release_pending"
  | "support_review"
  | "completed";

type DealFixture = {
  id: string;
  clientId: string;
  status: DealStatus;
  usdtAmount: number;
  rubAmount: number;
  rate: number;
  network: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  payoutDueAt: string;
  merchantAssignedAt: string | null;
  merchantAcceptedAt: string | null;
  completedAt: string | null;
  paymentDetails: Record<string, unknown>;
  payoutParts: Array<Record<string, unknown>>;
  supportCases: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
};

function makeDeal(status: DealStatus = "waiting_for_usdt"): DealFixture {
  const now = new Date().toISOString();
  return {
    id: "10000000-0000-4000-8000-000000000001",
    clientId: "00000000-0000-0000-0000-000000000001",
    status,
    usdtAmount: 283.55521529,
    rubAmount: 25_000,
    rate: 88.166245,
    network: "TRC20",
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    payoutDueAt: new Date(Date.now() + 1_800_000).toISOString(),
    merchantAssignedAt: status === "waiting_for_usdt" ? null : now,
    merchantAcceptedAt: ["executor_accepted", "rub_payout_in_progress", "rub_sent", "usdt_release_pending", "completed"].includes(status) ? now : null,
    completedAt: status === "completed" ? now : null,
    paymentDetails: { methodType: "sbp", bankName: "СБП", maskedRecipient: "**** 0000" },
    payoutParts: [],
    supportCases: [],
    events: [{ id: "event-1", actor: "system", eventType: "deal_created", previousStatus: null, newStatus: "waiting_for_usdt", payload: { title: "Заявка создана" }, createdAt: now }],
  };
}

async function loginClient(page: Page) {
  await page.goto("/beta-access");
  await page.getByLabel("Код доступа").fill("rivant-client-e2e");
  await page.getByRole("button", { name: "Войти в закрытую beta" }).click();
  await expect(page).toHaveURL(/\/$/);
}

function visibleButton(page: Page, name: string) {
  return page.locator("button:visible").filter({ hasText: name });
}

async function fulfillDeal(route: Route, deal: ReturnType<typeof makeDeal>, status = 200) {
  await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(status < 400 ? { deal } : { error: "Request failed." }) });
}

test("client creates a DB-backed deal once and follows the canonical flow", async ({ page }) => {
  let deal = makeDeal();
  let createRequests = 0;
  let createBody: Record<string, unknown> | undefined;
  let createKey = "";

  await page.route("**/api/deals**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/deals" && request.method() === "POST") {
      createRequests += 1;
      createBody = request.postDataJSON() as Record<string, unknown>;
      createKey = request.headers()["idempotency-key"] ?? "";
      await new Promise((resolve) => setTimeout(resolve, 180));
      return fulfillDeal(route, deal, 201);
    }
    if (path.endsWith("/report-usdt-sent")) {
      deal = { ...deal, status: "client_reported_usdt_sent", updatedAt: new Date().toISOString() };
      return fulfillDeal(route, deal);
    }
    if (path.endsWith("/confirm")) {
      deal = { ...deal, status: "usdt_release_pending", updatedAt: new Date().toISOString() };
      return fulfillDeal(route, deal);
    }
    return fulfillDeal(route, deal);
  });

  await loginClient(page);
  await page.locator("#desktop-payout-recipient").fill("+7 900 000-00-00");
  await visibleButton(page, "Начать обмен").dblclick();
  await expect(page).toHaveURL(new RegExp(`/deal/${deal.id}$`));
  expect(createRequests).toBe(1);
  expect(createKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(Object.keys(createBody ?? {}).sort()).toEqual(["network", "paymentDetails", "rubAmount"]);
  expect(createBody).not.toHaveProperty("clientId");
  expect(createBody).not.toHaveProperty("rate");
  expect(createBody).not.toHaveProperty("usdtAmount");

  await page.reload();
  const desktopDeal = page.locator(".client-deal-desktop-app:visible");
  await expect(desktopDeal.locator("h1").filter({ hasText: "283,56 USDT" })).toBeVisible();
  await expect(desktopDeal.getByText("TTestRivantTRC20Address00000000001", { exact: true })).toBeVisible();
  await expect(page.getByText("TQ8nRivantTRC20xK7p4Yz92Lp6A", { exact: true })).toHaveCount(0);
  await expect(visibleButton(page, "RUB получены")).toHaveCount(0);

  await visibleButton(page, "Я отправил USDT").click();
  await expect(page.locator("h2:visible").filter({ hasText: "Проверяем USDT" })).toBeVisible();
  await expect(visibleButton(page, "Я отправил USDT")).toHaveCount(0);

  deal = { ...deal, status: "executor_assigned", merchantAssignedAt: new Date().toISOString() };
  await visibleButton(page, "Обновить").click();
  await expect(page.locator("h2:visible").filter({ hasText: "Исполнитель назначен" })).toBeVisible();
  await expect(desktopDeal.getByText("Обезличенно", { exact: true })).toBeVisible();

  const sentAt = new Date().toISOString();
  deal = {
    ...deal,
    status: "rub_sent",
    payoutParts: [
      { id: "part-1", sequenceNo: 1, amountRub: 12_500, methodType: "sbp", bankName: "СБП", sentAt, proofUrl: "https://forbidden.test/proof" },
      { id: "part-2", sequenceNo: 2, amountRub: 12_500, methodType: "card", bankName: "Т-Банк", sentAt, merchantId: "must-not-render" },
    ],
  };
  await visibleButton(page, "Обновить").click();
  await expect(desktopDeal.getByText("Перевод 1 из 2", { exact: true })).toBeVisible();
  await expect(desktopDeal.getByText("12 500 ₽", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("https://forbidden.test/proof")).toHaveCount(0);
  await expect(page.getByText("must-not-render")).toHaveCount(0);

  await visibleButton(page, "RUB получены").click();
  await expect(page.locator("h2:visible").filter({ hasText: "Готовим выдачу USDT" })).toBeVisible();
  await expect(visibleButton(page, "RUB получены")).toHaveCount(0);

  deal = { ...deal, status: "completed", completedAt: new Date().toISOString() };
  await visibleButton(page, "Обновить").click();
  await expect(page.locator("h2:visible").filter({ hasText: "Сделка завершена" })).toBeVisible();
});

test("support drawer submits a real case without fake evidence", async ({ page }) => {
  let deal = makeDeal("rub_sent");
  let supportBody: Record<string, unknown> | undefined;
  await page.route("**/api/deals/**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/support")) {
      supportBody = route.request().postDataJSON() as Record<string, unknown>;
      deal = { ...deal, status: "support_review" };
      return fulfillDeal(route, deal, 201);
    }
    return fulfillDeal(route, deal);
  });
  await loginClient(page);
  await page.goto(`/deal/${deal.id}`);
  await visibleButton(page, "Обратиться в поддержку").first().click();
  await page.getByRole("dialog", { name: "Обращение в поддержку" }).getByLabel("Причина").selectOption("wrong_amount");
  await page.getByLabel("Комментарий").fill("Получена другая сумма");
  await page.getByRole("button", { name: "Отправить обращение" }).click();
  await expect(page.locator("h2:visible").filter({ hasText: "Обращение принято" })).toBeVisible();
  expect(supportBody).toEqual({ reason: "wrong_amount", comment: "Получена другая сумма", evidenceUrls: [] });
});

test("create errors stay in beta UI and never create a mock deal", async ({ page }) => {
  await page.route("**/api/deals", (route) => route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "Rapira rate service is unavailable." }) }));
  await loginClient(page);
  await page.locator("#desktop-payout-recipient").fill("+7 900 000-00-00");
  await visibleButton(page, "Начать обмен").click();
  await expect(page.getByRole("alert").filter({ hasText: "Rapira" }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("legacy exchange route cannot create a mock deal in beta", async ({ page }) => {
  await loginClient(page);
  await page.goto("/start-exchange?amount=1000&network=TRC20&method=sbp");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: /Продайте USDT/ })).toBeVisible();
  await expect(page).not.toHaveURL(/\/deal\//);
});

test("missing beta deposit address fails closed without exposing the mock wallet", async ({ page }) => {
  const deal = { ...makeDeal(), network: "BEP20" };
  await page.route("**/api/deals/**", (route) => fulfillDeal(route, deal));
  await loginClient(page);
  await page.goto(`/deal/${deal.id}`);
  await expect(page.getByRole("alert").filter({ hasText: "Адрес для сети BEP20 не настроен" }).first()).toBeVisible();
  await expect(visibleButton(page, "Я отправил USDT")).toBeDisabled();
  await expect(page.getByText("TQ8nRivantTRC20xK7p4Yz92Lp6A", { exact: true })).toHaveCount(0);
});

for (const [status, message] of [[401, "Сессия закрытой beta истекла"], [403, "Нет доступа"], [404, "Сделка не найдена"]] as const) {
  test(`deal room handles ${status} without a silent mock fallback`, async ({ page }) => {
    await page.route("**/api/deals/**", (route) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error: "Rejected" }) }));
    await loginClient(page);
    await page.goto("/deal/10000000-0000-4000-8000-000000000099");
    await expect(page.getByRole("heading", { name: message })).toBeVisible();
    await expect(page.getByText("RVNT-", { exact: false })).toHaveCount(0);
  });
}

test("responsive client screens have no horizontal overflow and preserve the CTA", async ({ page }) => {
  test.setTimeout(60_000);
  const deal = makeDeal();
  await page.route("**/api/deals/**", (route) => fulfillDeal(route, deal));
  await loginClient(page);
  const viewports = [
    { width: 390, height: 844, name: "390x844" },
    { width: 768, height: 1024, name: "768x1024" },
    { width: 1440, height: 900, name: "1440x900" },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.locator('input[id$="payout-recipient"]:visible').fill("+7 900 000-00-00");
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const cta = visibleButton(page, "Начать обмен");
    const nav = page.locator(".mobile-bottom-nav:visible");
    if (await nav.count()) {
      const [ctaBox, navBox] = await Promise.all([cta.boundingBox(), nav.boundingBox()]);
      if (ctaBox && navBox) expect(ctaBox.y + ctaBox.height).toBeLessThanOrEqual(navBox.y);
    }
    await page.screenshot({ path: `output/playwright/client-home-${viewport.name}.png`, fullPage: true, animations: "disabled" });
    await page.goto(`/deal/${deal.id}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `output/playwright/client-deal-${viewport.name}.png`, fullPage: true, animations: "disabled" });
  }
});
