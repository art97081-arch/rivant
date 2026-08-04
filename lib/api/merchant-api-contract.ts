export type JsonRecord = Record<string, unknown>;

export type MerchantApiErrorCode =
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "invalid_transition"
  | "idempotency_conflict"
  | "business_rule_violation"
  | "internal_error";

export type MerchantApiError = {
  code: MerchantApiErrorCode;
  message: string;
};

export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; error: MerchantApiError };

export type PayoutPlanPartInput = {
  sequenceNo: number;
  amountRub: string;
  methodType: "bank" | "sbp" | "card";
  bankName?: string;
};

export type PayoutPlanInput = {
  parts: PayoutPlanPartInput[];
};

export type MarkPartSentInput = {
  proofReference?: string;
  proofUrl?: string;
};

export const merchantRpcNames = {
  accept: "deal_executor_accept",
  createPayoutPlan: "deal_create_payout_plan_merchant_api_v1",
  lockPayoutPlan: "deal_lock_payout_plan",
  startPayout: "deal_start_payout",
  markPartSent: "deal_mark_payout_part_sent_merchant_api_v1",
  markFiatSent: "deal_mark_fiat_sent",
  confirmUsdt: "deal_executor_confirm_usdt_received",
} as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUB_PATTERN = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/;
const paymentMethods = ["bank", "sbp", "card"] as const;

export function merchantApiError(status: number, code: MerchantApiErrorCode, message: string): ApiResult<never> {
  return { ok: false, status, error: { code, message } };
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function authorizeMerchantDealAssignment(
  dealMerchantId: string | null,
  actorMerchantId: string,
): ApiResult<true> {
  if (dealMerchantId !== actorMerchantId) {
    return merchantApiError(403, "forbidden", "Deal is assigned to another merchant.");
  }
  return { ok: true, value: true };
}

export function canRevealMerchantPaymentDetails(merchantAcceptedAt: string | null) {
  return merchantAcceptedAt !== null;
}

export function normalizeMerchantPayoutReadModel(input: {
  merchantUsdtPayoutAmount: number | string | null;
  releaseTxHash: string | null;
  releaseNetwork: string | null;
  releaseAmount: number | string | null;
  releasedAt: string | null;
}) {
  return {
    merchantUsdtPayoutAmount: input.merchantUsdtPayoutAmount === null ? null : String(input.merchantUsdtPayoutAmount),
    release: {
      txHash: input.releaseTxHash,
      network: input.releaseNetwork,
      amount: input.releaseAmount === null ? null : String(input.releaseAmount),
      releasedAt: input.releasedAt,
    },
  };
}

export function authorizeMerchantMutationOrigin(requestUrl: string, origin: string | null): ApiResult<true> {
  if (!origin || origin !== new URL(requestUrl).origin) {
    return merchantApiError(403, "forbidden", "Cross-origin request rejected.");
  }
  return { ok: true, value: true };
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: JsonRecord, allowed: readonly string[]) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function parseRub(value: unknown): string | null {
  if (typeof value !== "string" || !RUB_PATTERN.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const normalized = `${whole}.${fraction.padEnd(2, "0")}`;
  return BigInt(whole ?? "0") * BigInt(100) + BigInt(fraction.padEnd(2, "0") || "0") > BigInt(0) ? normalized : null;
}

export function parseRequiredIdempotencyKey(value: string | null): ApiResult<string> {
  const requestId = value?.trim().toLowerCase();
  if (!requestId) return merchantApiError(400, "invalid_request", "Idempotency-Key header is required.");
  if (!isUuid(requestId)) return merchantApiError(400, "invalid_request", "Idempotency-Key must be a UUID.");
  return { ok: true, value: requestId };
}

export function parsePayoutPlanPayload(payload: unknown): ApiResult<PayoutPlanInput> {
  if (!isRecord(payload) || !hasOnlyKeys(payload, ["parts"]) || !Array.isArray(payload.parts)) {
    return merchantApiError(400, "invalid_request", "Request body must contain only a parts array.");
  }
  if (payload.parts.length < 1 || payload.parts.length > 3) {
    return merchantApiError(422, "business_rule_violation", "Payout plan must contain one, two, or three parts.");
  }

  const parts: PayoutPlanPartInput[] = [];
  for (const rawPart of payload.parts) {
    if (!isRecord(rawPart) || !hasOnlyKeys(rawPart, ["sequenceNo", "amountRub", "methodType", "bankName"])) {
      return merchantApiError(400, "invalid_request", "Every payout part has unsupported fields.");
    }
    if (
      !Number.isInteger(rawPart.sequenceNo) ||
      (rawPart.sequenceNo as number) < 1 ||
      (rawPart.sequenceNo as number) > 3
    ) {
      return merchantApiError(400, "invalid_request", "sequenceNo must be an integer from one to three.");
    }

    const amountRub = parseRub(rawPart.amountRub);
    if (!amountRub) return merchantApiError(400, "invalid_request", "amountRub must be a positive decimal string.");

    if (
      typeof rawPart.methodType !== "string" ||
      !paymentMethods.includes(rawPart.methodType as PayoutPlanPartInput["methodType"])
    ) {
      return merchantApiError(400, "invalid_request", "methodType must be bank, sbp, or card.");
    }

    let bankName: string | undefined;
    if (rawPart.bankName !== undefined) {
      if (typeof rawPart.bankName !== "string" || rawPart.bankName.trim().length > 128) {
        return merchantApiError(400, "invalid_request", "bankName must be a bounded string.");
      }
      bankName = rawPart.bankName.trim() || undefined;
    }

    parts.push({
      sequenceNo: rawPart.sequenceNo as number,
      amountRub,
      methodType: rawPart.methodType as PayoutPlanPartInput["methodType"],
      ...(bankName ? { bankName } : {}),
    });
  }

  const sequences = parts.map((part) => part.sequenceNo).sort((left, right) => left - right);
  if (sequences.some((sequence, index) => sequence !== index + 1)) {
    return merchantApiError(422, "business_rule_violation", "Payout part sequence must be continuous.");
  }

  return { ok: true, value: { parts } };
}

export function sumPayoutPartsRub(parts: readonly PayoutPlanPartInput[]) {
  return parts.reduce((total, part) => {
    const [whole, fraction = ""] = part.amountRub.split(".");
    return total + BigInt(whole ?? "0") * BigInt(100) + BigInt(fraction.padEnd(2, "0") || "0");
  }, BigInt(0));
}

export function parseMarkPartSentPayload(payload: unknown): ApiResult<MarkPartSentInput> {
  if (!isRecord(payload) || !hasOnlyKeys(payload, ["proofReference", "proofUrl"])) {
    return merchantApiError(400, "invalid_request", "Request body contains unsupported fields.");
  }

  const proofReference = typeof payload.proofReference === "string" ? payload.proofReference.trim() : undefined;
  const proofUrl = typeof payload.proofUrl === "string" ? payload.proofUrl.trim() : undefined;
  if (!proofReference && !proofUrl) {
    return merchantApiError(422, "business_rule_violation", "proofReference or proofUrl is required.");
  }
  if (proofReference && proofReference.length > 500) {
    return merchantApiError(400, "invalid_request", "proofReference must be at most 500 characters.");
  }
  if (proofUrl) {
    if (proofUrl.length > 2048 || /\s/.test(proofUrl)) {
      return merchantApiError(400, "invalid_request", "proofUrl must be a bounded HTTPS URL.");
    }
    try {
      const url = new URL(proofUrl);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("invalid");
    } catch {
      return merchantApiError(400, "invalid_request", "proofUrl must be a bounded HTTPS URL.");
    }
  }

  return {
    ok: true,
    value: {
      ...(proofReference ? { proofReference } : {}),
      ...(proofUrl ? { proofUrl: new URL(proofUrl).toString() } : {}),
    },
  };
}

export function isAllowedProofUrl(proofUrl: string, allowedHosts: readonly string[]) {
  try {
    const hostname = new URL(proofUrl).hostname.toLowerCase();
    return allowedHosts.some((allowedHost) => hostname === allowedHost.trim().toLowerCase());
  } catch {
    return false;
  }
}

export function buildSimpleMerchantRpcArgs(dealId: string, merchantId: string, requestId: string) {
  return { p_deal_id: dealId, p_actor_id: merchantId, p_request_id: requestId };
}

export function buildPayoutPlanRpcArgs(dealId: string, merchantId: string, requestId: string, input: PayoutPlanInput) {
  return {
    p_deal_id: dealId,
    p_actor_id: merchantId,
    p_parts_count: input.parts.length,
    p_parts: input.parts.map((part) => ({
      sequence_no: part.sequenceNo,
      amount_rub: part.amountRub,
      method_type: part.methodType,
      bank_name: part.bankName ?? null,
    })),
    p_request_id: requestId,
  };
}

export function buildMarkPartSentRpcArgs(
  dealId: string,
  merchantId: string,
  partId: string,
  requestId: string,
  input: MarkPartSentInput,
) {
  return {
    p_deal_id: dealId,
    p_actor_id: merchantId,
    p_part_id: partId,
    p_proof_url: input.proofUrl ?? null,
    p_proof_reference: input.proofReference ?? null,
    p_request_id: requestId,
  };
}

const inactiveSlaStatuses = new Set(["rub_sent", "usdt_release_pending", "completed", "cancelled", "expired"]);

export function calculatePayoutSla(status: string, payoutDueAt: string | null, nowMs = Date.now()) {
  if (!payoutDueAt) return { payoutDueAt: null, isPayoutOverdue: false, remainingSeconds: null };
  const dueMs = Date.parse(payoutDueAt);
  if (!Number.isFinite(dueMs)) return { payoutDueAt: null, isPayoutOverdue: false, remainingSeconds: null };

  return {
    payoutDueAt,
    isPayoutOverdue: dueMs < nowMs && !inactiveSlaStatuses.has(status),
    remainingSeconds: Math.max(0, Math.ceil((dueMs - nowMs) / 1000)),
  };
}
