import { expect, test, type Page, type Route } from "@playwright/test";

type TestDeal = {
  id: string;
  status: string;
  rubAmount: string;
  merchantUsdtPayoutAmount: string | null;
  network: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  merchantAssignedAt: string | null;
  merchantAcceptedAt: string | null;
  payoutStartedAt: string | null;
  payoutDueAt: string | null;
  fiatMarkedSentAt: string | null;
  rubSentAt: string | null;
  merchantConfirmedUsdtAt: string | null;
  isPayoutOverdue: boolean;
  remainingSeconds: number | null;
  release: { txHash: string | null; network: string | null; amount: string | null; releasedAt: string | null };
  paymentDetails: null;
  payoutPlan: null;
};

const now = new Date().toISOString();

function makeDeal(id: string, status: string, rubAmount: string, overrides: Partial<TestDeal> = {}): TestDeal {
  return {
    id,
    status,
    rubAmount,
    merchantUsdtPayoutAmount: "872.45000000",
    network: "TRC20",
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    merchantAssignedAt: now,
    merchantAcceptedAt: status === "executor_assigned" ? null : now,
    payoutStartedAt: null,
    payoutDueAt: null,
    fiatMarkedSentAt: null,
    rubSentAt: null,
    merchantConfirmedUsdtAt: null,
    isPayoutOverdue: false,
    remainingSeconds: null,
    release: { txHash: null, network: null, amount: null, releasedAt: null },
    paymentDetails: null,
    payoutPlan: null,
    ...overrides,
  };
}

async function loginMerchant(page: Page) {
  await page.goto("/beta-access");
  await page.getByLabel("Код доступа").fill("rivant-merchant-e2e");
  await page.getByRole("button", { name: "Войти в закрытую beta" }).click();
  await expect(page).toHaveURL(/\/merchant$/);
}

async function fulfill(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

test("all merchant sections share the approved operational fintech design", async ({ page }) => {
  let deals = [
    makeDeal("61000000-0000-4000-8000-000000000001", "executor_assigned", "25000.00"),
    makeDeal("61000000-0000-4000-8000-000000000002", "rub_payout_in_progress", "90000.00", {
      payoutStartedAt: now,
      payoutDueAt: new Date(Date.now() + 12 * 60_000).toISOString(),
      remainingSeconds: 720,
    }),
    makeDeal("61000000-0000-4000-8000-000000000003", "support_review", "65000.00", {
      isPayoutOverdue: true,
      remainingSeconds: 0,
    }),
    makeDeal("61000000-0000-4000-8000-000000000004", "completed", "50000.00", {
      completedAt: now,
      release: { txHash: "tx-merchant-section-001", network: "TRC20", amount: "486.12000000", releasedAt: now },
    }),
  ];
  const idempotencyKeys: string[] = [];

  await page.route("**/api/merchant/deals**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path === "/api/merchant/deals") return fulfill(route, { deals });
    if (request.method() === "POST" && path.endsWith("/accept")) {
      idempotencyKeys.push(request.headers()["idempotency-key"] ?? "");
      const id = path.split("/").at(-2);
      deals = deals.map((deal) =>
        deal.id === id ? { ...deal, status: "executor_accepted", merchantAcceptedAt: now } : deal,
      );
      return fulfill(route, { deal: deals.find((deal) => deal.id === id) });
    }
    return route.fallback();
  });

  await loginMerchant(page);

  const sections = [
    ["requests", "Заявки"],
    ["payments", "Методы"],
    ["disputes", "Споры"],
    ["reviews", "Отзывы"],
    ["analytics", "Аналитика"],
    ["profile", "Профиль"],
    ["settings", "Настройки"],
  ] as const;

  for (const viewport of [
    { label: "desktop-1440x900", width: 1440, height: 900 },
    { label: "mobile-390x844", width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const [path, heading] of sections) {
      await page.goto(`/merchant/${path}`);
      await expect(page.getByRole("main").getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBe(true);
      await page.screenshot({
        path: `output/playwright/merchant-${path}-${viewport.label}.png`,
        animations: "disabled",
        fullPage: true,
      });
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/merchant/requests");
  await page.getByRole("button", { name: "Принять", exact: true }).click();
  await expect(page.getByText("Заявка принята", { exact: true })).toBeVisible();
  expect(idempotencyKeys).toHaveLength(1);
  expect(idempotencyKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
});

test("merchant section API errors fail closed without mock fallback", async ({ page }) => {
  await page.route("**/api/merchant/deals", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "forbidden", message: "Forbidden" } }),
    }),
  );
  await loginMerchant(page);
  await page.goto("/merchant/requests");
  await expect(page.getByRole("heading", { name: "Доступ запрещён" })).toBeVisible();
  await expect(page.getByText("25 000 ₽")).toHaveCount(0);
});
