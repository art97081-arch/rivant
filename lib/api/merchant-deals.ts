import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { canTransitionDealStatus } from "@/lib/deal-status";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import type { DealStatus } from "@/lib/types";

type JsonRecord = Record<string, unknown>;

type DealRow = {
  id: string;
  client_id: string;
  merchant_id: string | null;
  status: DealStatus;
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
  metadata: JsonRecord | null;
};

type PaymentDetailsRow = {
  id: string;
  deal_id: string;
  client_id: string;
  method_type: string;
  bank_name: string | null;
  masked_recipient: string;
  recipient_name: string | null;
  recipient_account: string | null;
  recipient_phone: string | null;
  metadata: JsonRecord | null;
  created_at: string;
  revealed_to_merchant_at: string | null;
};

type DealEventRow = {
  id: string;
  deal_id: string;
  actor: string;
  actor_id: string | null;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  payload: JsonRecord | null;
  created_at: string;
};

type NormalizedPaymentDetails = ReturnType<typeof normalizePaymentDetails>;
type NormalizedDealEvent = ReturnType<typeof normalizeDealEvent>;
type NormalizedMerchantDeal = ReturnType<typeof normalizeDealRow> & {
  paymentDetails: NormalizedPaymentDetails;
  events: NormalizedDealEvent[];
};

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

const dealSelect =
  "id, client_id, merchant_id, status, usdt_amount, rub_amount, rate, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, metadata";

const eventSelect = "id, deal_id, actor, actor_id, event_type, previous_status, new_status, payload, created_at";

const maskedPaymentSelect =
  "id, deal_id, client_id, method_type, bank_name, masked_recipient, created_at, revealed_to_merchant_at";

const fullPaymentSelect =
  "id, deal_id, client_id, method_type, bank_name, masked_recipient, recipient_name, recipient_account, recipient_phone, metadata, created_at, revealed_to_merchant_at";

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function databaseError(message: string): ApiResult<never> {
  return { ok: false, status: 500, error: message };
}

function notFoundError() {
  return { ok: false, status: 404, error: "Deal not found." } satisfies ApiResult<never>;
}

function normalizeDealRow(row: DealRow) {
  return {
    id: row.id,
    clientId: row.client_id,
    merchantId: row.merchant_id,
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
    metadata: row.metadata ?? {},
  };
}

function normalizePaymentDetails(row: Partial<PaymentDetailsRow> | null, reveal: boolean) {
  if (!row) return null;

  return {
    id: row.id,
    dealId: row.deal_id,
    clientId: row.client_id,
    methodType: row.method_type,
    bankName: row.bank_name ?? null,
    maskedRecipient: row.masked_recipient,
    recipientName: reveal ? (row.recipient_name ?? null) : null,
    recipientAccount: reveal ? (row.recipient_account ?? null) : null,
    recipientPhone: reveal ? (row.recipient_phone ?? null) : null,
    metadata: reveal ? (row.metadata ?? {}) : {},
    createdAt: row.created_at,
    revealedToMerchantAt: row.revealed_to_merchant_at ?? null,
    revealed: reveal,
  };
}

function normalizeDealEvent(row: DealEventRow) {
  return {
    id: row.id,
    dealId: row.deal_id,
    actor: row.actor,
    actorId: row.actor_id,
    eventType: row.event_type,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    payload: row.payload ?? {},
    createdAt: row.created_at,
  };
}

function canRevealPaymentDetails(status: DealStatus) {
  return !["executor_assigned", "dispatching_executor", "waiting_for_usdt", "rate_locked"].includes(status);
}

function nextAcceptStatus(status: DealStatus): DealStatus | null {
  if (status === "executor_assigned") return "executor_accepted";
  if (status === "usdt_received") return "rub_payout_in_progress";
  return null;
}

async function getMerchantDealRow(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
): Promise<ApiResult<DealRow>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." };
  if (!isUuid(merchantId)) return { ok: false, status: 400, error: "merchantId must be a UUID." };

  const { data, error } = await supabase
    .from("deals")
    .select(dealSelect)
    .eq("id", dealId)
    .eq("merchant_id", merchantId)
    .single<DealRow>();

  if (error) return error.code === "PGRST116" ? notFoundError() : databaseError(error.message);

  return { ok: true, value: data };
}

async function getPaymentDetails(
  supabase: SupabaseClient,
  dealId: string,
  reveal: boolean,
): Promise<ApiResult<ReturnType<typeof normalizePaymentDetails>>> {
  const { data, error } = await supabase
    .from("payment_details")
    .select(reveal ? fullPaymentSelect : maskedPaymentSelect)
    .eq("deal_id", dealId)
    .maybeSingle<PaymentDetailsRow>();

  if (error) return databaseError(error.message);

  return { ok: true, value: normalizePaymentDetails(data ?? null, reveal) };
}

async function getDealEvents(supabase: SupabaseClient, dealId: string) {
  const { data, error } = await supabase
    .from("deal_events")
    .select(eventSelect)
    .eq("deal_id", dealId)
    .order("created_at", { ascending: true })
    .returns<DealEventRow[]>();

  if (error) return databaseError(error.message);

  return { ok: true, value: (data ?? []).map(normalizeDealEvent) } satisfies ApiResult<
    Array<ReturnType<typeof normalizeDealEvent>>
  >;
}

async function writeMerchantEventAndAudit({
  supabase,
  deal,
  merchantId,
  previousStatus,
  newStatus,
  eventType,
  action,
  payload,
}: {
  supabase: SupabaseClient;
  deal: DealRow;
  merchantId: string;
  previousStatus: DealStatus | null;
  newStatus: DealStatus | null;
  eventType: string;
  action: string;
  payload: JsonRecord;
}): Promise<ApiResult<null>> {
  const eventPayload = {
    source: "merchant_api_v0",
    ...payload,
  };

  const { error: eventError } = await supabase.from("deal_events").insert({
    deal_id: deal.id,
    actor: "trader",
    actor_id: merchantId,
    event_type: eventType,
    previous_status: previousStatus,
    new_status: newStatus,
    payload: eventPayload,
  });

  if (eventError) return databaseError(eventError.message);

  const { error: auditError } = await supabase.from("audit_logs").insert({
    actor_type: "merchant",
    actor_id: merchantId,
    action,
    entity_type: "deal",
    entity_id: deal.id,
    deal_id: deal.id,
    payload: eventPayload,
  });

  if (auditError) return databaseError(auditError.message);

  return { ok: true, value: null };
}

export function getMerchantIdFromRequest(request: Request) {
  const url = new URL(request.url);
  const merchantId = request.headers.get("x-rivant-merchant-id") ?? url.searchParams.get("merchantId");
  return merchantId?.trim();
}

export function createMerchantSupabaseClient() {
  return createSupabaseServiceRoleClient();
}

export async function listMerchantDeals(supabase: SupabaseClient, merchantId: string) {
  if (!isUuid(merchantId)) return { ok: false, status: 400, error: "merchantId must be a UUID." } satisfies ApiResult<never>;

  const { data, error } = await supabase
    .from("deals")
    .select(dealSelect)
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: false });

  if (error) return databaseError(error.message);

  return {
    ok: true,
    value: (data ?? []).map((row) => normalizeDealRow(row as DealRow)),
  } satisfies ApiResult<Array<ReturnType<typeof normalizeDealRow>>>;
}

export async function readMerchantDeal(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
): Promise<ApiResult<NormalizedMerchantDeal>> {
  const deal = await getMerchantDealRow(supabase, dealId, merchantId);
  if (!deal.ok) return deal;

  const reveal = canRevealPaymentDetails(deal.value.status);
  const [paymentDetails, events] = await Promise.all([
    getPaymentDetails(supabase, deal.value.id, reveal),
    getDealEvents(supabase, deal.value.id),
  ]);

  if (!paymentDetails.ok) return paymentDetails;
  if (!events.ok) return events;

  return {
    ok: true,
    value: {
      ...normalizeDealRow(deal.value),
      paymentDetails: paymentDetails.value,
      events: events.value,
    },
  } satisfies ApiResult<NormalizedMerchantDeal>;
}

export async function acceptMerchantDeal(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
): Promise<ApiResult<NormalizedMerchantDeal>> {
  const current = await getMerchantDealRow(supabase, dealId, merchantId);
  if (!current.ok) return current;

  const newStatus = nextAcceptStatus(current.value.status);
  if (!newStatus || !canTransitionDealStatus(current.value.status, newStatus, "trader")) {
    return {
      ok: false,
      status: 409,
      error: `Merchant accept is not allowed from ${current.value.status}.`,
    } satisfies ApiResult<never>;
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("deals")
    .update({
      status: newStatus,
      merchant_accepted_at: now,
    })
    .eq("id", dealId)
    .eq("merchant_id", merchantId)
    .select(dealSelect)
    .single<DealRow>();

  if (error) return databaseError(error.message);

  const { error: revealError } = await supabase
    .from("payment_details")
    .update({ revealed_to_merchant_at: now })
    .eq("deal_id", dealId);

  if (revealError) return databaseError(revealError.message);

  const written = await writeMerchantEventAndAudit({
    supabase,
    deal: data,
    merchantId,
    previousStatus: current.value.status,
    newStatus,
    eventType: "merchant_accepted",
    action: "merchant_accepted",
    payload: {
      previousStatus: current.value.status,
      newStatus,
      paymentDetailsRevealed: true,
    },
  });

  if (!written.ok) return written;

  const paymentAudit = await writeMerchantEventAndAudit({
    supabase,
    deal: data,
    merchantId,
    previousStatus: newStatus,
    newStatus,
    eventType: "status_changed",
    action: "payment_details_revealed",
    payload: {
      paymentDetailsRevealed: true,
      revealedAt: now,
    },
  });

  if (!paymentAudit.ok) return paymentAudit;

  return readMerchantDeal(supabase, dealId, merchantId);
}

export async function markMerchantDealPaid(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
): Promise<ApiResult<NormalizedMerchantDeal>> {
  const current = await getMerchantDealRow(supabase, dealId, merchantId);
  if (!current.ok) return current;

  if (!canTransitionDealStatus(current.value.status, "rub_sent", "trader")) {
    return {
      ok: false,
      status: 409,
      error: `Merchant mark-paid is not allowed from ${current.value.status}.`,
    } satisfies ApiResult<never>;
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("deals")
    .update({
      status: "rub_sent",
      rub_sent_at: now,
    })
    .eq("id", dealId)
    .eq("merchant_id", merchantId)
    .select(dealSelect)
    .single<DealRow>();

  if (error) return databaseError(error.message);

  const written = await writeMerchantEventAndAudit({
    supabase,
    deal: data,
    merchantId,
    previousStatus: current.value.status,
    newStatus: "rub_sent",
    eventType: "merchant_marked_rub_sent",
    action: "merchant_marked_rub_sent",
    payload: {
      previousStatus: current.value.status,
      newStatus: "rub_sent",
    },
  });

  if (!written.ok) return written;

  return readMerchantDeal(supabase, dealId, merchantId);
}
