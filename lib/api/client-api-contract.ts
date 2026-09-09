export type JsonRecord = Record<string, unknown>;

export type ApiResult<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export const clientDealRpcNames = {
  create: "deal_create_priced_idempotent_v1",
  reportUsdtSent: "deal_report_usdt_sent",
  confirmRubReceived: "deal_confirm_rub_received",
  openSupportCase: "deal_open_support_case",
} as const;

const paymentMethodTypes = ["bank", "sbp", "card"] as const;
const networks = ["TRC20", "ERC20", "BEP20"] as const;
const supportReasons = ["payment_delayed", "partial_payment", "payment_not_found", "wrong_amount", "other"] as const;

type PaymentMethodType = (typeof paymentMethodTypes)[number];
type Network = (typeof networks)[number];
type SupportReason = (typeof supportReasons)[number];

export type CreateDealInput = {
  requestId?: string;
  rubAmount: string;
  network: Network;
  paymentDetails: JsonRecord;
};

export type PricingPreviewInput = {
  rubAmount: string;
};

export type OpenSupportCaseInput = {
  reason: SupportReason;
  comment?: string;
  evidenceUrls: string[];
};

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function authorizeClientDealOwner(dealClientId: string, actorClientId: string): ApiResult<true> {
  if (dealClientId !== actorClientId) {
    return { ok: false, status: 403, error: "Client does not own this deal." };
  }
  return { ok: true, value: true };
}

function hasOnlyKeys(value: JsonRecord, allowedKeys: readonly string[], field: string): ApiResult<true> {
  const unexpectedKey = Object.keys(value).find((key) => !allowedKeys.includes(key));
  if (unexpectedKey) {
    return { ok: false, status: 400, error: `${field} contains unsupported field ${unexpectedKey}.` };
  }
  return { ok: true, value: true };
}

function optionalBoundedString(value: unknown, field: string, maxLength: number): ApiResult<string | undefined> {
  if (value === undefined || value === null) return { ok: true, value: undefined };
  if (typeof value !== "string") return { ok: false, status: 400, error: `${field} must be a string.` };

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return { ok: false, status: 400, error: `${field} must be at most ${maxLength} characters.` };
  }

  return { ok: true, value: trimmed || undefined };
}

export function parseRubAmount(value: unknown): ApiResult<string> {
  let amount: number;

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { ok: false, status: 400, error: "rubAmount must be a finite number." };
    const cents = Math.round(value * 100);
    if (Math.abs(value * 100 - cents) > 1e-6) {
      return { ok: false, status: 400, error: "rubAmount must have at most 2 decimal places." };
    }
    amount = cents / 100;
  } else if (typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.trim())) {
    amount = Number(value.trim());
  } else {
    return { ok: false, status: 400, error: "rubAmount must be a number with at most 2 decimal places." };
  }

  if (amount < 5000 || amount > 1_000_000_000_000) {
    return { ok: false, status: 400, error: "rubAmount must be between 5000 and 1000000000000." };
  }

  return { ok: true, value: amount.toFixed(2) };
}

export function parsePricingPreviewPayload(payload: unknown): ApiResult<PricingPreviewInput> {
  if (!isRecord(payload)) return { ok: false, status: 400, error: "Request body must be a JSON object." };
  const keys = hasOnlyKeys(payload, ["rubAmount"], "Request body");
  if (!keys.ok) return keys;
  const rubAmount = parseRubAmount(payload.rubAmount);
  if (!rubAmount.ok) return rubAmount;
  return { ok: true, value: { rubAmount: rubAmount.value } };
}

function maskRecipient(recipientAccount?: string, recipientPhone?: string) {
  const source = (recipientAccount ?? recipientPhone)?.replace(/\s/g, "") ?? "";
  const visible = source.slice(-4);
  return `**** ${visible}`;
}

export function parseCreateDealPayload(payload: unknown): ApiResult<CreateDealInput> {
  if (!isRecord(payload)) return { ok: false, status: 400, error: "Request body must be a JSON object." };

  // clientId is accepted only for backward-compatible UI transport and is
  // deliberately neither validated nor returned. The signed session owns it.
  const topLevelKeys = hasOnlyKeys(
    payload,
    ["requestId", "clientId", "rubAmount", "network", "paymentDetails"],
    "Request body",
  );
  if (!topLevelKeys.ok) return topLevelKeys;

  if (payload.requestId !== undefined && !isUuid(payload.requestId)) {
    return { ok: false, status: 400, error: "requestId must be a UUID." };
  }

  const rubAmount = parseRubAmount(payload.rubAmount);
  if (!rubAmount.ok) return rubAmount;

  if (typeof payload.network !== "string" || !networks.includes(payload.network as Network)) {
    return { ok: false, status: 400, error: "network must be TRC20, ERC20, or BEP20." };
  }

  if (!isRecord(payload.paymentDetails)) {
    return { ok: false, status: 400, error: "paymentDetails must be a JSON object." };
  }

  const paymentKeys = hasOnlyKeys(
    payload.paymentDetails,
    ["methodType", "bankName", "recipientName", "recipientAccount", "recipientPhone"],
    "paymentDetails",
  );
  if (!paymentKeys.ok) return paymentKeys;

  if (
    typeof payload.paymentDetails.methodType !== "string" ||
    !paymentMethodTypes.includes(payload.paymentDetails.methodType as PaymentMethodType)
  ) {
    return { ok: false, status: 400, error: "paymentDetails.methodType must be bank, sbp, or card." };
  }

  const bankName = optionalBoundedString(payload.paymentDetails.bankName, "paymentDetails.bankName", 200);
  if (!bankName.ok) return bankName;
  const recipientName = optionalBoundedString(
    payload.paymentDetails.recipientName,
    "paymentDetails.recipientName",
    200,
  );
  if (!recipientName.ok) return recipientName;
  const recipientAccount = optionalBoundedString(
    payload.paymentDetails.recipientAccount,
    "paymentDetails.recipientAccount",
    300,
  );
  if (!recipientAccount.ok) return recipientAccount;
  const recipientPhone = optionalBoundedString(
    payload.paymentDetails.recipientPhone,
    "paymentDetails.recipientPhone",
    100,
  );
  if (!recipientPhone.ok) return recipientPhone;

  if (!recipientAccount.value && !recipientPhone.value) {
    return {
      ok: false,
      status: 400,
      error: "paymentDetails must include recipientAccount or recipientPhone.",
    };
  }

  const paymentDetails: JsonRecord = {
    methodType: payload.paymentDetails.methodType,
    maskedRecipient: maskRecipient(recipientAccount.value, recipientPhone.value),
    metadata: {},
  };

  if (bankName.value) paymentDetails.bankName = bankName.value;
  if (recipientName.value) paymentDetails.recipientName = recipientName.value;
  if (recipientAccount.value) paymentDetails.recipientAccount = recipientAccount.value;
  if (recipientPhone.value) paymentDetails.recipientPhone = recipientPhone.value;

  return {
    ok: true,
    value: {
      ...(typeof payload.requestId === "string" ? { requestId: payload.requestId } : {}),
      rubAmount: rubAmount.value,
      network: payload.network as Network,
      paymentDetails,
    },
  };
}

export function parseSupportCasePayload(payload: unknown): ApiResult<OpenSupportCaseInput> {
  if (!isRecord(payload)) return { ok: false, status: 400, error: "Request body must be a JSON object." };

  const keys = hasOnlyKeys(payload, ["reason", "comment", "evidenceUrls"], "Request body");
  if (!keys.ok) return keys;

  if (typeof payload.reason !== "string" || !supportReasons.includes(payload.reason as SupportReason)) {
    return { ok: false, status: 400, error: "reason is not a supported support reason." };
  }

  const comment = optionalBoundedString(payload.comment, "comment", 2000);
  if (!comment.ok) return comment;

  const evidence = payload.evidenceUrls ?? [];
  if (!Array.isArray(evidence) || evidence.length > 5) {
    return { ok: false, status: 400, error: "evidenceUrls must be an array with at most 5 items." };
  }

  const evidenceUrls: string[] = [];
  for (const item of evidence) {
    if (typeof item !== "string" || item.length > 2048 || /\s/.test(item)) {
      return { ok: false, status: 400, error: "Every evidence URL must be a bounded HTTPS URL." };
    }

    try {
      const url = new URL(item);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid evidence URL.");
      evidenceUrls.push(url.toString());
    } catch {
      return { ok: false, status: 400, error: "Every evidence URL must be a bounded HTTPS URL." };
    }
  }

  return {
    ok: true,
    value: {
      reason: payload.reason as SupportReason,
      comment: comment.value,
      evidenceUrls,
    },
  };
}

export function resolveRequestId(value: string | null, createId: () => string): ApiResult<string> {
  if (value === null || value.trim() === "") return { ok: true, value: createId() };
  const requestId = value.trim();
  if (!isUuid(requestId)) return { ok: false, status: 400, error: "Idempotency-Key must be a UUID." };
  return { ok: true, value: requestId };
}

export function resolveCreateRequestId(headerValue: string | null, bodyValue: string | undefined): ApiResult<string> {
  const headerRequestId = headerValue?.trim().toLowerCase() || undefined;
  const bodyRequestId = bodyValue?.toLowerCase();

  if (!headerRequestId && !bodyRequestId) {
    return { ok: false, status: 400, error: "Idempotency-Key header or requestId body field is required." };
  }
  if (headerRequestId && !isUuid(headerRequestId)) {
    return { ok: false, status: 400, error: "Idempotency-Key must be a UUID." };
  }
  if (bodyRequestId && !isUuid(bodyRequestId)) {
    return { ok: false, status: 400, error: "requestId must be a UUID." };
  }
  if (headerRequestId && bodyRequestId && headerRequestId !== bodyRequestId) {
    return { ok: false, status: 400, error: "Idempotency-Key and requestId must match when both are provided." };
  }

  return { ok: true, value: headerRequestId ?? bodyRequestId! };
}

export function parseRapiraRatesPayload(payload: unknown): ApiResult<string> {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    return { ok: false, status: 502, error: "Rapira returned an invalid rates response." };
  }

  const market = payload.data.find((item) => isRecord(item) && item.symbol === "USDT/RUB");
  if (!isRecord(market)) return { ok: false, status: 502, error: "Rapira did not return the USDT/RUB market." };

  const rate = typeof market.close === "number" || typeof market.close === "string" ? Number(market.close) : Number.NaN;
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1_000_000) {
    return { ok: false, status: 502, error: "Rapira returned an invalid USDT/RUB rate." };
  }

  return { ok: true, value: (Math.round(rate * 100_000_000) / 100_000_000).toFixed(8) };
}

export function buildCreateDealRpcArgs(
  input: CreateDealInput,
  clientId: string,
  requestId: string,
  rapiraRate: string | null,
  fetchedAt: string | null,
  source: "client_api_v1" | "guest_api_v1" = "client_api_v1",
) {
  return {
    p_request_id: requestId,
    p_client_id: clientId,
    p_rub_amount: input.rubAmount,
    p_rapira_rate: rapiraRate,
    p_rapira_rate_fetched_at: fetchedAt,
    p_payment_details: input.paymentDetails,
    p_network: input.network,
    p_tx_hash: null,
    p_deal_metadata:
      source === "guest_api_v1" ? { source: "guest_api_v1", access_mode: "guest" } : { source: "client_api_v1" },
  };
}

export function buildClientTransitionRpcArgs(dealId: string, clientId: string, requestId: string) {
  return {
    p_deal_id: dealId,
    p_actor_id: clientId,
    p_request_id: requestId,
  };
}

export function buildOpenSupportCaseRpcArgs(
  dealId: string,
  clientId: string,
  requestId: string,
  input: OpenSupportCaseInput,
) {
  return {
    p_deal_id: dealId,
    p_actor_id: clientId,
    p_reason: input.reason,
    p_comment: input.comment ?? null,
    p_evidence_urls: input.evidenceUrls,
    p_request_id: requestId,
  };
}
