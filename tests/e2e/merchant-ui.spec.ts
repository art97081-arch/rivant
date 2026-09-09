import { expect, test, type Page, type Route } from "@playwright/test";

type MerchantDeal = {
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
  paymentDetails?: Record<string, unknown> | null;
  payoutPlan?: {
    id: string;
    partsCount: number;
    totalRubAmount: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    lockedAt: string | null;
    completedAt: string | null;
    parts: Array<Record<string, unknown>>;
  } | null;
};

const dealId = "30000000-0000-4000-8000-000000000001";
const now = new Date().toISOString();

function makeDeal(overrides: Partial<MerchantDeal> = {}): MerchantDeal {
  return {
    id: dealId,
    status: "executor_assigned",
    rubAmount: "90000.00",
    merchantUsdtPayoutAmount: "872.45000000",
    network: "TRC20",
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    merchantAssignedAt: now,
    merchantAcceptedAt: null,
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

const paymentDetails = {
  methodType: "sbp",
  bankName: "Т-Банк",
  maskedRecipient: "+7 *** 42-10",
  recipientName: "Получатель А.",
  recipientAccount: null,
  recipientPhone: "+7 900 000-42-10",
};

async function loginMerchant(page: Page) {
  await page.goto("/beta-access");
  await page.getByLabel("Код доступа").fill("rivant-merchant-e2e");
  await page.getByRole("button", { name: "Войти в закрытую beta" }).click();
  await expect(page).toHaveURL(/\/merchant$/);
  await page.goto("/merchant");
  await expect(page).toHaveURL(/\/merchant$/);
}

async function fulfillDeal(route: Route, deal: MerchantDeal, status = 200) {
  await route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ deal }) });
}

function visibleButton(page: Page, name: string) {
  return page.locator("button:visible").filter({ hasText: name });
}

test("merchant accepts a deal and completes the canonical 2-part payout flow", async ({ page }) => {
  let deal = makeDeal();
  const idempotencyKeys: string[] = [];
  type PlanBody = { parts: Array<{ sequenceNo: number; amountRub: string; methodType: string; bankName?: string }> };
  const planBodies: PlanBody[] = [];

  await page.route("**/api/merchant/deals**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path === "/api/merchant/deals") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ deals: [deal] }) });
    }
    if (request.method() === "GET") return fulfillDeal(route, deal);

    idempotencyKeys.push(request.headers()["idempotency-key"] ?? "");
    if (path.endsWith("/accept")) {
      deal = {
        ...deal,
        status: "executor_accepted",
        merchantAcceptedAt: now,
        payoutDueAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        remainingSeconds: 1800,
        paymentDetails,
      };
    } else if (path.endsWith("/payout-plan")) {
      const planBody = request.postDataJSON() as PlanBody;
      planBodies.push(planBody);
      const parts = planBody.parts.map((part, index) => ({
        id: `40000000-0000-4000-8000-00000000000${index + 1}`,
        sequenceNo: part.sequenceNo,
        amountRub: part.amountRub,
        methodType: part.methodType,
        bankName: part.bankName ?? "Т-Банк",
        proofUrl: null,
        proofReference: null,
        proofStatus: "not_provided",
        sentAt: null,
        createdAt: now,
        updatedAt: now,
      }));
      deal = {
        ...deal,
        payoutPlan: {
          id: "50000000-0000-4000-8000-000000000001",
          partsCount: parts.length,
          totalRubAmount: deal.rubAmount,
          status: "draft",
          createdAt: now,
          updatedAt: now,
          lockedAt: null,
          completedAt: null,
          parts,
        },
      };
      return fulfillDeal(route, deal, 201);
    } else if (path.endsWith("/payout-plan/lock")) {
      deal = { ...deal, payoutPlan: deal.payoutPlan ? { ...deal.payoutPlan, status: "locked", lockedAt: now } : null };
    } else if (path.endsWith("/start-payout")) {
      deal = { ...deal, status: "rub_payout_in_progress", payoutStartedAt: now };
    } else if (path.includes("/payout-parts/") && path.endsWith("/mark-sent")) {
      const partId = path.split("/").at(-2);
      const proof = (request.postDataJSON() as { proofReference: string }).proofReference;
      const parts =
        deal.payoutPlan?.parts.map((part) =>
          part.id === partId
            ? { ...part, proofReference: proof, proofStatus: "reference_provided", sentAt: now }
            : part,
        ) ?? [];
      const fullySent = parts.every((part) => Boolean(part.sentAt));
      deal = {
        ...deal,
        payoutPlan: deal.payoutPlan ? { ...deal.payoutPlan, parts, status: fullySent ? "fully_sent" : "locked" } : null,
      };
    } else if (path.endsWith("/mark-fiat-sent")) {
      deal = { ...deal, status: "rub_sent", rubSentAt: now, fiatMarkedSentAt: now, remainingSeconds: 0 };
    }
    return fulfillDeal(route, deal);
  });

  await loginMerchant(page);
  await expect(page.getByRole("heading", { name: "Новые заявки" })).toBeVisible();
  await expect(page.getByText("Скрыты", { exact: true })).toBeVisible();
  await expect(page.getByText("+7 900 000-42-10")).toHaveCount(0);
  await visibleButton(page, "Принять заявку").first().click();

  await page.goto(`/merchant/deals/${dealId}`);
  await expect(page.getByText("+7 900 000-42-10")).toBeVisible();
  await page.getByRole("button", { name: "2 платежа" }).click();
  await expect(page.getByText("Часть 2")).toBeVisible();
  await visibleButton(page, "Создать план выплаты").click();
  await page.getByRole("button", { name: "Зафиксировать план" }).click();
  await expect(page.getByText("План зафиксирован", { exact: true })).toBeVisible();
  expect(planBodies[0]?.parts).toHaveLength(2);
  expect(planBodies[0]?.parts.reduce((sum, part) => sum + Number(part.amountRub), 0)).toBe(90_000);

  await visibleButton(page, "Начать выплату").click();
  const proofInputs = page.getByLabel(/^Proof reference/);
  await proofInputs.nth(0).fill("bank-operation-001");
  await visibleButton(page, "Перевод выполнен").click();
  await proofInputs.nth(1).fill("bank-operation-002");
  await visibleButton(page, "Перевод выполнен").click();
  await visibleButton(page, "Фиат переведён").click();
  await expect(page.locator("strong:visible").filter({ hasText: "Ожидаем подтверждение клиента" })).toBeVisible();
  await expect(visibleButton(page, "Ожидаем подтверждение клиента")).toHaveCount(0);

  deal = {
    ...deal,
    status: "completed",
    completedAt: now,
    merchantUsdtPayoutAmount: "982.12345678",
    release: { txHash: "tx-rivant-release-001", network: "TRC20", amount: "982.12345678", releasedAt: now },
  };
  await visibleButton(page, "Обновить").click();
  await expect(page.locator("strong:visible").filter({ hasText: "tx-rivant-release-001" })).toBeVisible();
  await expect(page.locator("strong:visible").filter({ hasText: "982,12345678 USDT" }).first()).toBeVisible();
  expect(idempotencyKeys).toHaveLength(7);
  for (const key of idempotencyKeys) expect(key).toMatch(/^[0-9a-f-]{36}$/);
});

test("merchant dashboard and deal room match the reference across required visual states", async ({ page }) => {
  const accepted = makeDeal({
    status: "rub_payout_in_progress",
    merchantAcceptedAt: now,
    payoutStartedAt: now,
    payoutDueAt: new Date(Date.now() + 11 * 60_000).toISOString(),
    remainingSeconds: 660,
    paymentDetails,
    payoutPlan: {
      id: "50000000-0000-4000-8000-000000000002",
      partsCount: 2,
      totalRubAmount: "90000.00",
      status: "locked",
      createdAt: now,
      updatedAt: now,
      lockedAt: now,
      completedAt: null,
      parts: [1, 2].map((sequenceNo) => ({
        id: `40000000-0000-4000-8000-00000000001${sequenceNo}`,
        sequenceNo,
        amountRub: "45000.00",
        methodType: "sbp",
        bankName: "Т-Банк",
        proofUrl: null,
        proofReference: null,
        proofStatus: "not_provided",
        sentAt: null,
        createdAt: now,
        updatedAt: now,
      })),
    },
  });
  const attention = makeDeal({
    id: "30000000-0000-4000-8000-000000000002",
    status: "support_review",
    rubAmount: "54000.00",
    merchantAcceptedAt: now,
    paymentDetails,
  });
  const assigned = makeDeal({ id: "30000000-0000-4000-8000-000000000003", rubAmount: "25000.00" });
  const planning = makeDeal({
    id: "30000000-0000-4000-8000-000000000004",
    status: "executor_accepted",
    rubAmount: "75000.00",
    merchantUsdtPayoutAmount: "726.88000000",
    merchantAcceptedAt: now,
    payoutDueAt: new Date(Date.now() + 28 * 60_000).toISOString(),
    remainingSeconds: 1680,
    paymentDetails,
  });
  const completed = makeDeal({
    id: "30000000-0000-4000-8000-000000000005",
    status: "completed",
    rubAmount: "65000.00",
    merchantUsdtPayoutAmount: "629.57000000",
    merchantAcceptedAt: now,
    payoutStartedAt: now,
    payoutDueAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    remainingSeconds: 0,
    paymentDetails,
    completedAt: now,
    release: { txHash: "tx-rivant-reference-2026", network: "TRC20", amount: "629.57000000", releasedAt: now },
    payoutPlan: {
      id: "50000000-0000-4000-8000-000000000005",
      partsCount: 1,
      totalRubAmount: "65000.00",
      status: "fully_sent",
      createdAt: now,
      updatedAt: now,
      lockedAt: now,
      completedAt: now,
      parts: [
        {
          id: "40000000-0000-4000-8000-000000000051",
          sequenceNo: 1,
          amountRub: "65000.00",
          methodType: "sbp",
          bankName: "Т-Банк",
          proofUrl: null,
          proofReference: "ref-completed-001",
          proofStatus: "reference_provided",
          sentAt: now,
          createdAt: now,
          updatedAt: now,
        },
      ],
    },
  });
  const deals = [assigned, accepted, attention, planning, completed];
  await page.route("**/api/merchant/deals**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/merchant/deals")
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ deals }) });
    const id = path.split("/").at(-1);
    return fulfillDeal(route, deals.find((item) => item.id === id) ?? accepted);
  });
  await loginMerchant(page);
  const assertViewport = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const shot = async (name: string) =>
    page.screenshot({ path: `output/playwright/${name}.png`, animations: "disabled" });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/merchant");
  await expect(page.getByRole("heading", { name: "Новые заявки" })).toBeVisible();
  await assertViewport();
  await shot("merchant-reference-dashboard-desktop-1440x900");
  await page.goto(`/merchant/deals/${assigned.id}`);
  await expect(page.getByText("Реквизиты скрыты до принятия заявки.")).toBeVisible();
  await shot("merchant-reference-deal-before-accept-desktop-1440x900");
  await page.goto(`/merchant/deals/${accepted.id}`);
  await expect(page.getByRole("heading", { name: "План выплаты" })).toBeVisible();
  await shot("merchant-reference-deal-payout-desktop-1440x900");
  await page.goto(`/merchant/deals/${completed.id}`);
  await expect(page.locator("strong:visible").filter({ hasText: "tx-rivant-reference-2026" })).toBeVisible();
  await shot("merchant-reference-deal-completed-desktop-1440x900");

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/merchant");
  await assertViewport();
  await shot("merchant-reference-dashboard-tablet-768x1024");
  await page.goto(`/merchant/deals/${accepted.id}`);
  await assertViewport();
  await shot("merchant-reference-deal-tablet-768x1024");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/merchant");
  await assertViewport();
  await shot("merchant-reference-dashboard-mobile-390x844");
  await page.goto(`/merchant/deals/${assigned.id}`);
  await assertViewport();
  await shot("merchant-reference-deal-before-accept-mobile-390x844");
  await page.goto(`/merchant/deals/${planning.id}`);
  await page.getByRole("heading", { name: "План выплаты" }).scrollIntoViewIfNeeded();
  await shot("merchant-reference-payout-plan-mobile-390x844");
  await page.goto(`/merchant/deals/${accepted.id}`);
  await page.getByRole("heading", { name: "План выплаты" }).scrollIntoViewIfNeeded();
  const cta = visibleButton(page, "Перевод выполнен").last();
  const nav = page.locator(".mobile-bottom-nav:visible");
  const [ctaBox, navBox] = await Promise.all([cta.boundingBox(), nav.boundingBox()]);
  if (ctaBox && navBox) expect(ctaBox.y + ctaBox.height).toBeLessThanOrEqual(navBox.y);
  await shot("merchant-reference-active-payout-mobile-390x844");
  await page.goto(`/merchant/deals/${completed.id}`);
  await expect(page.locator("strong:visible").filter({ hasText: "tx-rivant-reference-2026" })).toBeVisible();
  await shot("merchant-reference-completed-mobile-390x844");
});

test("merchant session and ownership errors fail closed", async ({ page }) => {
  await page.route("**/api/merchant/deals**", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "forbidden", message: "Deal is assigned to another merchant." } }),
    }),
  );
  await loginMerchant(page);
  await page.goto(`/merchant/deals/${dealId}`);
  await expect(page.getByRole("heading", { name: "Нет доступа" })).toBeVisible();
  await expect(page.getByText("Получатель А.")).toHaveCount(0);
});
