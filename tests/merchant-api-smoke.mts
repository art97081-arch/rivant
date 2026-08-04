import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMarkPartSentRpcArgs,
  buildPayoutPlanRpcArgs,
  buildSimpleMerchantRpcArgs,
  authorizeMerchantDealAssignment,
  authorizeMerchantMutationOrigin,
  calculatePayoutSla,
  canRevealMerchantPaymentDetails,
  isAllowedProofUrl,
  merchantRpcNames,
  normalizeMerchantPayoutReadModel,
  parseMarkPartSentPayload,
  parsePayoutPlanPayload,
  parseRequiredIdempotencyKey,
  sumPayoutPartsRub,
} from "../lib/api/merchant-api-contract.ts";
import {
  BETA_SESSION_COOKIE,
  BETA_SESSION_VERSION,
  authorizeBetaSessionCookie,
  betaRoleSubjects,
  createBetaSessionToken,
} from "../lib/auth/beta-session-core.ts";

const merchantId = betaRoleSubjects.merchant;
const dealId = "10000000-0000-0000-0000-000000000001";
const partId = "10000000-0000-0000-0000-000000000002";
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

test("signed merchant session is the only source of merchant identity", () => {
  const token = makeSession("merchant");
  assert.deepEqual(
    authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${token}`, ["merchant"], sessionSecret, nowSeconds),
    {
      ok: true,
      value: { subjectId: merchantId, role: "merchant", sessionVersion: BETA_SESSION_VERSION },
    },
  );

  assert.equal(authorizeBetaSessionCookie(null, ["merchant"], sessionSecret, nowSeconds).ok, false);
  assert.equal(
    authorizeBetaSessionCookie(
      `${BETA_SESSION_COOKIE}=${makeSession("client")}`,
      ["merchant"],
      sessionSecret,
      nowSeconds,
    ).ok,
    false,
  );
  assert.equal(
    authorizeBetaSessionCookie(
      `${BETA_SESSION_COOKIE}=${makeSession("merchant").replace("v1.", "v1.A")}`,
      ["merchant"],
      sessionSecret,
      nowSeconds,
    ).ok,
    false,
  );
  assert.equal(
    authorizeBetaSessionCookie(
      `${BETA_SESSION_COOKIE}=${makeSession("merchant", nowSeconds)}`,
      ["merchant"],
      sessionSecret,
      nowSeconds,
    ).ok,
    false,
  );
});

test("all merchant mutations require a UUID idempotency key", () => {
  assert.deepEqual(parseRequiredIdempotencyKey(requestId), { ok: true, value: requestId });
  assert.equal(parseRequiredIdempotencyKey(null).ok, false);
  assert.equal(parseRequiredIdempotencyKey("not-a-uuid").ok, false);
});

test("cookie-authenticated merchant mutations reject missing and cross-site Origin", () => {
  assert.deepEqual(authorizeMerchantMutationOrigin("https://riv.example/api/merchant/deals/1", "https://riv.example"), {
    ok: true,
    value: true,
  });
  assert.equal(authorizeMerchantMutationOrigin("https://riv.example/api/merchant/deals/1", null).ok, false);
  assert.equal(
    authorizeMerchantMutationOrigin("https://riv.example/api/merchant/deals/1", "https://attacker.example").ok,
    false,
  );
});

test("deal reads are limited to the assigned merchant and payment details stay hidden until accept", () => {
  assert.deepEqual(authorizeMerchantDealAssignment(merchantId, merchantId), { ok: true, value: true });
  assert.deepEqual(authorizeMerchantDealAssignment(betaRoleSubjects.client, merchantId), {
    ok: false,
    status: 403,
    error: { code: "forbidden", message: "Deal is assigned to another merchant." },
  });
  assert.equal(canRevealMerchantPaymentDetails(null), false);
  assert.equal(canRevealMerchantPaymentDetails("2026-08-03T10:00:00.000Z"), true);
});

test("merchant payout read-model exposes only canonical payout and release facts and fails closed on NULL", () => {
  assert.deepEqual(
    normalizeMerchantPayoutReadModel({
      merchantUsdtPayoutAmount: "872.45000000",
      releaseTxHash: null,
      releaseNetwork: null,
      releaseAmount: null,
      releasedAt: null,
    }),
    {
      merchantUsdtPayoutAmount: "872.45000000",
      release: { txHash: null, network: null, amount: null, releasedAt: null },
    },
  );
  assert.deepEqual(
    normalizeMerchantPayoutReadModel({
      merchantUsdtPayoutAmount: null,
      releaseTxHash: "tx-release-001",
      releaseNetwork: "TRC20",
      releaseAmount: "872.45000000",
      releasedAt: "2026-08-04T01:00:00.000Z",
    }),
    {
      merchantUsdtPayoutAmount: null,
      release: {
        txHash: "tx-release-001",
        network: "TRC20",
        amount: "872.45000000",
        releasedAt: "2026-08-04T01:00:00.000Z",
      },
    },
  );
});

test("payout plans accept exactly one, two, or three continuous parts", () => {
  const plans = [
    [{ sequenceNo: 1, amountRub: "1000.00", methodType: "sbp" }],
    [
      { sequenceNo: 1, amountRub: "400.00", methodType: "bank", bankName: "Test Bank" },
      { sequenceNo: 2, amountRub: "600.00", methodType: "card" },
    ],
    [
      { sequenceNo: 1, amountRub: "300.00", methodType: "sbp" },
      { sequenceNo: 2, amountRub: "300.00", methodType: "bank" },
      { sequenceNo: 3, amountRub: "400.00", methodType: "card" },
    ],
  ];

  for (const parts of plans) {
    const parsed = parsePayoutPlanPayload({ parts });
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(sumPayoutPartsRub(parsed.value.parts), BigInt(100_000));
  }

  assert.equal(parsePayoutPlanPayload({ parts: [] }).ok, false);
  assert.equal(
    parsePayoutPlanPayload({
      parts: [1, 2, 3, 4].map((sequenceNo) => ({ sequenceNo, amountRub: "250.00", methodType: "sbp" })),
    }).ok,
    false,
  );
  assert.equal(
    parsePayoutPlanPayload({
      parts: [
        { sequenceNo: 1, amountRub: "500.00", methodType: "sbp" },
        { sequenceNo: 3, amountRub: "500.00", methodType: "sbp" },
      ],
    }).ok,
    false,
  );
});

test("payout payload rejects identity, status, pricing, numeric amounts, and unsupported methods", () => {
  const validPart = { sequenceNo: 1, amountRub: "1000.00", methodType: "sbp" };
  for (const forbidden of ["merchantId", "status", "pricing", "snapshot", "clientId"]) {
    assert.equal(parsePayoutPlanPayload({ parts: [validPart], [forbidden]: "spoofed" }).ok, false);
  }
  assert.equal(parsePayoutPlanPayload({ parts: [{ ...validPart, amountRub: 1000 }] }).ok, false);
  assert.equal(parsePayoutPlanPayload({ parts: [{ ...validPart, methodType: "cash" }] }).ok, false);
  assert.equal(parsePayoutPlanPayload({ parts: [{ ...validPart, proofUrl: "https://example.test" }] }).ok, false);
});

test("merchant RPC arguments contain only server-resolved actor and validated business input", () => {
  const parsed = parsePayoutPlanPayload({
    parts: [{ sequenceNo: 1, amountRub: "1000", methodType: "sbp" }],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.deepEqual(merchantRpcNames, {
    accept: "deal_executor_accept",
    createPayoutPlan: "deal_create_payout_plan_merchant_api_v1",
    lockPayoutPlan: "deal_lock_payout_plan",
    startPayout: "deal_start_payout",
    markPartSent: "deal_mark_payout_part_sent_merchant_api_v1",
    markFiatSent: "deal_mark_fiat_sent",
    confirmUsdt: "deal_executor_confirm_usdt_received",
  });
  assert.deepEqual(buildSimpleMerchantRpcArgs(dealId, merchantId, requestId), {
    p_deal_id: dealId,
    p_actor_id: merchantId,
    p_request_id: requestId,
  });
  assert.deepEqual(buildPayoutPlanRpcArgs(dealId, merchantId, requestId, parsed.value), {
    p_deal_id: dealId,
    p_actor_id: merchantId,
    p_parts_count: 1,
    p_parts: [{ sequence_no: 1, amount_rub: "1000.00", method_type: "sbp", bank_name: null }],
    p_request_id: requestId,
  });
});

test("payout proof is required and HTTPS hosts are allowlisted exactly", () => {
  assert.equal(parseMarkPartSentPayload({}).ok, false);
  assert.equal(parseMarkPartSentPayload({ proofUrl: "http://storage.example/proof.png" }).ok, false);
  assert.equal(parseMarkPartSentPayload({ proofUrl: "https://storage.example/proof.png", status: "sent" }).ok, false);

  const parsed = parseMarkPartSentPayload({ proofReference: "bank-transfer-123" });
  assert.deepEqual(parsed, { ok: true, value: { proofReference: "bank-transfer-123" } });
  if (!parsed.ok) return;
  assert.deepEqual(buildMarkPartSentRpcArgs(dealId, merchantId, partId, requestId, parsed.value), {
    p_deal_id: dealId,
    p_actor_id: merchantId,
    p_part_id: partId,
    p_proof_url: null,
    p_proof_reference: "bank-transfer-123",
    p_request_id: requestId,
  });

  assert.equal(isAllowedProofUrl("https://storage.example/proof.png", ["storage.example"]), true);
  assert.equal(isAllowedProofUrl("https://evil.storage.example/proof.png", ["storage.example"]), false);
});

test("30-minute payout SLA is derived on the server and closes for terminal payout states", () => {
  const now = Date.parse("2026-08-03T10:00:00.000Z");
  assert.deepEqual(calculatePayoutSla("executor_accepted", "2026-08-03T10:30:00.000Z", now), {
    payoutDueAt: "2026-08-03T10:30:00.000Z",
    isPayoutOverdue: false,
    remainingSeconds: 1800,
  });
  assert.deepEqual(calculatePayoutSla("rub_payout_in_progress", "2026-08-03T09:59:59.000Z", now), {
    payoutDueAt: "2026-08-03T09:59:59.000Z",
    isPayoutOverdue: true,
    remainingSeconds: 0,
  });
  assert.equal(calculatePayoutSla("rub_sent", "2026-08-03T09:00:00.000Z", now).isPayoutOverdue, false);
});
