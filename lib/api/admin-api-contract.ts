export type JsonRecord = Record<string, unknown>;

export type AdminApiErrorCode =
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "invalid_transition"
  | "idempotency_conflict"
  | "release_blocked"
  | "business_rule_violation"
  | "internal_error";

export type AdminApiError = { code: AdminApiErrorCode; message: string };
export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; error: AdminApiError };

export type AdminDealFilters = {
  status?: string;
  merchantAssigned?: boolean;
  supportOpen?: boolean;
  overdue?: boolean;
  createdFrom?: string;
  createdTo?: string;
  limit: number;
  cursor?: { createdAt: string; id: string };
};

export type ConfirmUsdtInput = { source: "manual_admin"; reason: string };
export type AssignMerchantInput = { merchantId: string; paymentMethodId: string | null };
export type ResolveSupportInput = {
  supportCaseId: string;
  resolution: string;
  reason: string;
  targetStatus: "rub_payout_in_progress" | "rub_sent" | "usdt_release_pending" | "cancelled";
  adminOverride: boolean;
};
export type ReleaseUsdtInput = { txHash: string; network: "TRC20" | "ERC20" | "BEP20"; note?: string };

export type MerchantReleaseWalletCandidate = {
  merchantId: string;
  network: ReleaseUsdtInput["network"];
  address: string;
  isActive: boolean;
  verificationStatus: "pending" | "verified" | "rejected";
  verifiedAt: string | null;
  source: "merchant_profile";
};

export type MerchantReleaseWallet = {
  network: ReleaseUsdtInput["network"];
  address: string;
  status: "verified";
  source: "merchant_profile";
  verifiedAt: string;
};

export type MerchantReleaseWalletState = "ready" | "missing" | "network_mismatch" | "not_verified";

export const adminRpcNames = {
  confirmUsdt: "deal_confirm_usdt_received_admin_api_v1",
  assignMerchant: "deal_assign_executor_admin_api_v1",
  resolveSupport: "deal_resolve_support_case_admin_api_v1",
  releaseUsdt: "deal_release_usdt_admin_api_v1",
  reviewSupport: "deal_review_support_case_admin_api_v1",
} as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dealStatuses = new Set([
  "rate_locked",
  "waiting_for_usdt",
  "client_reported_usdt_sent",
  "usdt_received",
  "dispatching_executor",
  "executor_assigned",
  "executor_accepted",
  "rub_payout_in_progress",
  "rub_sent",
  "waiting_client_confirmation",
  "usdt_release_pending",
  "support_review",
  "completed",
  "dispute_opened",
  "cancelled",
  "expired",
]);
const targetStatuses = new Set(["rub_payout_in_progress", "rub_sent", "usdt_release_pending", "cancelled"]);
const networks = new Set(["TRC20", "ERC20", "BEP20"]);

export function adminApiError(status: number, code: AdminApiErrorCode, message: string): ApiResult<never> {
  return { ok: false, status, error: { code, message } };
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: JsonRecord, keys: readonly string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function boundedText(value: unknown, name: string, max: number, required = true): ApiResult<string | undefined> {
  if (value === undefined && !required) return { ok: true, value: undefined };
  if (typeof value !== "string") return adminApiError(400, "invalid_request", `${name} must be a string.`);
  const text = value.trim();
  if ((required && !text) || text.length > max) {
    return adminApiError(400, "invalid_request", `${name} must be a bounded non-empty string.`);
  }
  return { ok: true, value: text || undefined };
}

function parseBoolean(value: string | null, name: string): ApiResult<boolean | undefined> {
  if (value === null) return { ok: true, value: undefined };
  if (value === "true") return { ok: true, value: true };
  if (value === "false") return { ok: true, value: false };
  return adminApiError(400, "invalid_request", `${name} must be true or false.`);
}

function parseDate(value: string | null, name: string): ApiResult<string | undefined> {
  if (value === null) return { ok: true, value: undefined };
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return adminApiError(400, "invalid_request", `${name} must be an ISO date.`);
  return { ok: true, value: new Date(timestamp).toISOString() };
}

export function parseRequiredIdempotencyKey(value: string | null): ApiResult<string> {
  const requestId = value?.trim().toLowerCase();
  if (!requestId) return adminApiError(400, "invalid_request", "Idempotency-Key header is required.");
  if (!isUuid(requestId)) return adminApiError(400, "invalid_request", "Idempotency-Key must be a UUID.");
  return { ok: true, value: requestId };
}

export function authorizeMutationOrigin(requestUrl: string, origin: string | null): ApiResult<true> {
  if (!origin || origin !== new URL(requestUrl).origin) {
    return adminApiError(403, "forbidden", "Cross-origin request rejected.");
  }
  return { ok: true, value: true };
}

export function encodeAdminCursor(cursor: { createdAt: string; id: string }) {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function parseCursor(value: string | null): ApiResult<AdminDealFilters["cursor"]> {
  if (!value) return { ok: true, value: undefined };
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!isRecord(parsed) || !hasOnlyKeys(parsed, ["createdAt", "id"]) || !isUuid(parsed.id)) throw new Error();
    const createdAt = parseDate(typeof parsed.createdAt === "string" ? parsed.createdAt : null, "cursor.createdAt");
    if (!createdAt.ok || !createdAt.value) throw new Error();
    return { ok: true, value: { createdAt: createdAt.value, id: parsed.id } };
  } catch {
    return adminApiError(400, "invalid_request", "cursor is invalid.");
  }
}

export function parseAdminDealFilters(url: string): ApiResult<AdminDealFilters> {
  const params = new URL(url).searchParams;
  const allowed = new Set([
    "status",
    "merchantAssigned",
    "supportOpen",
    "overdue",
    "createdFrom",
    "createdTo",
    "limit",
    "cursor",
  ]);
  if ([...params.keys()].some((key) => !allowed.has(key))) {
    return adminApiError(400, "invalid_request", "Unsupported deal filter.");
  }

  const status = params.get("status") ?? undefined;
  if (status && !dealStatuses.has(status)) return adminApiError(400, "invalid_request", "status is invalid.");
  const merchantAssigned = parseBoolean(params.get("merchantAssigned"), "merchantAssigned");
  const supportOpen = parseBoolean(params.get("supportOpen"), "supportOpen");
  const overdue = parseBoolean(params.get("overdue"), "overdue");
  const createdFrom = parseDate(params.get("createdFrom"), "createdFrom");
  const createdTo = parseDate(params.get("createdTo"), "createdTo");
  const cursor = parseCursor(params.get("cursor"));
  for (const parsed of [merchantAssigned, supportOpen, overdue, createdFrom, createdTo, cursor]) {
    if (!parsed.ok) return parsed;
  }

  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return adminApiError(400, "invalid_request", "limit must be an integer from 1 to 100.");
  }
  if (createdFrom.ok && createdTo.ok && createdFrom.value && createdTo.value && createdFrom.value > createdTo.value) {
    return adminApiError(400, "invalid_request", "createdFrom must not be after createdTo.");
  }

  return {
    ok: true,
    value: {
      ...(status ? { status } : {}),
      ...(merchantAssigned.ok && merchantAssigned.value !== undefined
        ? { merchantAssigned: merchantAssigned.value }
        : {}),
      ...(supportOpen.ok && supportOpen.value !== undefined ? { supportOpen: supportOpen.value } : {}),
      ...(overdue.ok && overdue.value !== undefined ? { overdue: overdue.value } : {}),
      ...(createdFrom.ok && createdFrom.value ? { createdFrom: createdFrom.value } : {}),
      ...(createdTo.ok && createdTo.value ? { createdTo: createdTo.value } : {}),
      ...(cursor.ok && cursor.value ? { cursor: cursor.value } : {}),
      limit,
    },
  };
}

export function parseConfirmUsdtPayload(payload: unknown): ApiResult<ConfirmUsdtInput> {
  if (!isRecord(payload) || !hasOnlyKeys(payload, ["source", "reason"])) {
    return adminApiError(400, "invalid_request", "Request body contains unsupported fields.");
  }
  if (payload.source !== "manual_admin") {
    return adminApiError(400, "invalid_request", "source must be manual_admin.");
  }
  const reason = boundedText(payload.reason, "reason", 500);
  if (!reason.ok || !reason.value) return reason as ApiResult<never>;
  return { ok: true, value: { source: "manual_admin", reason: reason.value } };
}

export function parseAssignPayload(payload: unknown): ApiResult<AssignMerchantInput> {
  if (!isRecord(payload) || !hasOnlyKeys(payload, ["merchantId", "paymentMethodId"])) {
    return adminApiError(400, "invalid_request", "Request body contains unsupported fields.");
  }
  if (!isUuid(payload.merchantId)) return adminApiError(400, "invalid_request", "merchantId must be a UUID.");
  if (payload.paymentMethodId !== null && !isUuid(payload.paymentMethodId)) {
    return adminApiError(400, "invalid_request", "paymentMethodId must be a UUID or null.");
  }
  return { ok: true, value: { merchantId: payload.merchantId, paymentMethodId: payload.paymentMethodId } };
}

export function parseResolveSupportPayload(payload: unknown): ApiResult<ResolveSupportInput> {
  if (
    !isRecord(payload) ||
    !hasOnlyKeys(payload, ["supportCaseId", "resolution", "reason", "targetStatus", "adminOverride"])
  ) {
    return adminApiError(400, "invalid_request", "Request body contains unsupported fields.");
  }
  if (!isUuid(payload.supportCaseId)) return adminApiError(400, "invalid_request", "supportCaseId must be a UUID.");
  const resolution = boundedText(payload.resolution, "resolution", 2000);
  const reason = boundedText(payload.reason, "reason", 500);
  if (!resolution.ok || !resolution.value) return resolution as ApiResult<never>;
  if (!reason.ok || !reason.value) return reason as ApiResult<never>;
  if (typeof payload.targetStatus !== "string" || !targetStatuses.has(payload.targetStatus)) {
    return adminApiError(400, "invalid_request", "targetStatus is invalid.");
  }
  if (typeof payload.adminOverride !== "boolean") {
    return adminApiError(400, "invalid_request", "adminOverride must be boolean.");
  }
  return {
    ok: true,
    value: {
      supportCaseId: payload.supportCaseId,
      resolution: resolution.value,
      reason: reason.value,
      targetStatus: payload.targetStatus as ResolveSupportInput["targetStatus"],
      adminOverride: payload.adminOverride,
    },
  };
}

export function parseReleaseUsdtPayload(payload: unknown): ApiResult<ReleaseUsdtInput> {
  if (!isRecord(payload) || !hasOnlyKeys(payload, ["txHash", "network", "note"])) {
    return adminApiError(400, "invalid_request", "Request body contains unsupported fields.");
  }
  const txHash = boundedText(payload.txHash, "txHash", 200);
  const note = boundedText(payload.note, "note", 1000, false);
  if (!txHash.ok || !txHash.value) return txHash as ApiResult<never>;
  if (!note.ok) return note as ApiResult<never>;
  if (typeof payload.network !== "string" || !networks.has(payload.network)) {
    return adminApiError(400, "invalid_request", "network is invalid.");
  }
  return {
    ok: true,
    value: {
      txHash: txHash.value,
      network: payload.network as ReleaseUsdtInput["network"],
      ...(note.value ? { note: note.value } : {}),
    },
  };
}

export function calculateAdminSla(status: string, payoutDueAt: string | null, nowMs = Date.now()) {
  if (!payoutDueAt || !Number.isFinite(Date.parse(payoutDueAt))) {
    return { payoutDueAt: null, isPayoutOverdue: false, remainingSeconds: null, overdueBySeconds: null };
  }
  const dueMs = Date.parse(payoutDueAt);
  const inactive = new Set(["rub_sent", "usdt_release_pending", "completed", "cancelled", "expired"]);
  const overdue = dueMs < nowMs && !inactive.has(status);
  return {
    payoutDueAt,
    isPayoutOverdue: overdue,
    remainingSeconds: overdue ? 0 : Math.max(0, Math.ceil((dueMs - nowMs) / 1000)),
    overdueBySeconds: overdue ? Math.floor((nowMs - dueMs) / 1000) : 0,
  };
}

export type ReleaseReadinessInput = {
  status: string;
  clientConfirmedRubAt: string | null;
  hasAdminOverride: boolean;
  merchantId: string | null;
  merchantAcceptedAt: string | null;
  payoutPlanStatus: string | null;
  payoutPlanValid: boolean;
  hasBlockingSupport: boolean;
  canonicalPayoutAmount: string | null;
  clientUsdtAmount: string;
  releasedAt: string | null;
  releaseTxHash: string | null;
  merchantWalletState: MerchantReleaseWalletState;
};

export function selectCanonicalMerchantReleaseWallet(
  wallets: MerchantReleaseWalletCandidate[],
  merchantId: string,
  network: ReleaseUsdtInput["network"],
): { wallet: MerchantReleaseWallet | null; state: MerchantReleaseWalletState } {
  const merchantWallets = wallets.filter((wallet) => wallet.merchantId === merchantId);
  const networkWallets = merchantWallets.filter((wallet) => wallet.network === network);
  const canonical = networkWallets.filter(
    (wallet) => wallet.isActive && wallet.verificationStatus === "verified" && Boolean(wallet.verifiedAt),
  );
  if (canonical.length === 1) {
    const wallet = canonical[0]!;
    return {
      state: "ready",
      wallet: {
        network: wallet.network,
        address: wallet.address,
        status: "verified",
        source: wallet.source,
        verifiedAt: wallet.verifiedAt!,
      },
    };
  }
  if (networkWallets.length > 0) return { wallet: null, state: "not_verified" };
  if (merchantWallets.length > 0) return { wallet: null, state: "network_mismatch" };
  return { wallet: null, state: "missing" };
}

function decimalAmountUnits(value: string, scale = 8) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > scale) return null;
  return BigInt(whole ?? "0") * BigInt(10 ** scale) + BigInt(fraction.padEnd(scale, "0") || "0");
}

export function calculateReleaseReadiness(input: ReleaseReadinessInput) {
  const reasons: string[] = [];
  if (input.status !== "usdt_release_pending") reasons.push("wrong_status");
  if (!input.clientConfirmedRubAt && !input.hasAdminOverride) reasons.push("client_not_confirmed");
  if (!input.merchantId) reasons.push("merchant_not_assigned");
  if (!input.merchantAcceptedAt) reasons.push("merchant_not_accepted");
  if (input.merchantId) {
    if (input.merchantWalletState === "missing") reasons.push("merchant_wallet_missing");
    else if (input.merchantWalletState === "network_mismatch") reasons.push("merchant_wallet_network_mismatch");
    else if (input.merchantWalletState === "not_verified") reasons.push("merchant_wallet_not_verified");
  }
  if (!input.payoutPlanStatus) reasons.push("payout_plan_missing");
  else if (input.payoutPlanStatus !== "fully_sent" || !input.payoutPlanValid)
    reasons.push("payout_plan_not_fully_sent");
  if (input.hasBlockingSupport) reasons.push("support_case_open");
  if (input.canonicalPayoutAmount === null) reasons.push("canonical_payout_missing");
  else {
    const payout = decimalAmountUnits(input.canonicalPayoutAmount);
    const total = decimalAmountUnits(input.clientUsdtAmount);
    if (payout === null || total === null || payout <= BigInt(0) || payout > total) {
      reasons.push("invalid_release_amount");
    }
  }
  if (input.releasedAt || input.releaseTxHash) reasons.push("already_released");
  return { canReleaseUsdt: reasons.length === 0, releaseBlockingReasons: reasons };
}

export function buildConfirmUsdtRpcArgs(dealId: string, actorId: string, requestId: string, input: ConfirmUsdtInput) {
  return {
    p_deal_id: dealId,
    p_actor_id: actorId,
    p_source: input.source,
    p_reason: input.reason,
    p_request_id: requestId,
  };
}

export function buildAssignRpcArgs(dealId: string, actorId: string, requestId: string, input: AssignMerchantInput) {
  return {
    p_deal_id: dealId,
    p_actor_id: actorId,
    p_merchant_id: input.merchantId,
    p_payment_method_id: input.paymentMethodId,
    p_request_id: requestId,
  };
}

export function buildResolveSupportRpcArgs(
  dealId: string,
  actorId: string,
  requestId: string,
  input: ResolveSupportInput,
) {
  return {
    p_deal_id: dealId,
    p_case_id: input.supportCaseId,
    p_actor_id: actorId,
    p_resolution: input.resolution,
    p_target_status: input.targetStatus,
    p_reason: input.reason,
    p_admin_override: input.adminOverride,
    p_request_id: requestId,
  };
}

export function buildReleaseUsdtRpcArgs(dealId: string, actorId: string, requestId: string, input: ReleaseUsdtInput) {
  return {
    p_deal_id: dealId,
    p_actor_id: actorId,
    p_tx_hash: input.txHash,
    p_network: input.network,
    p_note: input.note ?? null,
    p_request_id: requestId,
  };
}
