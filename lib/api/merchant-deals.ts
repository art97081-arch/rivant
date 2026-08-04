import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  buildMarkPartSentRpcArgs,
  buildPayoutPlanRpcArgs,
  buildSimpleMerchantRpcArgs,
  calculatePayoutSla,
  canRevealMerchantPaymentDetails,
  authorizeMerchantDealAssignment,
  isAllowedProofUrl,
  isUuid,
  merchantApiError,
  merchantRpcNames,
  normalizeMerchantPayoutReadModel,
  type ApiResult,
  type MarkPartSentInput,
  type MerchantApiErrorCode,
  type PayoutPlanInput,
} from "@/lib/api/merchant-api-contract";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import type { DealLifecycleStatus, DealPayoutPlanStatus, DealPayoutProofStatus } from "@/lib/types";

type DatabaseError = {
  code?: string | null;
  message?: string | null;
};

type DealRow = {
  id: string;
  merchant_id: string | null;
  status: DealLifecycleStatus;
  rub_amount: number | string;
  merchant_usdt_payout_amount: number | string | null;
  network: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  merchant_assigned_at: string | null;
  merchant_accepted_at: string | null;
  payout_started_at: string | null;
  payout_due_at: string | null;
  fiat_marked_sent_at: string | null;
  rub_sent_at: string | null;
  merchant_confirmed_usdt_at: string | null;
  usdt_released_at: string | null;
  usdt_release_tx_hash: string | null;
  usdt_release_network: string | null;
  usdt_release_amount: number | string | null;
};

type PaymentDetailsRow = {
  method_type: string;
  bank_name: string | null;
  masked_recipient: string;
  recipient_name: string | null;
  recipient_account: string | null;
  recipient_phone: string | null;
};

type PayoutPlanRow = {
  id: string;
  parts_count: number;
  total_rub_amount: number | string;
  status: DealPayoutPlanStatus;
  created_at: string;
  updated_at: string;
  locked_at: string | null;
  completed_at: string | null;
};

type PayoutPartRow = {
  id: string;
  sequence_no: number;
  amount_rub: number | string;
  method_type: string;
  bank_name: string | null;
  proof_url: string | null;
  proof_reference: string | null;
  proof_status: DealPayoutProofStatus;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};

const dealSelect = [
  "id",
  "merchant_id",
  "status",
  "rub_amount",
  "merchant_usdt_payout_amount",
  "network",
  "created_at",
  "updated_at",
  "completed_at",
  "merchant_assigned_at",
  "merchant_accepted_at",
  "payout_started_at",
  "payout_due_at",
  "fiat_marked_sent_at",
  "rub_sent_at",
  "merchant_confirmed_usdt_at",
  "usdt_released_at",
  "usdt_release_tx_hash",
  "usdt_release_network",
  "usdt_release_amount",
].join(", ");

const paymentDetailsSelect = [
  "method_type",
  "bank_name",
  "masked_recipient",
  "recipient_name",
  "recipient_account",
  "recipient_phone",
].join(", ");

const payoutPlanSelect = [
  "id",
  "parts_count",
  "total_rub_amount",
  "status",
  "created_at",
  "updated_at",
  "locked_at",
  "completed_at",
].join(", ");

const payoutPartSelect = [
  "id",
  "sequence_no",
  "amount_rub",
  "method_type",
  "bank_name",
  "proof_url",
  "proof_reference",
  "proof_status",
  "sent_at",
  "created_at",
  "updated_at",
].join(", ");

function normalizedError(status: number, code: MerchantApiErrorCode, message: string): ApiResult<never> {
  return merchantApiError(status, code, message);
}

function mapDatabaseError(error: DatabaseError): ApiResult<never> {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (code === "42501") return normalizedError(403, "forbidden", "Merchant is not allowed to perform this action.");
  if (code === "P0002" || code === "PGRST116")
    return normalizedError(404, "not_found", "Deal or payout resource not found.");
  if (code === "40001") return normalizedError(409, "idempotency_conflict", "Idempotent request is still in progress.");
  if (code === "22023" && message.includes("request_id was already used")) {
    return normalizedError(409, "idempotency_conflict", "Idempotency-Key was already used for another request.");
  }
  if (code === "22023" || code === "22P02")
    return normalizedError(400, "invalid_request", "Request parameters are invalid.");
  if (code === "23505" || code === "55000")
    return normalizedError(409, "invalid_transition", "This action has already been performed.");
  if (code === "23514") {
    if (message.includes("idempotency key payload conflict")) {
      return normalizedError(409, "idempotency_conflict", "Idempotency-Key was reused with a different payload.");
    }
    if (message.includes("must be") || message.includes("already") || message.includes("blocks this action")) {
      return normalizedError(409, "invalid_transition", "The deal is not in a state that allows this action.");
    }
    return normalizedError(422, "business_rule_violation", "The action violates a deal business rule.");
  }
  if (code === "23503")
    return normalizedError(422, "business_rule_violation", "The referenced payout resource is invalid.");

  return normalizedError(500, "internal_error", "Merchant operation failed.");
}

function normalizeDeal(row: DealRow, nowMs = Date.now()) {
  return {
    id: row.id,
    status: row.status,
    rubAmount: String(row.rub_amount),
    network: row.network,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    merchantAssignedAt: row.merchant_assigned_at,
    merchantAcceptedAt: row.merchant_accepted_at,
    payoutStartedAt: row.payout_started_at,
    fiatMarkedSentAt: row.fiat_marked_sent_at,
    rubSentAt: row.rub_sent_at,
    merchantConfirmedUsdtAt: row.merchant_confirmed_usdt_at,
    ...normalizeMerchantPayoutReadModel({
      merchantUsdtPayoutAmount: row.merchant_usdt_payout_amount,
      releaseTxHash: row.usdt_release_tx_hash,
      releaseNetwork: row.usdt_release_network,
      releaseAmount: row.usdt_release_amount,
      releasedAt: row.usdt_released_at,
    }),
    ...calculatePayoutSla(row.status, row.payout_due_at, nowMs),
  };
}

function normalizePaymentDetails(row: PaymentDetailsRow | null) {
  if (!row) return null;
  return {
    methodType: row.method_type,
    bankName: row.bank_name,
    maskedRecipient: row.masked_recipient,
    recipientName: row.recipient_name,
    recipientAccount: row.recipient_account,
    recipientPhone: row.recipient_phone,
  };
}

function normalizePayoutPart(row: PayoutPartRow) {
  return {
    id: row.id,
    sequenceNo: row.sequence_no,
    amountRub: String(row.amount_rub),
    methodType: row.method_type,
    bankName: row.bank_name,
    proofUrl: row.proof_url,
    proofReference: row.proof_reference,
    proofStatus: row.proof_status,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizePayoutPlan(row: PayoutPlanRow, parts: PayoutPartRow[]) {
  return {
    id: row.id,
    partsCount: row.parts_count,
    totalRubAmount: String(row.total_rub_amount),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lockedAt: row.locked_at,
    completedAt: row.completed_at,
    parts: parts.map(normalizePayoutPart),
  };
}

async function getAssignedDeal(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
): Promise<ApiResult<DealRow>> {
  if (!isUuid(dealId)) return normalizedError(400, "invalid_request", "Deal id must be a UUID.");

  const { data, error } = await supabase.from("deals").select(dealSelect).eq("id", dealId).maybeSingle<DealRow>();
  if (error) return mapDatabaseError(error);
  if (!data) return normalizedError(404, "not_found", "Deal not found.");
  const assignment = authorizeMerchantDealAssignment(data.merchant_id, merchantId);
  if (!assignment.ok) return assignment;

  return { ok: true, value: data };
}

async function getPayoutPlan(
  supabase: SupabaseClient,
  dealId: string,
): Promise<ApiResult<ReturnType<typeof normalizePayoutPlan> | null>> {
  const { data: plan, error: planError } = await supabase
    .from("deal_payout_plans")
    .select(payoutPlanSelect)
    .eq("deal_id", dealId)
    .maybeSingle<PayoutPlanRow>();
  if (planError) return mapDatabaseError(planError);
  if (!plan) return { ok: true, value: null };

  const { data: parts, error: partsError } = await supabase
    .from("deal_payout_parts")
    .select(payoutPartSelect)
    .eq("plan_id", plan.id)
    .order("sequence_no", { ascending: true })
    .returns<PayoutPartRow[]>();
  if (partsError) return mapDatabaseError(partsError);

  return { ok: true, value: normalizePayoutPlan(plan, parts ?? []) };
}

export function createMerchantSupabaseClient() {
  return createSupabaseServiceRoleClient();
}

export async function listMerchantDeals(supabase: SupabaseClient, merchantId: string) {
  const { data, error } = await supabase
    .from("deals")
    .select(dealSelect)
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: false })
    .returns<DealRow[]>();
  if (error) return mapDatabaseError(error);

  return { ok: true, value: (data ?? []).map((row) => normalizeDeal(row)) } satisfies ApiResult<
    Array<ReturnType<typeof normalizeDeal>>
  >;
}

export async function readMerchantDeal(supabase: SupabaseClient, dealId: string, merchantId: string) {
  const deal = await getAssignedDeal(supabase, dealId, merchantId);
  if (!deal.ok) return deal;

  const paymentDetailsPromise = canRevealMerchantPaymentDetails(deal.value.merchant_accepted_at)
    ? supabase
        .from("payment_details")
        .select(paymentDetailsSelect)
        .eq("deal_id", dealId)
        .maybeSingle<PaymentDetailsRow>()
    : Promise.resolve({ data: null, error: null });

  const [paymentDetails, payoutPlan] = await Promise.all([paymentDetailsPromise, getPayoutPlan(supabase, dealId)]);
  if (paymentDetails.error) return mapDatabaseError(paymentDetails.error);
  if (!payoutPlan.ok) return payoutPlan;

  return {
    ok: true,
    value: {
      ...normalizeDeal(deal.value),
      paymentDetails: normalizePaymentDetails(paymentDetails.data ?? null),
      payoutPlan: payoutPlan.value,
    },
  } satisfies ApiResult<unknown>;
}

async function runSimpleMutation(
  supabase: SupabaseClient,
  rpcName: (typeof merchantRpcNames)[keyof typeof merchantRpcNames],
  dealId: string,
  merchantId: string,
  requestId: string,
) {
  const assignedDeal = await getAssignedDeal(supabase, dealId, merchantId);
  if (!assignedDeal.ok) return assignedDeal;

  const { error } = await supabase.rpc(rpcName, buildSimpleMerchantRpcArgs(dealId, merchantId, requestId));
  if (error) return mapDatabaseError(error);
  return readMerchantDeal(supabase, dealId, merchantId);
}

export function acceptMerchantDeal(supabase: SupabaseClient, dealId: string, merchantId: string, requestId: string) {
  return runSimpleMutation(supabase, merchantRpcNames.accept, dealId, merchantId, requestId);
}

export function lockMerchantPayoutPlan(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
  requestId: string,
) {
  return runSimpleMutation(supabase, merchantRpcNames.lockPayoutPlan, dealId, merchantId, requestId);
}

export function startMerchantPayout(supabase: SupabaseClient, dealId: string, merchantId: string, requestId: string) {
  return runSimpleMutation(supabase, merchantRpcNames.startPayout, dealId, merchantId, requestId);
}

export function markMerchantFiatSent(supabase: SupabaseClient, dealId: string, merchantId: string, requestId: string) {
  return runSimpleMutation(supabase, merchantRpcNames.markFiatSent, dealId, merchantId, requestId);
}

export function confirmMerchantUsdt(supabase: SupabaseClient, dealId: string, merchantId: string, requestId: string) {
  return runSimpleMutation(supabase, merchantRpcNames.confirmUsdt, dealId, merchantId, requestId);
}

export async function createMerchantPayoutPlan(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
  requestId: string,
  input: PayoutPlanInput,
) {
  const assignedDeal = await getAssignedDeal(supabase, dealId, merchantId);
  if (!assignedDeal.ok) return assignedDeal;

  const { error } = await supabase.rpc(
    merchantRpcNames.createPayoutPlan,
    buildPayoutPlanRpcArgs(dealId, merchantId, requestId, input),
  );
  if (error) return mapDatabaseError(error);
  return readMerchantDeal(supabase, dealId, merchantId);
}

export async function markMerchantPayoutPartSent(
  supabase: SupabaseClient,
  dealId: string,
  merchantId: string,
  partId: string,
  requestId: string,
  input: MarkPartSentInput,
) {
  if (!isUuid(partId)) return normalizedError(400, "invalid_request", "Payout part id must be a UUID.");

  if (input.proofUrl) {
    const configuredHosts = (process.env.PAYOUT_PROOF_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean);
    const supabaseHost = (() => {
      try {
        return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
      } catch {
        return "";
      }
    })();
    const allowedHosts = [...configuredHosts, ...(supabaseHost ? [supabaseHost] : [])];
    if (!isAllowedProofUrl(input.proofUrl, allowedHosts)) {
      return normalizedError(400, "invalid_request", "proofUrl host is not allowed.");
    }
  }

  const assignedDeal = await getAssignedDeal(supabase, dealId, merchantId);
  if (!assignedDeal.ok) return assignedDeal;

  const { error } = await supabase.rpc(
    merchantRpcNames.markPartSent,
    buildMarkPartSentRpcArgs(dealId, merchantId, partId, requestId, input),
  );
  if (error) return mapDatabaseError(error);
  return readMerchantDeal(supabase, dealId, merchantId);
}
