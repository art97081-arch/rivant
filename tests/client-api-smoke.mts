import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  authorizeClientDealOwner,
  buildClientTransitionRpcArgs,
  buildCreateDealRpcArgs,
  buildOpenSupportCaseRpcArgs,
  clientDealRpcNames,
  parseCreateDealPayload,
  parsePricingPreviewPayload,
  parseRapiraRatesPayload,
  parseSupportCasePayload,
  resolveCreateRequestId,
  resolveRequestId,
} from "../lib/api/client-api-contract.ts";
import {
  BETA_SESSION_COOKIE,
  BETA_SESSION_VERSION,
  authorizeBetaSessionCookie,
  betaRoleSubjects,
  createBetaSessionToken,
} from "../lib/auth/beta-session-core.ts";
import { calculatePricingPreview } from "../lib/api/pricing-preview-core.ts";

const clientId = betaRoleSubjects.client;
const dealId = "10000000-0000-0000-0000-000000000001";
const requestId = "20000000-0000-0000-0000-000000000001";
const sessionSecret = "test-only-beta-session-secret-32-bytes-minimum";
const nowSeconds = 1_800_000_000;

function makeSession(role: "client" | "merchant", expiresAt = nowSeconds + 3600) {
  return createBetaSessionToken(
    {
      subjectId: betaRoleSubjects[role],
      role,
      issuedAt: nowSeconds,
      expiresAt,
      sessionVersion: BETA_SESSION_VERSION,
    },
    sessionSecret,
  );
}

function deniedStatus(result: ReturnType<typeof authorizeBetaSessionCookie>) {
  assert.equal(result.ok, false);
  return result.ok ? 0 : result.status;
}

test("create payload accepts only client business input and optional requestId", () => {
  const result = parseCreateDealPayload({
    requestId,
    clientId: "ffffffff-ffff-ffff-ffff-ffffffffffff",
    rubAmount: 25_000,
    network: "TRC20",
    paymentDetails: {
      methodType: "sbp",
      bankName: "Test Bank",
      recipientPhone: "+7 999 000 1234",
    },
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.requestId, requestId);
  assert.equal(result.value.rubAmount, "25000.00");
  assert.equal(result.value.paymentDetails.maskedRecipient, "**** 1234");
  assert.equal("clientId" in result.value, false);
});

test("create payload ignores caller identity and rejects frontend pricing and legacy USDT input", () => {
  const spoofedIdentity = parseCreateDealPayload({
    clientId: "attacker-controlled-value",
    rubAmount: 25_000,
    network: "TRC20",
    paymentDetails: { methodType: "sbp", recipientPhone: "+79990001234" },
  });
  assert.equal(spoofedIdentity.ok, true);
  if (spoofedIdentity.ok) assert.equal("clientId" in spoofedIdentity.value, false);

  for (const forbidden of ["usdtAmount", "rate", "pricing", "snapshot", "merchantPayout", "rapiraRate"]) {
    const result = parseCreateDealPayload({
      rubAmount: 25_000,
      network: "TRC20",
      paymentDetails: { methodType: "sbp", recipientPhone: "+79990001234" },
      [forbidden]: 1,
    });
    assert.equal(result.ok, false, `${forbidden} must be rejected`);
  }
});

test("Rapira parser selects only the USDT/RUB close rate", () => {
  const result = parseRapiraRatesPayload({
    code: 0,
    data: [
      { symbol: "BTC/USDT", close: 60_000 },
      { symbol: "USDT/RUB", close: 81.6 },
    ],
  });

  assert.deepEqual(result, { ok: true, value: "81.60000000" });
});

test("pricing preview accepts only RUB and matches Pricing Engine positive-decimal rounding", () => {
  assert.deepEqual(parsePricingPreviewPayload({ rubAmount: 25_000 }), {
    ok: true,
    value: { rubAmount: "25000.00" },
  });
  assert.equal(parsePricingPreviewPayload({ rubAmount: 25_000, rate: 100 }).ok, false);
  assert.equal(parsePricingPreviewPayload({ rubAmount: 4_999 }).ok, false);

  assert.deepEqual(
    calculatePricingPreview({
      rubAmount: "25000.00",
      rapiraRate: "81.60000000",
      economyPercent: "14.0000",
      rivantPercent: "3.5000",
      merchantPercent: "4.2500",
      merchantMinPercent: "3.8000",
    }),
    { rate: "86.70000000", usdtAmount: "288.35063437" },
  );
});

test("RPC builders use the idempotent create wrapper and server-resolved actor", () => {
  const create = parseCreateDealPayload({
    rubAmount: "5000.00",
    network: "BEP20",
    paymentDetails: { methodType: "card", recipientAccount: "2200 0000 0000 1234" },
  });
  assert.equal(create.ok, true);
  if (!create.ok) return;

  assert.deepEqual(clientDealRpcNames, {
    create: "deal_create_priced_idempotent_v1",
    reportUsdtSent: "deal_report_usdt_sent",
    confirmRubReceived: "deal_confirm_rub_received",
    openSupportCase: "deal_open_support_case",
  });
  assert.deepEqual(
    buildCreateDealRpcArgs(create.value, clientId, requestId, "81.60000000", "2026-07-31T00:00:00.000Z"),
    {
      p_request_id: requestId,
      p_client_id: clientId,
      p_rub_amount: "5000.00",
      p_rapira_rate: "81.60000000",
      p_rapira_rate_fetched_at: "2026-07-31T00:00:00.000Z",
      p_payment_details: create.value.paymentDetails,
      p_network: "BEP20",
      p_tx_hash: null,
      p_deal_metadata: { source: "client_api_v1" },
    },
  );
  assert.deepEqual(buildCreateDealRpcArgs(create.value, clientId, requestId, null, null), {
    p_request_id: requestId,
    p_client_id: clientId,
    p_rub_amount: "5000.00",
    p_rapira_rate: null,
    p_rapira_rate_fetched_at: null,
    p_payment_details: create.value.paymentDetails,
    p_network: "BEP20",
    p_tx_hash: null,
    p_deal_metadata: { source: "client_api_v1" },
  });
  assert.deepEqual(buildClientTransitionRpcArgs(dealId, clientId, requestId), {
    p_deal_id: dealId,
    p_actor_id: clientId,
    p_request_id: requestId,
  });
});

test("support payload and RPC arguments cannot set deal status", () => {
  const parsed = parseSupportCasePayload({
    reason: "payment_delayed",
    comment: "The payout has not arrived.",
    evidenceUrls: ["https://project.supabase.co/storage/v1/object/private/proof.png"],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.deepEqual(buildOpenSupportCaseRpcArgs(dealId, clientId, requestId, parsed.value), {
    p_deal_id: dealId,
    p_actor_id: clientId,
    p_reason: "payment_delayed",
    p_comment: "The payout has not arrived.",
    p_evidence_urls: ["https://project.supabase.co/storage/v1/object/private/proof.png"],
    p_request_id: requestId,
  });
  assert.equal(parseSupportCasePayload({ reason: "other", evidenceUrls: [], status: "completed" }).ok, false);
});

test("create idempotency key is required, UUID-only, and consistent across header and body", () => {
  assert.deepEqual(resolveCreateRequestId(requestId, undefined), { ok: true, value: requestId });
  assert.deepEqual(resolveCreateRequestId(null, requestId), { ok: true, value: requestId });
  assert.equal(resolveCreateRequestId(null, undefined).ok, false);
  assert.equal(resolveCreateRequestId("not-a-uuid", undefined).ok, false);
  assert.equal(resolveCreateRequestId(requestId, "30000000-0000-0000-0000-000000000001").ok, false);

  assert.deepEqual(
    resolveRequestId(null, () => requestId),
    { ok: true, value: requestId },
  );
});

test("signed client session resolves the server-side actor", () => {
  const token = makeSession("client");
  const result = authorizeBetaSessionCookie(
    `other=value; ${BETA_SESSION_COOKIE}=${token}`,
    ["client"],
    sessionSecret,
    nowSeconds,
  );

  assert.deepEqual(result, {
    ok: true,
    value: { subjectId: clientId, role: "client", sessionVersion: BETA_SESSION_VERSION },
  });
});

test("missing, wrong-role, forged, and expired sessions fail closed", () => {
  assert.equal(deniedStatus(authorizeBetaSessionCookie(null, ["client"], sessionSecret, nowSeconds)), 401);

  const merchant = authorizeBetaSessionCookie(
    `${BETA_SESSION_COOKIE}=${makeSession("merchant")}`,
    ["client"],
    sessionSecret,
    nowSeconds,
  );
  assert.equal(deniedStatus(merchant), 403);

  const forged = makeSession("client").replace("v1.", "v1.A");
  assert.equal(
    deniedStatus(authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${forged}`, ["client"], sessionSecret, nowSeconds)),
    401,
  );

  const expired = makeSession("client", nowSeconds);
  assert.equal(
    deniedStatus(
      authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${expired}`, ["client"], sessionSecret, nowSeconds),
    ),
    401,
  );
});

test("foreign deal ownership is rejected with 403", () => {
  assert.deepEqual(authorizeClientDealOwner(clientId, clientId), { ok: true, value: true });
  assert.deepEqual(authorizeClientDealOwner("00000000-0000-0000-0000-000000000099", clientId), {
    ok: false,
    status: 403,
    error: "Client does not own this deal.",
  });
});

test("Client Orders read model derives ownership only from the server actor", () => {
  const route = readFileSync(new URL("../app/api/client/deals/route.ts", import.meta.url), "utf8");
  const readModel = readFileSync(new URL("../lib/api/client-read-model.ts", import.meta.url), "utf8");
  assert.match(route, /requireClientActor\(request\)/);
  assert.match(route, /actor\.value\.subjectId/);
  assert.match(readModel, /\.eq\("client_id", actorClientId\)/);
  assert.match(readModel, /\.eq\("client_id", actorClientId\)[\s\S]*\.in\("deal_id", dealIds\)/);
  assert.doesNotMatch(route, /searchParams\.get\(["']clientId/);
});

test("Client Account and AML responses contain no demo or internal identity fields", () => {
  const accountRoute = readFileSync(new URL("../app/api/client/account/route.ts", import.meta.url), "utf8");
  const readModel = readFileSync(new URL("../lib/api/client-read-model.ts", import.meta.url), "utf8");
  const amlPage = readFileSync(new URL("../app/aml/page.tsx", import.meta.url), "utf8");
  assert.match(accountRoute, /authPath !== "auth_v1"/);
  assert.match(readModel, /displayName/);
  assert.match(readModel, /authMethods/);
  assert.match(readModel, /mfaEnabled/);
  assert.doesNotMatch(readModel, /provider_subject/);
  assert.doesNotMatch(amlPage, /amlPreviewResult|riskScore|mock-data/);
  assert.match(amlPage, /Проверки AML появятся здесь после их выполнения/);
});

test("beta and production Client pages have no silent mock fallback", () => {
  for (const path of ["../app/orders/page.tsx", "../app/account/page.tsx", "../app/aml/page.tsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /NEXT_PUBLIC_APP_MODE === "mock"/);
    assert.doesNotMatch(source, /\["mock", "beta"\]/);
  }
  const shell = readFileSync(new URL("../components/layout/app-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /zone !== "client" \|\| IS_EXPLICIT_MOCK_MODE \|\| authV1User/);
});
