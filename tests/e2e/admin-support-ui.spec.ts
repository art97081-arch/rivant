import { expect, test, type Page, type Route } from "@playwright/test";

import type {
  AdminDealDetail,
  AdminDealListItem,
  AssignableMerchant,
  SupportCaseDetail,
  SupportCaseListItem,
} from "../../lib/control-center-api";

const now = new Date().toISOString();
const dealId = "71000000-0000-4000-8000-000000000001";
const caseId = "72000000-0000-4000-8000-000000000001";
const merchantId = "73000000-0000-4000-8000-000000000001";
const methodId = "74000000-0000-4000-8000-000000000001";

function makeListDeal(
  id: string,
  status: AdminDealListItem["status"],
  overrides: Partial<AdminDealListItem> = {},
): AdminDealListItem {
  return {
    id,
    status,
    rubAmount: "90000.00",
    usdtAmount: "904.25000000",
    network: "TRC20",
    createdAt: now,
    updatedAt: now,
    merchantAcceptedAt: null,
    clientConfirmedRubAt: null,
    releaseReadyAt: null,
    payoutDueAt: null,
    isPayoutOverdue: false,
    remainingSeconds: null,
    overdueBySeconds: 0,
    paymentMethod: { methodType: "sbp", bankName: "Т-Банк" },
    merchant: null,
    merchantAssignedAt: null,
    payoutPlanStatus: null,
    sentPartsCount: 0,
    totalPartsCount: 0,
    supportStatus: null,
    ...overrides,
  };
}

function makeDetail(status: AdminDealListItem["status"] = "client_reported_usdt_sent"): AdminDealDetail {
  const base = makeListDeal(dealId, status);
  return {
    deal: {
      ...base,
      rate: "100.25",
      expiresAt: null,
      completedAt: null,
      clientReportedUsdtAt: now,
      usdtReceivedAt: null,
      payoutStartedAt: null,
      fiatMarkedSentAt: null,
      rubSentAt: null,
      merchantConfirmedUsdtAt: null,
      supportOpenedAt: null,
      cancelledAt: null,
      paymentMethod: { methodType: "sbp", bankName: "Т-Банк", maskedRecipient: "+7 *** 42-10" },
    },
    pricing: {
      pricingVersion: "beta_v1",
      pricingSource: "rapira",
      rapiraRate: "96.75",
      rapiraRateFetchedAt: now,
      rivantPercent: "3.50",
      clientRate: "100.25",
      rubAmount: "90000.00",
      usdtAmount: "904.25000000",
      rivantUsdtAmount: "31.64875000",
      merchantUsdtPayoutAmount: "872.60125000",
      quoteCreatedAt: now,
      quoteExpiresAt: now,
    },
    merchant: null,
    merchantReleaseWallet: null,
    payoutPlan: null,
    supportCases: [],
    release: {
      canReleaseUsdt: false,
      releaseBlockingReasons: [
        "wrong_status",
        "client_not_confirmed",
        "merchant_not_assigned",
        "merchant_not_accepted",
        "payout_plan_missing",
      ],
      canonicalMerchantPayoutAmount: "872.60125000",
      rivantRetainedAmount: "31.64875000",
      network: null,
      txHash: null,
      releasedAmount: null,
      releasedAt: null,
      adminReceiptOverride: false,
    },
    timeline: [
      {
        id: "75000000-0000-4000-8000-000000000001",
        kind: "event",
        actorType: "client",
        type: "client_reported_usdt_sent",
        previousStatus: "waiting_for_usdt",
        newStatus: "client_reported_usdt_sent",
        createdAt: now,
      },
      {
        id: "76000000-0000-4000-8000-000000000001",
        kind: "audit",
        actorType: "client",
        type: "deal_report_usdt_sent",
        entityType: "deal",
        createdAt: now,
      },
    ],
  };
}

const merchant: AssignableMerchant = {
  id: merchantId,
  publicCode: "MR-0042",
  displayAlias: "Merchant North",
  status: "active",
  methods: [
    {
      id: methodId,
      methodType: "sbp",
      bankName: "Т-Банк",
      displayName: "Основной СБП",
      minRub: "10000",
      maxRub: "300000",
      dailyLimitRub: "1000000",
      availableRub: "450000",
    },
  ],
  activeDealsCount: 2,
  overdueDealsCount: 0,
  limits: { reserveRub: "500000", dailyLimitRub: "1000000", availableRub: "450000" },
};

function supportCase(status: "open" | "in_review" | "resolved" = "open") {
  return {
    id: caseId,
    dealId,
    openedByType: "client",
    reason: "payment_delayed" as const,
    comment: "RUB не поступили после сообщения исполнителя.",
    status,
    resolution: status === "resolved" ? "Платёж подтверждён по банковской операции." : null,
    evidenceUrls: ["https://evidence.example.test/case-001.png"],
    createdAt: now,
    updatedAt: now,
    resolvedAt: status === "resolved" ? now : null,
  };
}

function addPayoutAndSupport(detail: AdminDealDetail) {
  const next = structuredClone(detail);
  next.deal.status = "support_review";
  next.deal.merchantAcceptedAt = now;
  next.deal.merchantAssignedAt = now;
  next.deal.payoutStartedAt = now;
  next.deal.rubSentAt = now;
  next.deal.payoutDueAt = new Date(Date.now() - 5 * 60_000).toISOString();
  next.deal.isPayoutOverdue = false;
  next.deal.remainingSeconds = 0;
  next.merchant = {
    ...merchant,
    profileStatus: "active",
    merchantStatus: "active",
    acceptedAt: now,
    payoutDueAt: next.deal.payoutDueAt,
    isPayoutOverdue: false,
    remainingSeconds: 0,
    overdueBySeconds: 0,
    paymentMethod: { id: methodId, methodType: "sbp", bankName: "Т-Банк", displayName: "Основной СБП" },
  };
  next.merchantReleaseWallet = {
    network: "TRC20",
    address: "TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrM",
    status: "verified",
    source: "merchant_profile",
    verifiedAt: now,
  };
  next.deal.merchant = { id: merchantId, displayAlias: merchant.displayAlias, status: "active" };
  next.deal.paymentMethod = { methodType: "sbp", bankName: "Т-Банк", maskedRecipient: "+7 *** 42-10" };
  next.deal.payoutPlanStatus = "fully_sent";
  next.deal.sentPartsCount = 2;
  next.deal.totalPartsCount = 2;
  next.deal.supportStatus = "open";
  next.payoutPlan = {
    id: "77000000-0000-4000-8000-000000000001",
    partsCount: 2,
    totalRubAmount: "90000.00",
    status: "fully_sent",
    createdAt: now,
    updatedAt: now,
    lockedAt: now,
    completedAt: now,
    parts: [1, 2].map((sequenceNo) => ({
      id: `78000000-0000-4000-8000-00000000000${sequenceNo}`,
      sequenceNo,
      amountRub: "45000.00",
      methodType: "sbp",
      bankName: "Т-Банк",
      sentAt: now,
      proofReference: `bank-proof-${sequenceNo}`,
      proofUrl: null,
      proofStatus: "reference_provided",
      createdAt: now,
      updatedAt: now,
    })),
  };
  next.supportCases = [supportCase("open")];
  next.release.releaseBlockingReasons = ["wrong_status", "client_not_confirmed", "support_case_open"];
  return next;
}

async function login(page: Page, code: string) {
  await page.goto("/beta-access");
  await page.getByLabel("Код доступа").fill(code);
  await page.getByRole("button", { name: "Войти в закрытую beta" }).click();
  await expect(page).toHaveURL(code.includes("support") ? /\/support-center$/ : /\/admin$/);
}

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

test("admin operates queues, support resolution and canonical release", async ({ page }) => {
  let detail = makeDetail();
  const ids = ["02", "03", "04", "05", "06", "07"];
  const statuses: AdminDealListItem["status"][] = [
    "usdt_received",
    "rub_payout_in_progress",
    "rub_sent",
    "usdt_release_pending",
    "support_review",
    "executor_accepted",
  ];
  let listDeals = [
    detail.deal,
    ...statuses.map((status, index) =>
      makeListDeal(
        `71000000-0000-4000-8000-0000000000${ids[index]}`,
        status,
        status === "support_review" ? { supportStatus: "open" } : {},
      ),
    ),
  ];
  const mutationBodies: Array<{ path: string; body: Record<string, unknown>; key: string }> = [];
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });

  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path === "/api/admin/deals")
      return json(route, { deals: listDeals, nextCursor: null });
    if (request.method() === "GET" && path === "/api/admin/merchants") return json(route, { merchants: [merchant] });
    if (request.method() === "GET" && path === `/api/admin/deals/${dealId}`) return json(route, detail);
    if (request.method() === "GET" && path === "/api/admin/support-cases")
      return json(route, { cases: [{ ...supportCase("open"), deal: detail.deal }] });
    if (request.method() === "GET" && path === `/api/admin/support-cases/${caseId}`)
      return json(route, {
        case: supportCase("open"),
        deal: detail.deal,
        merchant: detail.merchant,
        payoutPlan: detail.payoutPlan,
        release: detail.release,
        timeline: detail.timeline,
      });
    if (request.method() === "POST") {
      const body = request.postDataJSON() as Record<string, unknown>;
      mutationBodies.push({ path, body, key: request.headers()["idempotency-key"] ?? "" });
      if (path.endsWith("/confirm-usdt")) {
        detail.deal.status = "usdt_received";
        detail.deal.usdtReceivedAt = now;
      } else if (path.endsWith("/assign")) {
        detail.deal.status = "executor_assigned";
        detail.deal.merchantAssignedAt = now;
        detail.merchant = {
          ...merchant,
          paymentMethod: { id: methodId, methodType: "sbp", bankName: "Т-Банк", displayName: "Основной СБП" },
        };
      } else if (path.endsWith("/support/resolve")) {
        detail.deal.status = "usdt_release_pending";
        detail.deal.clientConfirmedRubAt = now;
        detail.deal.supportStatus = null;
        detail.supportCases = [supportCase("resolved")];
        detail.release.canReleaseUsdt = true;
        detail.release.releaseBlockingReasons = [];
      } else if (path.endsWith("/release-usdt")) {
        detail.deal.status = "completed";
        detail.deal.completedAt = now;
        detail.release = {
          ...detail.release,
          canReleaseUsdt: false,
          releaseBlockingReasons: ["wrong_status", "already_released"],
          network: String(body.network),
          txHash: String(body.txHash),
          releasedAmount: detail.release.canonicalMerchantPayoutAmount,
          releasedAt: now,
        };
      }
      listDeals = listDeals.map((item) => (item.id === dealId ? detail.deal : item));
      return json(route, detail);
    }
    return route.fallback();
  });

  await login(page, "rivant-admin-e2e");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  await expect(page.getByRole("main").getByRole("heading", { name: "Операционные очереди" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ожидают подтверждения USDT" })).toBeVisible();
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
  await page.screenshot({
    path: "output/playwright/admin-control-dashboard-desktop-1440x900.png",
    fullPage: true,
    animations: "disabled",
  });

  await page.goto(`/admin/deals/${dealId}`);
  await expect(page.getByRole("heading", { name: /RVN-/ })).toBeVisible();
  await page.getByRole("button", { name: "Подтвердить поступление USDT" }).click();
  await page.getByLabel("Причина подтверждения").fill("Проверено по входящей транзакции");
  await page.getByRole("button", { name: "Подтвердить USDT", exact: true }).click();
  await expect(page.getByText("Назначить исполнителя", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Назначить исполнителя" }).click();
  await page.getByText("Merchant North", { exact: true }).click();
  await page.getByRole("button", { name: "Назначить исполнителя" }).last().click();
  await expect(page.getByText("Исполнитель назначен", { exact: true }).first()).toBeVisible();

  detail = addPayoutAndSupport(detail);
  await page.goto(`/admin/deals/${dealId}`);
  await expect(page.getByText("bank-proof-1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Разрешить обращение" })).toBeVisible();
  await page.screenshot({
    path: "output/playwright/admin-control-deal-support-desktop-1440x900.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Разрешить обращение" }).click();
  await page.getByLabel("Результат проверки").fill("Платёж подтверждён по банковской операции.");
  await page.getByLabel("Причина решения").fill("Evidence и payout parts проверены оператором.");
  await page.getByLabel(/Ручное решение администратора/).check();
  await page.getByRole("button", { name: "Зафиксировать решение" }).click();
  await expect(page.getByRole("button", { name: "Выдать USDT исполнителю" })).toBeVisible();

  await page.getByRole("button", { name: "Выдать USDT исполнителю" }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Финальная выдача USDT" })
      .getByText("TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrM", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Проверьте сеть и адрес перед подтверждением")).toBeVisible();
  await page.screenshot({
    path: "output/playwright/admin-release-wallet-modal-desktop-1440x900.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByLabel("TXID", { exact: true }).fill("tx-admin-control-release-001");
  await page.getByLabel(/Я проверил TXID/).check();
  await page.getByRole("button", { name: "Перейти к финальному подтверждению" }).click();
  await expect(page.getByText(/Вы подтверждаете, что вручную отправили/)).toBeVisible();
  await page.screenshot({
    path: "output/playwright/admin-release-wallet-confirm-desktop-1440x900.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Да, зафиксировать выдачу" }).click();
  await expect(page.getByText("Завершена", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("tx-admin-control-release-001")).toBeVisible();
  expect(mutationBodies).toHaveLength(4);
  for (const mutation of mutationBodies) expect(mutation.key).toMatch(/^[0-9a-f-]{36}$/);
  expect(mutationBodies.at(-1)?.body).not.toHaveProperty("amount");
  expect(mutationBodies.at(-1)?.body).not.toHaveProperty("address");
  expect(mutationBodies.find((item) => item.path.endsWith("/support/resolve"))?.body).toMatchObject({
    adminOverride: true,
    reason: "Evidence и payout parts проверены оператором.",
  });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(`/admin/deals/${dealId}`);
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
  await page.screenshot({
    path: "output/playwright/admin-control-deal-tablet-768x1024.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
  await page.screenshot({
    path: "output/playwright/admin-control-dashboard-mobile-390x844.png",
    fullPage: true,
    animations: "disabled",
  });
  expect(browserErrors).toEqual([]);
});

test("support reviews and resolves a case without release authority", async ({ page }) => {
  const detail = addPayoutAndSupport(makeDetail());
  let supportDetail: SupportCaseDetail = {
    case: supportCase("open"),
    deal: detail.deal,
    merchant: detail.merchant,
    payoutPlan: detail.payoutPlan,
    release: {
      canReleaseUsdt: false,
      releaseBlockingReasons: ["support_case_open"],
      network: null,
      txHash: null,
      releasedAt: null,
    },
    timeline: detail.timeline,
  };
  let list: SupportCaseListItem[] = [{ ...supportCase("open"), deal: detail.deal }];
  const bodies: Record<string, unknown>[] = [];

  await page.route("**/api/support/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path === "/api/support/cases") return json(route, { cases: list });
    if (request.method() === "GET") return json(route, supportDetail);
    const body = request.postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    if (path.endsWith("/review")) supportDetail = { ...supportDetail, case: supportCase("in_review") };
    if (path.endsWith("/resolve")) {
      supportDetail = {
        ...supportDetail,
        case: supportCase("resolved"),
        deal: { ...supportDetail.deal, status: "rub_payout_in_progress" },
      };
      list = [{ ...supportCase("resolved"), deal: supportDetail.deal }];
    }
    return json(route, supportDetail);
  });
  await page.route(`**/api/admin/deals/${dealId}/release-usdt`, (route) =>
    json(route, { error: { code: "forbidden", message: "Support cannot release USDT." } }, 403),
  );

  await login(page, "rivant-support-e2e");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/support-center");
  await expect(page.getByRole("heading", { name: "Очередь обращений" })).toBeVisible();
  await page.getByRole("link", { name: "Открыть" }).click();
  await expect(page.getByText("Выдача USDT недоступна поддержке")).toBeVisible();
  await expect(page.getByText("TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrM", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Выдать USDT/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Начать review" }).click();
  await expect(page.getByRole("button", { name: "Зафиксировать решение" })).toBeVisible();
  await page.getByRole("button", { name: "Зафиксировать решение" }).click();
  await page.getByLabel("Результат проверки").fill("Проверено по evidence.");
  await page.getByLabel("Причина решения").fill("Перевод подтверждён.");
  await page.getByRole("button", { name: "Сохранить решение" }).click();
  await expect(page.getByText(/Обращение закрыто/)).toBeVisible();
  expect(bodies.at(-1)).toMatchObject({ adminOverride: false });

  const forbidden = await page.evaluate(async (id) => {
    const response = await fetch(`/api/admin/deals/${id}/release-usdt`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ txHash: "forbidden", network: "TRC20" }),
    });
    return response.status;
  }, dealId);
  expect(forbidden).toBe(403);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/support-center/${caseId}`);
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(true);
  await page.screenshot({
    path: "output/playwright/support-control-case-mobile-390x844.png",
    fullPage: true,
    animations: "disabled",
  });
});

test("admin release fails closed when the assigned merchant has no verified wallet", async ({ page }) => {
  const detail = addPayoutAndSupport(makeDetail());
  detail.deal.status = "usdt_release_pending";
  detail.deal.clientConfirmedRubAt = now;
  detail.deal.supportStatus = "resolved";
  detail.supportCases = [supportCase("resolved")];
  detail.merchantReleaseWallet = null;
  detail.release.canReleaseUsdt = false;
  detail.release.releaseBlockingReasons = ["merchant_wallet_missing"];

  await page.route(`**/api/admin/deals/${dealId}`, (route) => json(route, detail));
  await login(page, "rivant-admin-e2e");
  await page.goto(`/admin/deals/${dealId}`);

  await expect(page.getByText("Подтверждённый кошелёк исполнителя отсутствует")).toBeVisible();
  await expect(page.getByRole("button", { name: "Выдача USDT заблокирована" })).toBeDisabled();
});

test("admin and support UI fail closed on missing or wrong sessions", async ({ page }) => {
  await login(page, "rivant-admin-e2e");
  await page.route("**/api/admin/deals**", (route) =>
    json(route, { error: { code: "unauthenticated", message: "Session expired" } }, 401),
  );
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Сессия закрытой beta истекла" })).toBeVisible();

  await page.route("**/api/support/cases**", (route) =>
    json(route, { error: { code: "forbidden", message: "Wrong role" } }, 403),
  );
  await page.goto("/support-center");
  await expect(page.getByRole("heading", { name: "Доступ запрещён" })).toBeVisible();
});
