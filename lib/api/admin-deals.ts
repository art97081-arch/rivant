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
  rivant_percent: number | string;
  merchant_percent: number | string;
  rivant_income: number | string;
  merchant_income: number | string;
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

type NormalizedAdminDeal = ReturnType<typeof normalizeDealRow>;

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
  "id, client_id, merchant_id, status, usdt_amount, rub_amount, rate, rivant_percent, merchant_percent, rivant_income, merchant_income, payment_method_id, network, tx_hash, created_at, updated_at, expires_at, completed_at, usdt_received_at, merchant_assigned_at, merchant_accepted_at, rub_sent_at, client_confirmed_at, cancelled_at, dispute_opened_at, metadata";

const adminStatusActions: Partial<Record<DealStatus, string>> = {
  usdt_received: "admin_confirmed_usdt_received",
  support_review: "support_review_started",
  completed: "deal_completed",
  cancelled: "deal_cancelled",
  dispute_opened: "dispute_opened",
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

function isDealStatus(value: unknown): value is DealStatus {
  return (
    typeof value === "string" &&
    [
      "rate_locked",
      "waiting_for_usdt",
      "usdt_received",
      "dispatching_executor",
      "executor_assigned",
      "executor_accepted",
      "rub_payout_in_progress",
      "rub_sent",
      "waiting_client_confirmation",
      "completed",
      "dispute_opened",
      "support_review",
      "cancelled",
      "expired",
    ].includes(value)
  );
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
    rivantPercent: Number(row.rivant_percent),
    merchantPercent: Number(row.merchant_percent),
    rivantIncome: Number(row.rivant_income),
    merchantIncome: Number(row.merchant_income),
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

function databaseError(message: string): ApiResult<never> {
  return { ok: false, status: 500, error: message };
}

function notFoundError() {
  return { ok: false, status: 404, error: "Deal not found." } satisfies ApiResult<never>;
}

async function getDealRow(supabase: SupabaseClient, dealId: string): Promise<ApiResult<DealRow>> {
  if (!isUuid(dealId)) return { ok: false, status: 400, error: "Deal id must be a UUID." };

  const { data, error } = await supabase.from("deals").select(dealSelect).eq("id", dealId).single<DealRow>();

  if (error) return error.code === "PGRST116" ? notFoundError() : databaseError(error.message);

  return { ok: true, value: data };
}

async function writeAdminEventAndAudit({
  supabase,
  deal,
  previousStatus,
  newStatus,
  eventType,
  action,
  payload,
}: {
  supabase: SupabaseClient;
  deal: DealRow;
  previousStatus: DealStatus | null;
  newStatus: DealStatus | null;
  eventType: string;
  action: string;
  payload: JsonRecord;
}): Promise<ApiResult<null>> {
  const eventPayload = {
    source: "admin_api_v0",
    ...payload,
  };

  const { error: eventError } = await supabase.from("deal_events").insert({
    deal_id: deal.id,
    actor: "admin",
    actor_id: null,
    event_type: eventType,
    previous_status: previousStatus,
    new_status: newStatus,
    payload: eventPayload,
  });

  if (eventError) return databaseError(eventError.message);

  const { error: auditError } = await supabase.from("audit_logs").insert({
    actor_type: "admin",
    actor_id: null,
    action,
    entity_type: "deal",
    entity_id: deal.id,
    deal_id: deal.id,
    payload: eventPayload,
  });

  if (auditError) return databaseError(auditError.message);

  return { ok: true, value: null };
}

function timestampPatch(status: DealStatus, now: string) {
  if (status === "usdt_received") return { usdt_received_at: now };
  if (status === "completed") return { completed_at: now, client_confirmed_at: now };
  if (status === "cancelled") return { cancelled_at: now };
  if (status === "dispute_opened") return { dispute_opened_at: now };
  if (status === "executor_assigned") return { merchant_assigned_at: now };
  if (status === "executor_accepted") return { merchant_accepted_at: now };
  if (status === "rub_sent") return { rub_sent_at: now };
  return {};
}

export function createAdminSupabaseClient() {
  return createSupabaseServiceRoleClient();
}

export function parseAdminStatusPayload(payload: unknown): ApiResult<{ status: DealStatus; note?: string }> {
  if (!isRecord(payload)) return { ok: false, status: 400, error: "Request body must be a JSON object." };
  if (!isDealStatus(payload.status)) return { ok: false, status: 400, error: "status is not supported." };
  if (payload.note !== undefined && typeof payload.note !== "string") {
    return { ok: false, status: 400, error: "note must be a string." };
  }

  return {
    ok: true,
    value: {
      status: payload.status,
      note: payload.note?.trim() || undefined,
    },
  };
}

export function parseAssignPayload(payload: unknown): ApiResult<{ merchantId: string; paymentMethodId?: string }> {
  if (!isRecord(payload)) return { ok: false, status: 400, error: "Request body must be a JSON object." };
  if (!isUuid(payload.merchantId)) return { ok: false, status: 400, error: "merchantId must be a UUID." };
  if (payload.paymentMethodId !== undefined && payload.paymentMethodId !== null && !isUuid(payload.paymentMethodId)) {
    return { ok: false, status: 400, error: "paymentMethodId must be a UUID when provided." };
  }

  return {
    ok: true,
    value: {
      merchantId: payload.merchantId,
      paymentMethodId: typeof payload.paymentMethodId === "string" ? payload.paymentMethodId : undefined,
    },
  };
}

export async function listAdminDeals(supabase: SupabaseClient) {
  const { data, error } = await supabase.from("deals").select(dealSelect).order("created_at", { ascending: false });

  if (error) return databaseError(error.message);

  return {
    ok: true,
    value: (data ?? []).map((row) => normalizeDealRow(row as DealRow)),
  } satisfies ApiResult<Array<ReturnType<typeof normalizeDealRow>>>;
}

export async function updateAdminDealStatus(
  supabase: SupabaseClient,
  dealId: string,
  nextStatus: DealStatus,
  note?: string,
): Promise<ApiResult<NormalizedAdminDeal>> {
  const current = await getDealRow(supabase, dealId);
  if (!current.ok) return current;

  if (!canTransitionDealStatus(current.value.status, nextStatus, "admin")) {
    return {
      ok: false,
      status: 409,
      error: `Admin transition ${current.value.status} -> ${nextStatus} is not allowed.`,
    } satisfies ApiResult<never>;
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("deals")
    .update({
      status: nextStatus,
      ...timestampPatch(nextStatus, now),
    })
    .eq("id", dealId)
    .select(dealSelect)
    .single<DealRow>();

  if (error) return databaseError(error.message);

  const action = adminStatusActions[nextStatus] ?? "admin_status_changed";
  const eventType =
    nextStatus === "usdt_received"
      ? "usdt_received"
      : nextStatus === "support_review"
        ? "support_review_started"
        : nextStatus === "completed"
          ? "deal_completed"
          : nextStatus === "cancelled"
            ? "deal_cancelled"
            : nextStatus === "dispute_opened"
              ? "dispute_opened"
              : "admin_status_changed";

  const written = await writeAdminEventAndAudit({
    supabase,
    deal: data,
    previousStatus: current.value.status,
    newStatus: nextStatus,
    eventType,
    action,
    payload: {
      note,
      previousStatus: current.value.status,
      newStatus: nextStatus,
    },
  });

  if (!written.ok) return written;

  return { ok: true, value: normalizeDealRow(data) };
}

export async function assignAdminDealMerchant(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
  paymentMethodId?: string,
): Promise<ApiResult<NormalizedAdminDeal>> {
  const current = await getDealRow(supabase, dealId);
  if (!current.ok) return current;

  const assignableStatuses: DealStatus[] = [
    "waiting_for_usdt",
    "usdt_received",
    "dispatching_executor",
    "executor_assigned",
  ];

  if (!assignableStatuses.includes(current.value.status)) {
    return {
      ok: false,
      status: 409,
      error: `Admin assignment is not allowed from ${current.value.status}.`,
    } satisfies ApiResult<never>;
  }

  const now = new Date().toISOString();
  const nextStatus = current.value.status === "usdt_received" ? current.value.status : "executor_assigned";
  const { data, error } = await supabase
    .from("deals")
    .update({
      merchant_id: merchantId,
      payment_method_id: paymentMethodId,
      status: nextStatus,
      merchant_assigned_at: now,
    })
    .eq("id", dealId)
    .select(dealSelect)
    .single<DealRow>();

  if (error) return databaseError(error.message);

  const written = await writeAdminEventAndAudit({
    supabase,
    deal: data,
    previousStatus: current.value.status,
    newStatus: nextStatus,
    eventType: "executor_assigned",
    action: "merchant_assigned",
    payload: {
      previousStatus: current.value.status,
      newStatus: nextStatus,
      merchantId,
      paymentMethodId,
    },
  });

  if (!written.ok) return written;

  return { ok: true, value: normalizeDealRow(data) };
}
