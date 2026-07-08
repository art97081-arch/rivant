import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { canTransitionDealStatus } from "@/lib/deal-status";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import type { DealStatus } from "@/lib/types";

const BETA_FIXED_USDT_RUB_RATE = 91.72;
const BETA_DEAL_TTL_HOURS = 3;
const BETA_RIVANT_PERCENT = 0;
const BETA_MERCHANT_PERCENT = 0;

const paymentMethodTypes = ["bank", "sbp", "card"] as const;
const networks = ["TRC20", "ERC20", "BEP20"] as const;

type PaymentMethodType = (typeof paymentMethodTypes)[number];
type Network = (typeof networks)[number];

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

type NormalizedDeal = ReturnType<typeof normalizeDealRow>;
type NormalizedPaymentDetails = ReturnType<typeof normalizePaymentDetails>;
type NormalizedDealEvent = ReturnType<typeof normalizeDealEvent>;
type DealWithDetailsAndEvents = NormalizedDeal & {
  paymentDetails: NormalizedPaymentDetails;
  events: NormalizedDealEvent[];
};

export type CreateDealInput = {
  clientId: string;
  usdtAmount: number;
  network?: Network;
  txHash?: string;
  paymentDetails: {
    methodType: PaymentMethodType;
    bankName?: string;
    recipientName?: string;
    recipientAccount?: string;
    recipientPhone?: string;
    maskedRecipient?: string;
    metadata?: JsonRecord;
  };
  metadata?: JsonRecord;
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

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function isPaymentMethodType(value: unknown): value is PaymentMethodType {
  return typeof value === "string" && paymentMethodTypes.includes(value as PaymentMethodType);
}

function isNetwork(value: unknown): value is Network {
  return typeof value === "string" && networks.includes(value as Network);
}

function optionalString(value: unknown, field: string): ApiResult<string | undefined> {
  if (value === undefined || value === null) return { ok: true, value: undefined };
  if (typeof value !== "string") return { ok: false, status: 400, error: `${field} must be a string.` };
  const trimmed = value.trim();
  return { ok: true, value: trimmed || undefined };
}

function maskRecipient(input: {
  maskedRecipient?: string;
  recipientAccount?: string;
  recipientPhone?: string;
  methodType: PaymentMethodType;
}) {
  if (input.maskedRecipient) return input.maskedRecipient;

  const source = input.recipientAccount ?? input.recipientPhone;
  if (!source) return `${input.methodType}: реквизиты указаны`;

  const visible = source.replace(/\s/g, "").slice(-4);
  return visible ? `**** ${visible}` : `${input.methodType}: реквизиты указаны`;
}

function roundRubAmount(value: number) {
  return Math.round(value * 100) / 100;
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

async function cleanupCreatedDeal(supabase: SupabaseClient, dealId: string) {
  await supabase.from("deals").delete().eq("id", dealId);
}

function createDatabaseError(message: string, code?: string | null): ApiResult<never> {
  if (code === "23503") {
    return { ok: false, status: 400, error: "clientId must reference an existing beta profile." };
  }

  return { ok: false, status: 500, error: message };
}

export function parseCreateDealPayload(payload: unknown): ApiResult<CreateDealInput> {
  if (!isRecord(payload)) return { ok: false, status: 400, error: "Request body must be a JSON object." };

  if (!isUuid(payload.clientId)) return { ok: false, status: 400, error: "clientId must be an existing profile UUID." };

  if (typeof payload.usdtAmount !== "number" || !Number.isFinite(payload.usdtAmount) || payload.usdtAmount <= 0) {
    return { ok: false, status: 400, error: "usdtAmount must be a positive number." };
  }

  if (payload.paymentDetails === undefined || !isRecord(payload.paymentDetails)) {
    return { ok: false, status: 400, error: "paymentDetails must be a JSON object." };
  }

  if (!isPaymentMethodType(payload.paymentDetails.methodType)) {
    return { ok: false, status: 400, error: "paymentDetails.methodType must be bank, sbp, or card." };
  }

  if (payload.network !== undefined && !isNetwork(payload.network)) {
    return { ok: false, status: 400, error: "network must be TRC20, ERC20, or BEP20." };
  }

  if (payload.metadata !== undefined && !isRecord(payload.metadata)) {
    return { ok: false, status: 400, error: "metadata must be a JSON object." };
  }

  if (payload.paymentDetails.metadata !== undefined && !isRecord(payload.paymentDetails.metadata)) {
    return { ok: false, status: 400, error: "paymentDetails.metadata must be a JSON object." };
  }

  const bankName = optionalString(payload.paymentDetails.bankName, "paymentDetails.bankName");
  if (!bankName.ok) return bankName;
  const recipientName = optionalString(payload.paymentDetails.recipientName, "paymentDetails.recipientName");
  if (!recipientName.ok) return recipientName;
  const recipientAccount = optionalString(payload.paymentDetails.recipientAccount, "paymentDetails.recipientAccount");
  if (!recipientAccount.ok) return recipientAccount;
  const recipientPhone = optionalString(payload.paymentDetails.recipientPhone, "paymentDetails.recipientPhone");
  if (!recipientPhone.ok) return recipientPhone;
  const maskedRecipient = optionalString(payload.paymentDetails.maskedRecipient, "paymentDetails.maskedRecipient");
  if (!maskedRecipient.ok) return maskedRecipient;
  const txHash = optionalString(payload.txHash, "txHash");
  if (!txHash.ok) return txHash;

  return {
    ok: true,
    value: {
      clientId: payload.clientId,
      usdtAmount: payload.usdtAmount,
      network: payload.network ?? "TRC20",
      txHash: txHash.value,
      paymentDetails: {
        methodType: payload.paymentDetails.methodType,
        bankName: bankName.value,
        recipientName: recipientName.value,
        recipientAccount: recipientAccount.value,
        recipientPhone: recipientPhone.value,
        maskedRecipient: maskedRecipient.value,
        metadata: payload.paymentDetails.metadata,
      },
      metadata: payload.metadata,
    },
  };
}

export function getClientIdFromRequest(request: Request) {
  const url = new URL(request.url);
  const clientId = request.headers.get("x-rivant-client-id") ?? url.searchParams.get("clientId");
  return clientId?.trim();
}

export function createDealsSupabaseClient() {
  return createSupabaseServiceRoleClient();
}

async function readDealById(supabase: SupabaseClient, dealId: string): Promise<ApiResult<DealRow>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." };

  const { data, error } = await supabase
    .from("deals")
    .select(
      "id, client_id, merchant_id, status, usdt_amount, rub_amount, rate, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, metadata",
    )
    .eq("id", dealId)
    .single<DealRow>();

  if (error) {
    const status = error.code === "PGRST116" ? 404 : 500;
    return { ok: false, status, error: status === 404 ? "Deal not found." : error.message };
  }

  return { ok: true, value: data };
}

export async function createDealInDatabase(
  supabase: SupabaseClient,
  input: CreateDealInput,
): Promise<ApiResult<ReturnType<typeof normalizeDealRow> & { paymentDetails: ReturnType<typeof normalizePaymentDetails> }>> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + BETA_DEAL_TTL_HOURS * 60 * 60 * 1000).toISOString();
  const rubAmount = roundRubAmount(input.usdtAmount * BETA_FIXED_USDT_RUB_RATE);

  const { data: deal, error: dealError } = await supabase
    .from("deals")
    .insert({
      client_id: input.clientId,
      status: "waiting_for_usdt",
      usdt_amount: input.usdtAmount,
      rub_amount: rubAmount,
      rate: BETA_FIXED_USDT_RUB_RATE,
      rivant_percent: BETA_RIVANT_PERCENT,
      merchant_percent: BETA_MERCHANT_PERCENT,
      rivant_income: 0,
      merchant_income: 0,
      network: input.network,
      tx_hash: input.txHash,
      expires_at: expiresAt,
      metadata: {
        ...(input.metadata ?? {}),
        source: "api_v0",
      },
    })
    .select(
      "id, client_id, merchant_id, status, usdt_amount, rub_amount, rate, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, metadata",
    )
    .single<DealRow>();

  if (dealError) return createDatabaseError(dealError.message, dealError.code);

  const maskedRecipient = maskRecipient({
    methodType: input.paymentDetails.methodType,
    maskedRecipient: input.paymentDetails.maskedRecipient,
    recipientAccount: input.paymentDetails.recipientAccount,
    recipientPhone: input.paymentDetails.recipientPhone,
  });

  const { data: paymentDetails, error: paymentError } = await supabase
    .from("payment_details")
    .insert({
      deal_id: deal.id,
      client_id: input.clientId,
      method_type: input.paymentDetails.methodType,
      bank_name: input.paymentDetails.bankName,
      masked_recipient: maskedRecipient,
      recipient_name: input.paymentDetails.recipientName,
      recipient_account: input.paymentDetails.recipientAccount,
      recipient_phone: input.paymentDetails.recipientPhone,
      metadata: input.paymentDetails.metadata ?? {},
    })
    .select("id, deal_id, client_id, method_type, bank_name, masked_recipient, created_at, revealed_to_merchant_at")
    .single<PaymentDetailsRow>();

  if (paymentError) {
    await cleanupCreatedDeal(supabase, deal.id);
    return createDatabaseError(paymentError.message, paymentError.code);
  }

  const eventRows = [
    {
      deal_id: deal.id,
      actor: "client",
      actor_id: input.clientId,
      event_type: "deal_created",
      previous_status: null,
      new_status: "waiting_for_usdt",
      payload: {
        title: "Заявка создана",
        description: "Client created a beta API deal.",
      },
    },
    {
      deal_id: deal.id,
      actor: "system",
      actor_id: null,
      event_type: "rate_locked",
      previous_status: null,
      new_status: "waiting_for_usdt",
      payload: {
        title: "Курс зафиксирован",
        rate: BETA_FIXED_USDT_RUB_RATE,
      },
    },
  ];

  const auditRows = [
    {
      actor_type: "client",
      actor_id: input.clientId,
      action: "deal_created",
      entity_type: "deal",
      entity_id: deal.id,
      deal_id: deal.id,
      payload: {
        source: "api_v0",
        usdtAmount: input.usdtAmount,
        rubAmount,
      },
    },
    {
      actor_type: "system",
      actor_id: null,
      action: "rate_fixed",
      entity_type: "deal",
      entity_id: deal.id,
      deal_id: deal.id,
      payload: {
        source: "api_v0",
        rate: BETA_FIXED_USDT_RUB_RATE,
      },
    },
  ];

  const { error: eventsError } = await supabase.from("deal_events").insert(eventRows);

  if (eventsError) {
    await cleanupCreatedDeal(supabase, deal.id);
    return createDatabaseError(eventsError.message, eventsError.code);
  }

  const { error: auditError } = await supabase.from("audit_logs").insert(auditRows);

  if (auditError) {
    await cleanupCreatedDeal(supabase, deal.id);
    return createDatabaseError(auditError.message, auditError.code);
  }

  return {
    ok: true,
    value: {
      ...normalizeDealRow(deal),
      paymentDetails: normalizePaymentDetails(paymentDetails),
    },
  };
}

export async function readDealFromDatabase(
  supabase: SupabaseClient,
  dealId: string,
  clientId: string,
): Promise<ApiResult<DealWithDetailsAndEvents>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." } satisfies ApiResult<never>;
  if (!isUuid(clientId)) return { ok: false, status: 400, error: "clientId must be a UUID." } satisfies ApiResult<never>;

  const { data: deal, error: dealError } = await supabase
    .from("deals")
    .select(
      "id, client_id, merchant_id, status, usdt_amount, rub_amount, rate, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, metadata",
    )
    .eq("id", dealId)
    .eq("client_id", clientId)
    .single<DealRow>();

  if (dealError) {
    const status = dealError.code === "PGRST116" ? 404 : 500;
    return { ok: false, status, error: status === 404 ? "Deal not found." : dealError.message } satisfies ApiResult<never>;
  }

  const [{ data: paymentDetails, error: paymentError }, { data: events, error: eventsError }] = await Promise.all([
    supabase
      .from("payment_details")
      .select("id, deal_id, client_id, method_type, bank_name, masked_recipient, created_at, revealed_to_merchant_at")
      .eq("deal_id", deal.id)
      .eq("client_id", clientId)
      .maybeSingle<PaymentDetailsRow>(),
    supabase
      .from("deal_events")
      .select("id, deal_id, actor, actor_id, event_type, previous_status, new_status, payload, created_at")
      .eq("deal_id", deal.id)
      .order("created_at", { ascending: true })
      .returns<DealEventRow[]>(),
  ]);

  if (paymentError) return { ok: false, status: 500, error: paymentError.message };
  if (eventsError) return { ok: false, status: 500, error: eventsError.message };

  return {
    ok: true,
    value: {
      ...normalizeDealRow(deal),
      paymentDetails: normalizePaymentDetails(paymentDetails ?? null),
      events: (events ?? []).map(normalizeDealEvent),
    },
  };
}

export async function confirmDealRubReceived(
  supabase: SupabaseClient,
  dealId: string,
  clientId: string,
): Promise<ApiResult<DealWithDetailsAndEvents>> {
  if (!isUuid(clientId)) return { ok: false, status: 400, error: "clientId must be a UUID." };

  const current = await readDealById(supabase, dealId);
  if (!current.ok) return current;

  if (current.value.client_id !== clientId) {
    return { ok: false, status: 403, error: "Deal does not belong to this client." };
  }

  if (["completed", "cancelled", "dispute_opened", "expired"].includes(current.value.status)) {
    return { ok: false, status: 400, error: `Deal is already ${current.value.status}.` };
  }

  const confirmationStatuses: DealStatus[] = ["rub_sent", "waiting_client_confirmation"];
  if (
    !confirmationStatuses.includes(current.value.status) ||
    !canTransitionDealStatus(current.value.status, "completed", "client")
  ) {
    return {
      ok: false,
      status: 400,
      error: `Client confirmation is not allowed from ${current.value.status}.`,
    };
  }

  const now = new Date().toISOString();
  const { data: deal, error: dealError } = await supabase
    .from("deals")
    .update({
      status: "completed",
      client_confirmed_at: now,
      completed_at: now,
      updated_at: now,
    })
    .eq("id", dealId)
    .eq("client_id", clientId)
    .select(
      "id, client_id, merchant_id, status, usdt_amount, rub_amount, rate, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, metadata",
    )
    .single<DealRow>();

  if (dealError) return createDatabaseError(dealError.message, dealError.code);

  const payload = {
    source: "client_api_v0",
    previousStatus: current.value.status,
    newStatus: "completed",
    confirmedAt: now,
  };

  const { error: eventError } = await supabase.from("deal_events").insert({
    deal_id: deal.id,
    actor: "client",
    actor_id: clientId,
    event_type: "client_confirmed_rub_received",
    previous_status: current.value.status,
    new_status: "completed",
    payload: {
      ...payload,
      title: "Клиент подтвердил получение RUB",
      description: "Client confirmed RUB receipt and completed the deal.",
    },
  });

  if (eventError) return createDatabaseError(eventError.message, eventError.code);

  const { error: auditError } = await supabase.from("audit_logs").insert({
    actor_type: "client",
    actor_id: clientId,
    action: "confirm_rub_received",
    entity_type: "deal",
    entity_id: deal.id,
    deal_id: deal.id,
    payload,
  });

  if (auditError) return createDatabaseError(auditError.message, auditError.code);

  return readDealFromDatabase(supabase, dealId, clientId);
}
