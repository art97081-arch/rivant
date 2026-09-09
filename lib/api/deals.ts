import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  authorizeClientDealOwner,
  buildClientTransitionRpcArgs,
  buildCreateDealRpcArgs,
  buildOpenSupportCaseRpcArgs,
  clientDealRpcNames,
  isRecord,
  isUuid,
  parseRapiraRatesPayload,
  resolveRequestId,
  type ApiResult,
  type CreateDealInput,
  type JsonRecord,
  type OpenSupportCaseInput,
} from "@/lib/api/client-api-contract";
import { calculatePricingPreview } from "@/lib/api/pricing-preview-core";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import type { DealLifecycleStatus } from "@/lib/types";

export { parseCreateDealPayload, parseSupportCasePayload } from "@/lib/api/client-api-contract";
export type { ApiResult, CreateDealInput, OpenSupportCaseInput } from "@/lib/api/client-api-contract";

const RAPIRA_RATES_URL = "https://api.rapira.net/open/market/rates";
const RAPIRA_TIMEOUT_MS = 5_000;

const dealSelect =
  "id, client_id, status, usdt_amount, rub_amount, rate, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, client_reported_usdt_at, payout_started_at, payout_due_at, fiat_marked_sent_at, client_confirmed_rub_at, usdt_release_ready_at, usdt_released_at, support_opened_at";

type DealRow = {
  id: string;
  client_id: string;
  status: DealLifecycleStatus;
  usdt_amount: number | string;
  rub_amount: number | string;
  rate: number | string;
  payment_method_id: string | null;
  network: string;
  tx_hash: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
  completed_at: string | null;
  usdt_received_at: string | null;
  merchant_assigned_at: string | null;
  merchant_accepted_at: string | null;
  rub_sent_at: string | null;
  client_confirmed_at: string | null;
  cancelled_at: string | null;
  dispute_opened_at: string | null;
  client_reported_usdt_at: string | null;
  payout_started_at: string | null;
  payout_due_at: string | null;
  fiat_marked_sent_at: string | null;
  client_confirmed_rub_at: string | null;
  usdt_release_ready_at: string | null;
  usdt_released_at: string | null;
  support_opened_at: string | null;
};

type PaymentDetailsRow = {
  id: string;
  deal_id: string;
  client_id: string;
  method_type: string;
  bank_name: string | null;
  masked_recipient: string;
  created_at: string;
  revealed_to_merchant_at: string | null;
};

type DealEventRow = {
  id: string;
  deal_id: string;
  actor: string;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  payload: JsonRecord | null;
  created_at: string;
};

type SupportCaseRow = {
  id: string;
  deal_id: string;
  reason: string;
  comment: string | null;
  evidence_urls: unknown;
  status: string;
  resolution: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

type PayoutPartRow = {
  id: string;
  sequence_no: number;
  amount_rub: number | string;
  method_type: string;
  bank_name: string | null;
  sent_at: string | null;
};

type DatabaseError = {
  code?: string | null;
  message: string;
};

type RapiraQuote = {
  rate: string;
  fetchedAt: string;
};

type PricingConfigRow = {
  pricing_version: string;
  rivant_percent: number | string;
  merchant_min_percent: number | string;
  quote_ttl_seconds: number;
};

type PricingTierRow = {
  min_rub_amount: number | string;
  max_rub_amount: number | string | null;
  economy_percent: number | string;
  merchant_percent: number | string;
};

type NormalizedDeal = ReturnType<typeof normalizeDealRow>;
type DealWithClientState = NormalizedDeal & {
  paymentDetails: ReturnType<typeof normalizePaymentDetails>;
  events: ReturnType<typeof normalizeDealEvent>[];
  supportCases: ReturnType<typeof normalizeSupportCase>[];
  payoutParts: ReturnType<typeof normalizePayoutPart>[];
};

type OpenSupportCaseResult = {
  deal: DealWithClientState;
  supportCaseId?: string;
};

type GuestAtomicCreateRow = {
  deal_id: string;
  profile_id: string;
  created: boolean;
};

function databaseError(error: DatabaseError): ApiResult<never> {
  if (error.code === "42501") return { ok: false, status: 403, error: "Deal access was rejected." };
  if (error.code === "P0002" || error.code === "PGRST116") return { ok: false, status: 404, error: "Deal not found." };
  if (["23505", "23514", "40001"].includes(error.code ?? "")) {
    return { ok: false, status: 409, error: "Deal request conflicts with existing state." };
  }
  if (["22023", "22P02", "23503"].includes(error.code ?? "")) {
    return { ok: false, status: 400, error: "Deal request is invalid." };
  }
  if (error.code === "PGRST202") {
    return { ok: false, status: 503, error: "Required deal RPC is not available." };
  }

  return { ok: false, status: 500, error: "Deal backend request failed." };
}

function guestCreateDatabaseError(error: DatabaseError): ApiResult<never> {
  if (error.code === "42501") return { ok: false, status: 403, error: "Guest deal access was rejected." };
  if (error.code === "P0002" || error.code === "PGRST116") {
    return { ok: false, status: 404, error: "Guest session was not found." };
  }
  if (["23505", "23514", "40001"].includes(error.code ?? "")) {
    return { ok: false, status: 409, error: "Guest deal request conflicts with an existing create attempt." };
  }
  if (["22023", "22P02", "23503"].includes(error.code ?? "")) {
    return { ok: false, status: 400, error: "Guest deal request is invalid." };
  }
  if (error.code === "PGRST202") {
    return { ok: false, status: 503, error: "Atomic guest deal creation is unavailable." };
  }
  return { ok: false, status: 500, error: "Guest deal backend request failed." };
}

function parseGuestAtomicCreate(value: unknown): GuestAtomicCreateRow | null {
  if (!isRecord(value)) return null;
  if (!isUuid(value.deal_id) || !isUuid(value.profile_id) || typeof value.created !== "boolean") return null;
  return { deal_id: value.deal_id, profile_id: value.profile_id, created: value.created };
}

function normalizeDealRow(row: DealRow) {
  return {
    id: row.id,
    clientId: row.client_id,
    status: row.status,
    usdtAmount: Number(row.usdt_amount),
    rubAmount: Number(row.rub_amount),
    rate: Number(row.rate),
    paymentMethodId: row.payment_method_id,
    network: row.network,
    txHash: row.tx_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
    completedAt: row.completed_at,
    usdtReceivedAt: row.usdt_received_at,
    merchantAssignedAt: row.merchant_assigned_at,
    merchantAcceptedAt: row.merchant_accepted_at,
    rubSentAt: row.rub_sent_at,
    clientConfirmedAt: row.client_confirmed_at,
    cancelledAt: row.cancelled_at,
    disputeOpenedAt: row.dispute_opened_at,
    clientReportedUsdtAt: row.client_reported_usdt_at,
    payoutStartedAt: row.payout_started_at,
    payoutDueAt: row.payout_due_at,
    fiatMarkedSentAt: row.fiat_marked_sent_at,
    clientConfirmedRubAt: row.client_confirmed_rub_at,
    usdtReleaseReadyAt: row.usdt_release_ready_at,
    usdtReleasedAt: row.usdt_released_at,
    supportOpenedAt: row.support_opened_at,
  };
}

function normalizePaymentDetails(row: PaymentDetailsRow | null) {
  if (!row) return null;
  return {
    id: row.id,
    dealId: row.deal_id,
    clientId: row.client_id,
    methodType: row.method_type,
    bankName: row.bank_name,
    maskedRecipient: row.masked_recipient,
    createdAt: row.created_at,
    revealedToMerchantAt: row.revealed_to_merchant_at,
  };
}

function normalizeDealEvent(row: DealEventRow) {
  const payload: JsonRecord = {};
  if (typeof row.payload?.title === "string") payload.title = row.payload.title;
  if (typeof row.payload?.description === "string") payload.description = row.payload.description;

  return {
    id: row.id,
    dealId: row.deal_id,
    actor: row.actor,
    eventType: row.event_type,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    payload,
    createdAt: row.created_at,
  };
}

function normalizeSupportCase(row: SupportCaseRow) {
  return {
    id: row.id,
    dealId: row.deal_id,
    reason: row.reason,
    comment: row.comment,
    evidenceUrls: Array.isArray(row.evidence_urls)
      ? row.evidence_urls.filter((value): value is string => typeof value === "string")
      : [],
    status: row.status,
    resolution: row.resolution,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
  };
}

function normalizePayoutPart(row: PayoutPartRow) {
  return {
    id: row.id,
    sequenceNo: row.sequence_no,
    amountRub: Number(row.amount_rub),
    methodType: row.method_type,
    bankName: row.bank_name,
    sentAt: row.sent_at,
  };
}

async function fetchRapiraRate(): Promise<ApiResult<RapiraQuote>> {
  try {
    const response = await fetch(RAPIRA_RATES_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(RAPIRA_TIMEOUT_MS),
    });

    if (!response.ok) {
      return { ok: false, status: 502, error: "Rapira rate service is unavailable." };
    }

    const fetchedAt = new Date().toISOString();
    const parsed = parseRapiraRatesPayload(await response.json());
    if (!parsed.ok) return parsed;

    return { ok: true, value: { rate: parsed.value, fetchedAt } };
  } catch {
    return { ok: false, status: 502, error: "Rapira rate service is unavailable." };
  }
}

function getAllowedEvidenceHosts() {
  const configured = (process.env.SUPPORT_EVIDENCE_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  try {
    const supabaseHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname.toLowerCase();
    if (supabaseHost) configured.push(supabaseHost);
  } catch {
    // The service-role client reports the missing/invalid Supabase URL separately.
  }

  return new Set(configured);
}

function validateEvidenceHosts(evidenceUrls: string[]): ApiResult<true> {
  if (evidenceUrls.length === 0) return { ok: true, value: true };
  const allowedHosts = getAllowedEvidenceHosts();
  if (allowedHosts.size === 0) {
    return { ok: false, status: 503, error: "Support evidence storage hosts are not configured." };
  }

  for (const evidenceUrl of evidenceUrls) {
    if (!allowedHosts.has(new URL(evidenceUrl).hostname.toLowerCase())) {
      return { ok: false, status: 400, error: "Evidence URL host is not allowed." };
    }
  }

  return { ok: true, value: true };
}

export function createDealsSupabaseClient() {
  return createSupabaseServiceRoleClient();
}

export function getRequestIdFromRequest(request: Request): ApiResult<string> {
  return resolveRequestId(request.headers.get("idempotency-key"), () => crypto.randomUUID());
}

export async function createDealInDatabase(
  supabase: SupabaseClient,
  input: CreateDealInput,
  clientId: string,
  requestId: string,
  source: "client_api_v1" | "guest_api_v1" = "client_api_v1",
): Promise<ApiResult<DealWithClientState>> {
  const retryLookup = await supabase.rpc(
    clientDealRpcNames.create,
    buildCreateDealRpcArgs(input, clientId, requestId, null, null, source),
  );
  if (!retryLookup.error) {
    if (!isUuid(retryLookup.data)) {
      return { ok: false, status: 500, error: "Pricing RPC returned an invalid deal id." };
    }
    return readDealFromDatabase(supabase, retryLookup.data, clientId);
  }
  if (retryLookup.error.code !== "P0002") return databaseError(retryLookup.error);

  const quote = await fetchRapiraRate();
  if (!quote.ok) return quote;

  const { data, error } = await supabase.rpc(
    clientDealRpcNames.create,
    buildCreateDealRpcArgs(input, clientId, requestId, quote.value.rate, quote.value.fetchedAt, source),
  );
  if (error) return databaseError(error);
  if (!isUuid(data)) return { ok: false, status: 500, error: "Pricing RPC returned an invalid deal id." };

  return readDealFromDatabase(supabase, data, clientId);
}

export async function createGuestDealInDatabase(
  supabase: SupabaseClient,
  input: CreateDealInput,
  tokenHash: string,
  requestId: string,
  contact: { ciphertext: string; masked: string },
): Promise<ApiResult<{ deal: DealWithClientState; created: boolean }>> {
  const rpcArgs = (rate: string | null, fetchedAt: string | null) => ({
    p_token_hash: tokenHash,
    p_request_id: requestId,
    p_rub_amount: input.rubAmount,
    p_rapira_rate: rate,
    p_rapira_rate_fetched_at: fetchedAt,
    p_payment_details: input.paymentDetails,
    p_network: input.network,
    p_contact_ciphertext: contact.ciphertext,
    p_contact_masked: contact.masked,
  });

  let result = await supabase.rpc("guest_deal_create_atomic_v1", rpcArgs(null, null));
  if (result.error?.code === "P0002" && result.error.message === "guest deal creation requires a pricing quote") {
    const quote = await fetchRapiraRate();
    if (!quote.ok) return quote;
    result = await supabase.rpc("guest_deal_create_atomic_v1", rpcArgs(quote.value.rate, quote.value.fetchedAt));
  }
  if (result.error) return guestCreateDatabaseError(result.error);

  const created = parseGuestAtomicCreate(result.data);
  if (!created) return { ok: false, status: 500, error: "Atomic guest deal RPC returned an invalid result." };
  const deal = await readDealFromDatabase(supabase, created.deal_id, created.profile_id);
  if (!deal.ok) return deal;
  return { ok: true, value: { deal: deal.value, created: created.created } };
}

export async function readPricingPreview(
  supabase: SupabaseClient,
  rubAmount: string,
): Promise<ApiResult<{ rate: string; usdtAmount: string; quoteCreatedAt: string; quoteExpiresAt: string }>> {
  const quote = await fetchRapiraRate();
  if (!quote.ok) return quote;

  const configResult = await supabase
    .from("pricing_platform_configs")
    .select("pricing_version, rivant_percent, merchant_min_percent, quote_ttl_seconds")
    .eq("is_active", true)
    .single<PricingConfigRow>();
  if (configResult.error) return databaseError(configResult.error);

  const tiersResult = await supabase
    .from("pricing_tiers")
    .select("min_rub_amount, max_rub_amount, economy_percent, merchant_percent")
    .eq("pricing_version", configResult.data.pricing_version)
    .eq("is_active", true)
    .returns<PricingTierRow[]>();
  if (tiersResult.error) return databaseError(tiersResult.error);

  const amount = Number(rubAmount);
  const matchingTiers = (tiersResult.data ?? []).filter(
    (tier) =>
      amount >= Number(tier.min_rub_amount) && (tier.max_rub_amount === null || amount < Number(tier.max_rub_amount)),
  );
  if (matchingTiers.length !== 1) {
    return { ok: false, status: 503, error: "Pricing configuration is unavailable for this amount." };
  }

  try {
    const tier = matchingTiers[0]!;
    const preview = calculatePricingPreview({
      rubAmount,
      rapiraRate: quote.value.rate,
      economyPercent: String(tier.economy_percent),
      rivantPercent: String(configResult.data.rivant_percent),
      merchantPercent: String(tier.merchant_percent),
      merchantMinPercent: String(configResult.data.merchant_min_percent),
    });
    const createdAtMs = Date.parse(quote.value.fetchedAt);
    return {
      ok: true,
      value: {
        ...preview,
        quoteCreatedAt: quote.value.fetchedAt,
        quoteExpiresAt: new Date(createdAtMs + configResult.data.quote_ttl_seconds * 1000).toISOString(),
      },
    };
  } catch {
    return { ok: false, status: 503, error: "Pricing configuration is unavailable for this amount." };
  }
}

export async function readDealFromDatabase(
  supabase: SupabaseClient,
  dealId: string,
  clientId: string,
): Promise<ApiResult<DealWithClientState>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." };
  if (!isUuid(clientId)) return { ok: false, status: 400, error: "clientId must be a UUID." };

  const { data: deal, error: dealError } = await supabase
    .from("deals")
    .select(dealSelect)
    .eq("id", dealId)
    .single<DealRow>();
  if (dealError) return databaseError(dealError);
  const ownership = authorizeClientDealOwner(deal.client_id, clientId);
  if (!ownership.ok) return ownership;

  const [paymentResult, eventsResult, supportResult, payoutPartsResult] = await Promise.all([
    supabase
      .from("payment_details")
      .select("id, deal_id, client_id, method_type, bank_name, masked_recipient, created_at, revealed_to_merchant_at")
      .eq("deal_id", deal.id)
      .eq("client_id", clientId)
      .maybeSingle<PaymentDetailsRow>(),
    supabase
      .from("deal_events")
      .select("id, deal_id, actor, event_type, previous_status, new_status, payload, created_at")
      .eq("deal_id", deal.id)
      .order("created_at", { ascending: true })
      .returns<DealEventRow[]>(),
    supabase
      .from("deal_support_cases")
      .select("id, deal_id, reason, comment, evidence_urls, status, resolution, created_at, updated_at, resolved_at")
      .eq("deal_id", deal.id)
      .order("created_at", { ascending: true })
      .returns<SupportCaseRow[]>(),
    supabase
      .from("deal_payout_parts")
      .select("id, sequence_no, amount_rub, method_type, bank_name, sent_at")
      .eq("deal_id", deal.id)
      .order("sequence_no", { ascending: true })
      .returns<PayoutPartRow[]>(),
  ]);

  if (paymentResult.error) return databaseError(paymentResult.error);
  if (eventsResult.error) return databaseError(eventsResult.error);
  if (supportResult.error) return databaseError(supportResult.error);
  if (payoutPartsResult.error) return databaseError(payoutPartsResult.error);

  return {
    ok: true,
    value: {
      ...normalizeDealRow(deal),
      paymentDetails: normalizePaymentDetails(paymentResult.data ?? null),
      events: (eventsResult.data ?? []).map(normalizeDealEvent),
      supportCases: (supportResult.data ?? []).map(normalizeSupportCase),
      payoutParts: (payoutPartsResult.data ?? []).map(normalizePayoutPart),
    },
  };
}

async function runClientTransition(
  supabase: SupabaseClient,
  rpcName: typeof clientDealRpcNames.reportUsdtSent | typeof clientDealRpcNames.confirmRubReceived,
  dealId: string,
  clientId: string,
  requestId: string,
): Promise<ApiResult<DealWithClientState>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." } satisfies ApiResult<never>;
  if (!isUuid(clientId))
    return { ok: false, status: 400, error: "clientId must be a UUID." } satisfies ApiResult<never>;

  const { error } = await supabase.rpc(rpcName, buildClientTransitionRpcArgs(dealId, clientId, requestId));
  if (error) return databaseError(error);
  return readDealFromDatabase(supabase, dealId, clientId);
}

export function reportDealUsdtSent(
  supabase: SupabaseClient,
  dealId: string,
  clientId: string,
  requestId: string,
): Promise<ApiResult<DealWithClientState>> {
  return runClientTransition(supabase, clientDealRpcNames.reportUsdtSent, dealId, clientId, requestId);
}

export function confirmDealRubReceived(
  supabase: SupabaseClient,
  dealId: string,
  clientId: string,
  requestId: string,
): Promise<ApiResult<DealWithClientState>> {
  return runClientTransition(supabase, clientDealRpcNames.confirmRubReceived, dealId, clientId, requestId);
}

export async function openDealSupportCase(
  supabase: SupabaseClient,
  dealId: string,
  clientId: string,
  requestId: string,
  input: OpenSupportCaseInput,
): Promise<ApiResult<OpenSupportCaseResult>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." } satisfies ApiResult<never>;
  if (!isUuid(clientId))
    return { ok: false, status: 400, error: "clientId must be a UUID." } satisfies ApiResult<never>;

  const evidenceHosts = validateEvidenceHosts(input.evidenceUrls);
  if (!evidenceHosts.ok) return evidenceHosts;

  const { data, error } = await supabase.rpc(
    clientDealRpcNames.openSupportCase,
    buildOpenSupportCaseRpcArgs(dealId, clientId, requestId, input),
  );
  if (error) return databaseError(error);

  const deal = await readDealFromDatabase(supabase, dealId, clientId);
  if (!deal.ok) return deal;

  const supportCaseId = isRecord(data) && isUuid(data.support_case_id) ? data.support_case_id : undefined;
  return { ok: true, value: { deal: deal.value, supportCaseId } };
}
