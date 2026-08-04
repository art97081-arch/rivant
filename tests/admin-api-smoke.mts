import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  adminRpcNames,
  authorizeMutationOrigin,
  buildAssignRpcArgs,
  buildConfirmUsdtRpcArgs,
  buildReleaseUsdtRpcArgs,
  buildResolveSupportRpcArgs,
  calculateAdminSla,
  calculateReleaseReadiness,
  encodeAdminCursor,
  parseAdminDealFilters,
  parseAssignPayload,
  parseConfirmUsdtPayload,
  parseReleaseUsdtPayload,
  parseRequiredIdempotencyKey,
  parseResolveSupportPayload,
  selectCanonicalMerchantReleaseWallet,
} from "../lib/api/admin-api-contract.ts";
import {
  parseSupportCaseFilters,
  parseSupportResolvePayload,
  parseSupportReviewPayload,
} from "../lib/api/support-api-contract.ts";
import {
  BETA_SESSION_COOKIE,
  BETA_SESSION_VERSION,
  authorizeBetaSessionCookie,
  betaRoleSubjects,
  createBetaSessionToken,
} from "../lib/auth/beta-session-core.ts";

const adminId = betaRoleSubjects.admin;
const supportId = betaRoleSubjects.support;
const merchantId = betaRoleSubjects.merchant;
const dealId = "10000000-0000-0000-0000-000000000001";
const caseId = "10000000-0000-0000-0000-000000000002";
const methodId = "10000000-0000-0000-0000-000000000003";
const requestId = "20000000-0000-0000-0000-000000000001";
const secret = "test-only-beta-session-secret-32-bytes-minimum";
const nowSeconds = 1_800_000_000;

function session(role: "client" | "merchant" | "admin" | "support", expiresAt = nowSeconds + 3600) {
  return createBetaSessionToken(
    {
      subjectId: betaRoleSubjects[role],
      role,
      issuedAt: nowSeconds,
      expiresAt,
      sessionVersion: BETA_SESSION_VERSION,
    },
    secret,
  );
}

test("admin and support roles are resolved only from signed sessions", () => {
  assert.equal(
    authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${session("admin")}`, ["admin"], secret, nowSeconds).ok,
    true,
  );
  assert.equal(
    authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${session("support")}`, ["support", "admin"], secret, nowSeconds)
      .ok,
    true,
  );
  for (const role of ["client", "merchant", "support"] as const) {
    const result = authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${session(role)}`, ["admin"], secret, nowSeconds);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 403);
  }
  assert.equal(authorizeBetaSessionCookie(null, ["admin"], secret, nowSeconds).ok, false);
  assert.equal(
    authorizeBetaSessionCookie(
      `${BETA_SESSION_COOKIE}=${session("admin").replace("v1.", "v1.A")}`,
      ["admin"],
      secret,
      nowSeconds,
    ).ok,
    false,
  );
  assert.equal(
    authorizeBetaSessionCookie(`${BETA_SESSION_COOKIE}=${session("admin", nowSeconds)}`, ["admin"], secret, nowSeconds)
      .ok,
    false,
  );
});

test("mutations require UUID idempotency and strict same-origin", () => {
  assert.deepEqual(parseRequiredIdempotencyKey(requestId), { ok: true, value: requestId });
  assert.equal(parseRequiredIdempotencyKey(null).ok, false);
  assert.equal(parseRequiredIdempotencyKey("invalid").ok, false);
  assert.equal(authorizeMutationOrigin("https://riv.example/api/admin", "https://riv.example").ok, true);
  assert.equal(authorizeMutationOrigin("https://riv.example/api/admin", null).ok, false);
  assert.equal(authorizeMutationOrigin("https://riv.example/api/admin", "https://evil.example").ok, false);
});

test("admin deal filters are allowlisted, bounded, and cursor-based", () => {
  const cursor = encodeAdminCursor({ createdAt: "2026-08-03T10:00:00.000Z", id: dealId });
  const parsed = parseAdminDealFilters(
    `https://riv.example/api/admin/deals?status=usdt_received&merchantAssigned=false&supportOpen=true&overdue=false&limit=25&cursor=${cursor}`,
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value.status, "usdt_received");
    assert.equal(parsed.value.limit, 25);
    assert.deepEqual(parsed.value.cursor, { createdAt: "2026-08-03T10:00:00.000Z", id: dealId });
  }
  assert.equal(parseAdminDealFilters("https://riv.example/api/admin/deals?limit=1000").ok, false);
  assert.equal(parseAdminDealFilters("https://riv.example/api/admin/deals?order=raw_sql").ok, false);
  assert.equal(parseAdminDealFilters("https://riv.example/api/admin/deals?status=completed%29.or.true").ok, false);
});

test("admin confirm accepts manual_admin only and cannot spoof actor or watcher", () => {
  const parsed = parseConfirmUsdtPayload({ source: "manual_admin", reason: "USDT verified in reserve wallet" });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(buildConfirmUsdtRpcArgs(dealId, adminId, requestId, parsed.value), {
    p_deal_id: dealId,
    p_actor_id: adminId,
    p_source: "manual_admin",
    p_reason: "USDT verified in reserve wallet",
    p_request_id: requestId,
  });
  assert.equal(parseConfirmUsdtPayload({ source: "blockchain_watcher", reason: "spoof" }).ok, false);
  assert.equal(parseConfirmUsdtPayload({ source: "manual_admin", reason: "ok", adminId: merchantId }).ok, false);
});

test("assignment treats merchant and method as target resources, not actor identity", () => {
  const parsed = parseAssignPayload({ merchantId, paymentMethodId: methodId });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(buildAssignRpcArgs(dealId, adminId, requestId, parsed.value), {
    p_deal_id: dealId,
    p_actor_id: adminId,
    p_merchant_id: merchantId,
    p_payment_method_id: methodId,
    p_request_id: requestId,
  });
  assert.equal(parseAssignPayload({ merchantId: "bad", paymentMethodId: null }).ok, false);
  assert.equal(parseAssignPayload({ merchantId, paymentMethodId: null, status: "executor_assigned" }).ok, false);
});

test("support resolution is bounded and support cannot request admin override", () => {
  const input = {
    supportCaseId: caseId,
    resolution: "Continue payout after evidence review",
    reason: "Payment evidence verified",
    targetStatus: "rub_payout_in_progress",
    adminOverride: false,
  } as const;
  const parsed = parseResolveSupportPayload(input);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(buildResolveSupportRpcArgs(dealId, supportId, requestId, parsed.value), {
    p_deal_id: dealId,
    p_case_id: caseId,
    p_actor_id: supportId,
    p_resolution: input.resolution,
    p_target_status: input.targetStatus,
    p_reason: input.reason,
    p_admin_override: false,
    p_request_id: requestId,
  });
  assert.equal(parseResolveSupportPayload({ ...input, reason: "" }).ok, false);
  assert.equal(
    parseSupportResolvePayload({ ...input, dealId, adminOverride: true }).ok,
    false,
    "support role must not request admin override",
  );
  assert.equal(parseSupportReviewPayload({ dealId }).ok, true);
  assert.equal(parseSupportReviewPayload({ dealId, status: "in_review" }).ok, false);
  assert.equal(parseSupportCaseFilters("https://riv.example/api/support/cases?status=in_review&limit=20").ok, true);
});

test("release accepts only TXID/network/note and never a caller-controlled amount or status", () => {
  const parsed = parseReleaseUsdtPayload({ txHash: "tx-123", network: "TRC20", note: "Manual beta release" });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const args = buildReleaseUsdtRpcArgs(dealId, adminId, requestId, parsed.value);
  assert.deepEqual(args, {
    p_deal_id: dealId,
    p_actor_id: adminId,
    p_tx_hash: "tx-123",
    p_network: "TRC20",
    p_note: "Manual beta release",
    p_request_id: requestId,
  });
  assert.equal("p_release_amount" in args, false);
  assert.equal("p_wallet_address" in args, false);
  for (const forbidden of [
    "releaseAmount",
    "merchantPayoutAmount",
    "address",
    "walletAddress",
    "status",
    "clientConfirmed",
    "adminId",
  ]) {
    assert.equal(parseReleaseUsdtPayload({ txHash: "tx-123", network: "TRC20", [forbidden]: "spoof" }).ok, false);
  }
  assert.equal(parseReleaseUsdtPayload({ txHash: "", network: "TRC20" }).ok, false);
  assert.equal(parseReleaseUsdtPayload({ txHash: "tx-123", network: "SOL" }).ok, false);
});

test("RPC map uses only payload-aware Admin API wrappers", () => {
  assert.deepEqual(adminRpcNames, {
    confirmUsdt: "deal_confirm_usdt_received_admin_api_v1",
    assignMerchant: "deal_assign_executor_admin_api_v1",
    resolveSupport: "deal_resolve_support_case_admin_api_v1",
    releaseUsdt: "deal_release_usdt_admin_api_v1",
    reviewSupport: "deal_review_support_case_admin_api_v1",
  });
});

test("SLA and overdue fields are derived from server timestamps without status mutation", () => {
  const now = Date.parse("2026-08-03T10:00:00.000Z");
  assert.deepEqual(calculateAdminSla("rub_payout_in_progress", "2026-08-03T09:55:00.000Z", now), {
    payoutDueAt: "2026-08-03T09:55:00.000Z",
    isPayoutOverdue: true,
    remainingSeconds: 0,
    overdueBySeconds: 300,
  });
  assert.equal(calculateAdminSla("rub_sent", "2026-08-03T09:55:00.000Z", now).isPayoutOverdue, false);
});

test("release readiness reports every backend blocking reason", () => {
  const ready = calculateReleaseReadiness({
    status: "usdt_release_pending",
    clientConfirmedRubAt: "2026-08-03T10:00:00Z",
    hasAdminOverride: false,
    merchantId,
    merchantAcceptedAt: "2026-08-03T09:00:00Z",
    payoutPlanStatus: "fully_sent",
    payoutPlanValid: true,
    hasBlockingSupport: false,
    canonicalPayoutAmount: "97.50000000",
    clientUsdtAmount: "100.00000000",
    releasedAt: null,
    releaseTxHash: null,
    merchantWalletState: "ready",
  });
  assert.deepEqual(ready, { canReleaseUsdt: true, releaseBlockingReasons: [] });

  const blocked = calculateReleaseReadiness({
    status: "support_review",
    clientConfirmedRubAt: null,
    hasAdminOverride: false,
    merchantId: null,
    merchantAcceptedAt: null,
    payoutPlanStatus: null,
    payoutPlanValid: false,
    hasBlockingSupport: true,
    canonicalPayoutAmount: null,
    clientUsdtAmount: "100.00000000",
    releasedAt: "2026-08-03T10:00:00Z",
    releaseTxHash: "tx-old",
    merchantWalletState: "missing",
  });
  assert.equal(blocked.canReleaseUsdt, false);
  assert.deepEqual(blocked.releaseBlockingReasons, [
    "wrong_status",
    "client_not_confirmed",
    "merchant_not_assigned",
    "merchant_not_accepted",
    "payout_plan_missing",
    "support_case_open",
    "canonical_payout_missing",
    "already_released",
  ]);
});

test("canonical merchant wallet is network-specific, active, verified, and owned by the assigned merchant", () => {
  const verifiedAt = "2026-08-03T09:30:00.000Z";
  const wallet = {
    merchantId,
    network: "TRC20" as const,
    address: "TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrM",
    isActive: true,
    verificationStatus: "verified" as const,
    verifiedAt,
    source: "merchant_profile" as const,
  };
  assert.deepEqual(selectCanonicalMerchantReleaseWallet([wallet], merchantId, "TRC20"), {
    state: "ready",
    wallet: {
      network: "TRC20",
      address: wallet.address,
      status: "verified",
      source: "merchant_profile",
      verifiedAt,
    },
  });
  assert.equal(selectCanonicalMerchantReleaseWallet([], merchantId, "TRC20").state, "missing");
  assert.equal(
    selectCanonicalMerchantReleaseWallet([{ ...wallet, network: "ERC20" }], merchantId, "TRC20").state,
    "network_mismatch",
  );
  assert.equal(
    selectCanonicalMerchantReleaseWallet([{ ...wallet, isActive: false }], merchantId, "TRC20").state,
    "not_verified",
  );
  assert.equal(
    selectCanonicalMerchantReleaseWallet(
      [{ ...wallet, verificationStatus: "pending", verifiedAt: null }],
      merchantId,
      "TRC20",
    ).state,
    "not_verified",
  );
  assert.equal(
    selectCanonicalMerchantReleaseWallet([{ ...wallet, merchantId: supportId }], merchantId, "TRC20").state,
    "missing",
  );
});

test("wallet readiness fails closed for missing, mismatched, and unverified addresses", () => {
  const base = {
    status: "usdt_release_pending",
    clientConfirmedRubAt: "2026-08-03T10:00:00Z",
    hasAdminOverride: false,
    merchantId,
    merchantAcceptedAt: "2026-08-03T09:00:00Z",
    payoutPlanStatus: "fully_sent",
    payoutPlanValid: true,
    hasBlockingSupport: false,
    canonicalPayoutAmount: "97.50000000",
    clientUsdtAmount: "100.00000000",
    releasedAt: null,
    releaseTxHash: null,
  };
  assert.deepEqual(calculateReleaseReadiness({ ...base, merchantWalletState: "missing" }).releaseBlockingReasons, [
    "merchant_wallet_missing",
  ]);
  assert.deepEqual(
    calculateReleaseReadiness({ ...base, merchantWalletState: "network_mismatch" }).releaseBlockingReasons,
    ["merchant_wallet_network_mismatch"],
  );
  assert.deepEqual(
    calculateReleaseReadiness({ ...base, merchantWalletState: "not_verified" }).releaseBlockingReasons,
    ["merchant_wallet_not_verified"],
  );
});

test("client and merchant DB adapters do not select the Admin wallet read-model", () => {
  for (const adapter of ["../lib/api/deals.ts", "../lib/api/merchant-deals.ts"]) {
    const source = readFileSync(new URL(adapter, import.meta.url), "utf8");
    assert.equal(source.includes("merchant_release_wallets"), false, `${adapter} must not query release wallets`);
    assert.equal(source.includes("usdt_release_wallet_address"), false, `${adapter} must not select wallet snapshots`);
    assert.equal(source.includes("merchantReleaseWallet"), false, `${adapter} must not expose the Admin wallet field`);
  }
});
