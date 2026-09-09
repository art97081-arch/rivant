import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  adminApiError,
  adminRpcNames,
  buildAssignRpcArgs,
  buildConfirmUsdtRpcArgs,
  buildReleaseUsdtRpcArgs,
  buildResolveSupportRpcArgs,
  calculateAdminSla,
  calculateReleaseReadiness,
  encodeAdminCursor,
  isUuid,
  selectCanonicalMerchantReleaseWallet,
  type AdminApiErrorCode,
  type AdminDealFilters,
  type ApiResult,
  type AssignMerchantInput,
  type ConfirmUsdtInput,
  type ReleaseUsdtInput,
  type ResolveSupportInput,
} from "@/lib/api/admin-api-contract";
import type { SupportCaseFilters } from "@/lib/api/support-api-contract";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

type DatabaseError = { code?: string | null; message?: string | null };
type DealRow = {
  id: string;
  client_id: string;
  merchant_id: string | null;
  status: string;
  usdt_amount: number | string;
  rub_amount: number | string;
  rate: number | string;
  merchant_usdt_payout_amount: number | string | null;
  payment_method_id: string | null;
  network: string;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
  completed_at: string | null;
  client_reported_usdt_at: string | null;
  usdt_received_at: string | null;
  merchant_assigned_at: string | null;
  merchant_accepted_at: string | null;
  payout_started_at: string | null;
  payout_due_at: string | null;
  fiat_marked_sent_at: string | null;
  rub_sent_at: string | null;
  client_confirmed_rub_at: string | null;
  usdt_release_ready_at: string | null;
  usdt_released_at: string | null;
  usdt_release_tx_hash: string | null;
  usdt_release_network: string | null;
  usdt_release_amount: number | string | null;
  usdt_release_wallet_id: string | null;
  usdt_release_wallet_address: string | null;
  usdt_release_wallet_source: string | null;
  usdt_release_wallet_verified_at: string | null;
  merchant_confirmed_usdt_at: string | null;
  support_opened_at: string | null;
  cancelled_at: string | null;
  metadata: Record<string, unknown> | null;
};
type PaymentRow = {
  deal_id: string;
  method_type: string;
  bank_name: string | null;
  masked_recipient: string;
};
type PlanRow = {
  id: string;
  deal_id: string;
  parts_count: number;
  total_rub_amount: number | string;
  status: string;
  created_at: string;
  updated_at: string;
  locked_at: string | null;
  completed_at: string | null;
};
type PartRow = {
  id: string;
  plan_id: string;
  deal_id: string;
  sequence_no: number;
  amount_rub: number | string;
  method_type: string;
  bank_name: string | null;
  proof_url: string | null;
  proof_reference: string | null;
  proof_status: string;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};
type SupportRow = {
  id: string;
  deal_id: string;
  opened_by_type: string;
  reason: string;
  comment: string | null;
  evidence_urls: unknown;
  status: string;
  resolution: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};
type ProfileRow = { id: string; display_name: string | null; status: string };
type MerchantProfileRow = {
  merchant_id: string;
  public_code: string;
  status: string;
  reserve_rub: number | string;
  daily_limit_rub: number | string | null;
  available_rub: number | string | null;
};
type MerchantReleaseWalletRow = {
  merchant_id: string;
  network: "TRC20" | "ERC20" | "BEP20";
  address: string;
  is_active: boolean;
  verification_status: "pending" | "verified" | "rejected";
  verified_at: string | null;
  source: "merchant_profile";
};
type MethodRow = {
  id: string;
  merchant_id: string;
  method_type: string;
  bank_name: string | null;
  display_name: string;
  is_active: boolean;
  min_rub: number | string;
  max_rub: number | string;
  daily_limit_rub: number | string | null;
  available_rub: number | string | null;
};
type SnapshotRow = {
  deal_id: string;
  pricing_version: string;
  pricing_source: string;
  rapira_rate: number | string;
  rapira_rate_fetched_at: string;
  economy_percent: number | string;
  rivant_percent: number | string;
  merchant_percent: number | string;
  client_bonus_percent: number | string;
  client_rate: number | string;
  rub_amount: number | string;
  usdt_amount: number | string;
  rivant_usdt_amount: number | string;
  merchant_usdt_payout_amount: number | string;
  quote_created_at: string;
  quote_expires_at: string;
};
type EventRow = {
  id: string;
  actor: string;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  created_at: string;
};
type AuditRow = { id: string; actor_type: string; action: string; entity_type: string; created_at: string };

const dealSelect = [
  "id",
  "client_id",
  "merchant_id",
  "status",
  "usdt_amount",
  "rub_amount",
  "rate",
  "merchant_usdt_payout_amount",
  "payment_method_id",
  "network",
  "created_at",
  "updated_at",
  "expires_at",
  "completed_at",
  "client_reported_usdt_at",
  "usdt_received_at",
  "merchant_assigned_at",
  "merchant_accepted_at",
  "payout_started_at",
  "payout_due_at",
  "fiat_marked_sent_at",
  "rub_sent_at",
  "client_confirmed_rub_at",
  "usdt_release_ready_at",
  "usdt_released_at",
  "usdt_release_tx_hash",
  "usdt_release_network",
  "usdt_release_amount",
  "usdt_release_wallet_id",
  "usdt_release_wallet_address",
  "usdt_release_wallet_source",
  "usdt_release_wallet_verified_at",
  "merchant_confirmed_usdt_at",
  "support_opened_at",
  "cancelled_at",
  "metadata",
].join(", ");
const paymentSelect = "deal_id, method_type, bank_name, masked_recipient";
const planSelect =
  "id, deal_id, parts_count, total_rub_amount, status, created_at, updated_at, locked_at, completed_at";
const partSelect =
  "id, plan_id, deal_id, sequence_no, amount_rub, method_type, bank_name, proof_url, proof_reference, proof_status, sent_at, created_at, updated_at";
const supportSelect =
  "id, deal_id, opened_by_type, reason, comment, evidence_urls, status, resolution, created_at, updated_at, resolved_at";
const snapshotSelect =
  "deal_id, pricing_version, pricing_source, rapira_rate, rapira_rate_fetched_at, economy_percent, rivant_percent, merchant_percent, client_bonus_percent, client_rate, rub_amount, usdt_amount, rivant_usdt_amount, merchant_usdt_payout_amount, quote_created_at, quote_expires_at";

function normalizedError(status: number, code: AdminApiErrorCode, message: string): ApiResult<never> {
  return adminApiError(status, code, message);
}

function mapDatabaseError(error: DatabaseError, action?: "release" | "assign"): ApiResult<never> {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  if (code === "42501") return normalizedError(403, "forbidden", "Actor is not allowed to perform this action.");
  if (code === "P0002" || code === "PGRST116")
    return normalizedError(404, "not_found", "Requested resource was not found.");
  if (code === "40001") return normalizedError(409, "idempotency_conflict", "Idempotent request is still in progress.");
  if (code === "22023" && message.includes("request_id was already used")) {
    return normalizedError(409, "idempotency_conflict", "Idempotency-Key was already used for another request.");
  }
  if (code === "22023" || code === "22P02")
    return normalizedError(400, "invalid_request", "Request parameters are invalid.");
  if (code === "23505")
    return normalizedError(409, "invalid_transition", "The requested operation conflicts with existing data.");
  if (code === "23514" && message.includes("idempotency key payload conflict")) {
    return normalizedError(409, "idempotency_conflict", "Idempotency-Key was reused with a different payload.");
  }
  if (code === "23514" && action === "release") {
    return normalizedError(409, "release_blocked", "USDT release is blocked by the current deal state.");
  }
  if (code === "23514" && action === "assign" && message.includes("merchant")) {
    return normalizedError(
      422,
      "business_rule_violation",
      "Merchant or payment method is not eligible for assignment.",
    );
  }
  if (code === "23514")
    return normalizedError(409, "invalid_transition", "The deal is not in a state that allows this action.");
  if (code === "23503") return normalizedError(422, "business_rule_violation", "A referenced resource is invalid.");
  return normalizedError(500, "internal_error", "Admin operation failed.");
}

function allowedHosts(envName: "PAYOUT_PROOF_ALLOWED_HOSTS" | "SUPPORT_EVIDENCE_ALLOWED_HOSTS") {
  const hosts = (process.env[envName] ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  try {
    const hostname = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname.toLowerCase();
    if (hostname) hosts.push(hostname);
  } catch {
    // Missing Supabase configuration is handled by the service-role client.
  }
  return new Set(hosts);
}

function safeUrl(url: string | null, hosts: Set<string>) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      hosts.has(parsed.hostname.toLowerCase())
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function decimalUnits(value: string, scale: number) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > scale) return null;
  return BigInt(whole ?? "0") * BigInt(10 ** scale) + BigInt(fraction.padEnd(scale, "0") || "0");
}

function subtractDecimal(left: string, right: string, scale = 8) {
  const leftUnits = decimalUnits(left, scale);
  const rightUnits = decimalUnits(right, scale);
  if (leftUnits === null || rightUnits === null || rightUnits > leftUnits) return null;
  const result = (leftUnits - rightUnits).toString().padStart(scale + 1, "0");
  return `${result.slice(0, -scale)}.${result.slice(-scale)}`;
}

function normalizeSupport(row: SupportRow) {
  const evidenceHosts = allowedHosts("SUPPORT_EVIDENCE_ALLOWED_HOSTS");
  return {
    id: row.id,
    dealId: row.deal_id,
    openedByType: row.opened_by_type,
    reason: row.reason,
    comment: row.comment,
    status: row.status,
    resolution: row.resolution,
    evidenceUrls: Array.isArray(row.evidence_urls)
      ? row.evidence_urls
          .filter((value): value is string => typeof value === "string")
          .map((value) => safeUrl(value, evidenceHosts))
          .filter((value): value is string => value !== null)
      : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
  };
}

function normalizePart(row: PartRow) {
  return {
    id: row.id,
    sequenceNo: row.sequence_no,
    amountRub: String(row.amount_rub),
    methodType: row.method_type,
    bankName: row.bank_name,
    sentAt: row.sent_at,
    proofReference: row.proof_reference,
    proofUrl: safeUrl(row.proof_url, allowedHosts("PAYOUT_PROOF_ALLOWED_HOSTS")),
    proofStatus: row.proof_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isPlanValid(plan: PlanRow | null, parts: PartRow[]) {
  if (!plan || plan.parts_count < 1 || plan.parts_count > 3 || parts.length !== plan.parts_count) return false;
  const sequences = parts.map((part) => part.sequence_no).sort((a, b) => a - b);
  if (sequences.some((sequence, index) => sequence !== index + 1)) return false;
  const expected = decimalUnits(String(plan.total_rub_amount), 2);
  const actual = parts.reduce<bigint | null>((sum, part) => {
    const amount = decimalUnits(String(part.amount_rub), 2);
    return sum === null || amount === null ? null : sum + amount;
  }, BigInt(0));
  if (expected === null || actual !== expected) return false;
  if (plan.status === "fully_sent") {
    return parts.every(
      (part) =>
        part.sent_at !== null &&
        ((part.proof_reference !== null && part.proof_reference.trim() !== "") ||
          (part.proof_url !== null && part.proof_url.trim() !== "")),
    );
  }
  return true;
}

function normalizePlan(plan: PlanRow | null, parts: PartRow[]) {
  if (!plan) return null;
  return {
    id: plan.id,
    partsCount: plan.parts_count,
    totalRubAmount: String(plan.total_rub_amount),
    status: plan.status,
    createdAt: plan.created_at,
    updatedAt: plan.updated_at,
    lockedAt: plan.locked_at,
    completedAt: plan.completed_at,
    parts: parts.map(normalizePart),
  };
}

function baseDeal(row: DealRow) {
  return {
    id: row.id,
    status: row.status,
    rubAmount: String(row.rub_amount),
    usdtAmount: String(row.usdt_amount),
    network: row.network,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    merchantAcceptedAt: row.merchant_accepted_at,
    clientConfirmedRubAt: row.client_confirmed_rub_at,
    releaseReadyAt: row.usdt_release_ready_at,
    accessMode: row.metadata?.access_mode === "guest" ? ("guest" as const) : ("registered" as const),
    ...calculateAdminSla(row.status, row.payout_due_at),
  };
}

async function getDeal(supabase: SupabaseClient, dealId: string): Promise<ApiResult<DealRow>> {
  if (!isUuid(dealId)) return normalizedError(400, "invalid_request", "Deal id must be a UUID.");
  const { data, error } = await supabase.from("deals").select(dealSelect).eq("id", dealId).maybeSingle<DealRow>();
  if (error) return mapDatabaseError(error);
  if (!data) return normalizedError(404, "not_found", "Deal not found.");
  return { ok: true as const, value: data };
}

export function createAdminSupabaseClient() {
  return createSupabaseServiceRoleClient();
}

export async function listAdminDeals(supabase: SupabaseClient, filters: AdminDealFilters) {
  let supportDealIds: string[] | null = null;
  if (filters.supportOpen !== undefined) {
    const { data: blockingCases, error: blockingError } = await supabase
      .from("deal_support_cases")
      .select("deal_id")
      .in("status", ["open", "in_review"]);
    if (blockingError) return mapDatabaseError(blockingError);
    supportDealIds = [
      ...new Set((blockingCases ?? []).map((item) => item.deal_id).filter((id): id is string => isUuid(id))),
    ];
    if (filters.supportOpen && supportDealIds.length === 0) {
      return { ok: true as const, value: { deals: [], nextCursor: null } };
    }
  }

  let query = supabase
    .from("deals")
    .select(dealSelect)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.merchantAssigned === true) query = query.not("merchant_id", "is", null);
  if (filters.merchantAssigned === false) query = query.is("merchant_id", null);
  if (filters.createdFrom) query = query.gte("created_at", filters.createdFrom);
  if (filters.createdTo) query = query.lte("created_at", filters.createdTo);
  if (supportDealIds && filters.supportOpen) query = query.in("id", supportDealIds);
  if (supportDealIds && !filters.supportOpen && supportDealIds.length > 0) {
    query = query.not("id", "in", `(${supportDealIds.join(",")})`);
  }
  const now = new Date().toISOString();
  const inactiveSlaStatuses = "(rub_sent,usdt_release_pending,completed,cancelled,expired)";
  if (filters.overdue === true) {
    query = query.lt("payout_due_at", now).not("status", "in", inactiveSlaStatuses);
  }
  if (filters.overdue === false) {
    query = query.or(`payout_due_at.is.null,payout_due_at.gte.${now},status.in.${inactiveSlaStatuses}`);
  }
  if (filters.cursor) {
    query = query.or(
      `created_at.lt.${filters.cursor.createdAt},and(created_at.eq.${filters.cursor.createdAt},id.lt.${filters.cursor.id})`,
    );
  }
  const fetchLimit = filters.limit + 1;
  const { data, error } = await query.limit(fetchLimit).returns<DealRow[]>();
  if (error) return mapDatabaseError(error);

  const rows = data ?? [];
  const dealIds = rows.map((row) => row.id);
  if (dealIds.length === 0) return { ok: true as const, value: { deals: [], nextCursor: null } };

  const [paymentsResult, plansResult, partsResult, supportResult, profilesResult] = await Promise.all([
    supabase.from("payment_details").select(paymentSelect).in("deal_id", dealIds).returns<PaymentRow[]>(),
    supabase.from("deal_payout_plans").select(planSelect).in("deal_id", dealIds).returns<PlanRow[]>(),
    supabase.from("deal_payout_parts").select(partSelect).in("deal_id", dealIds).returns<PartRow[]>(),
    supabase.from("deal_support_cases").select(supportSelect).in("deal_id", dealIds).returns<SupportRow[]>(),
    supabase
      .from("profiles")
      .select("id, display_name, status")
      .in(
        "id",
        rows.map((row) => row.merchant_id).filter((id): id is string => id !== null),
      )
      .returns<ProfileRow[]>(),
  ]);
  for (const result of [paymentsResult, plansResult, partsResult, supportResult, profilesResult]) {
    if (result.error) return mapDatabaseError(result.error);
  }

  const plans = new Map((plansResult.data ?? []).map((plan) => [plan.deal_id, plan]));
  const parts = partsResult.data ?? [];
  const supports = supportResult.data ?? [];
  const payments = new Map((paymentsResult.data ?? []).map((payment) => [payment.deal_id, payment]));
  const profiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));

  const page = rows.slice(0, filters.limit);
  const deals = page.map((row) => {
    const plan = plans.get(row.id) ?? null;
    const dealParts = parts.filter((part) => part.deal_id === row.id);
    const openSupport = supports.find((item) => item.deal_id === row.id && ["open", "in_review"].includes(item.status));
    const payment = payments.get(row.id);
    const merchant = row.merchant_id ? profiles.get(row.merchant_id) : undefined;
    return {
      ...baseDeal(row),
      paymentMethod: payment ? { methodType: payment.method_type, bankName: payment.bank_name } : null,
      merchant: row.merchant_id
        ? { id: row.merchant_id, displayAlias: merchant?.display_name ?? null, status: merchant?.status ?? null }
        : null,
      merchantAssignedAt: row.merchant_assigned_at,
      payoutPlanStatus: plan?.status ?? null,
      sentPartsCount: dealParts.filter((part) => part.sent_at !== null).length,
      totalPartsCount: plan?.parts_count ?? 0,
      supportStatus: openSupport?.status ?? null,
    };
  });
  const last = page.at(-1);
  return {
    ok: true as const,
    value: {
      deals,
      nextCursor:
        rows.length > filters.limit && last ? encodeAdminCursor({ createdAt: last.created_at, id: last.id }) : null,
    },
  };
}

export async function readAdminDeal(supabase: SupabaseClient, dealId: string) {
  const dealResult = await getDeal(supabase, dealId);
  if (!dealResult.ok) return dealResult;
  const deal = dealResult.value;
  const [
    paymentResult,
    planResult,
    partsResult,
    supportResult,
    snapshotResult,
    eventsResult,
    auditsResult,
    profileResult,
    merchantProfileResult,
    merchantWalletsResult,
    methodResult,
  ] = await Promise.all([
    supabase.from("payment_details").select(paymentSelect).eq("deal_id", dealId).maybeSingle<PaymentRow>(),
    supabase.from("deal_payout_plans").select(planSelect).eq("deal_id", dealId).maybeSingle<PlanRow>(),
    supabase
      .from("deal_payout_parts")
      .select(partSelect)
      .eq("deal_id", dealId)
      .order("sequence_no")
      .returns<PartRow[]>(),
    supabase
      .from("deal_support_cases")
      .select(supportSelect)
      .eq("deal_id", dealId)
      .order("created_at")
      .returns<SupportRow[]>(),
    supabase.from("deal_pricing_snapshots").select(snapshotSelect).eq("deal_id", dealId).maybeSingle<SnapshotRow>(),
    supabase
      .from("deal_events")
      .select("id, actor, event_type, previous_status, new_status, created_at")
      .eq("deal_id", dealId)
      .order("created_at")
      .returns<EventRow[]>(),
    supabase
      .from("audit_logs")
      .select("id, actor_type, action, entity_type, created_at")
      .eq("deal_id", dealId)
      .order("created_at")
      .returns<AuditRow[]>(),
    deal.merchant_id
      ? supabase
          .from("profiles")
          .select("id, display_name, status")
          .eq("id", deal.merchant_id)
          .maybeSingle<ProfileRow>()
      : Promise.resolve({ data: null, error: null }),
    deal.merchant_id
      ? supabase
          .from("merchant_profiles")
          .select("merchant_id, public_code, status, reserve_rub, daily_limit_rub, available_rub")
          .eq("merchant_id", deal.merchant_id)
          .maybeSingle<MerchantProfileRow>()
      : Promise.resolve({ data: null, error: null }),
    deal.merchant_id
      ? supabase
          .from("merchant_release_wallets")
          .select("merchant_id, network, address, is_active, verification_status, verified_at, source")
          .eq("merchant_id", deal.merchant_id)
          .returns<MerchantReleaseWalletRow[]>()
      : Promise.resolve({ data: [] as MerchantReleaseWalletRow[], error: null }),
    deal.payment_method_id
      ? supabase
          .from("merchant_methods")
          .select(
            "id, merchant_id, method_type, bank_name, display_name, is_active, min_rub, max_rub, daily_limit_rub, available_rub",
          )
          .eq("id", deal.payment_method_id)
          .maybeSingle<MethodRow>()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const result of [
    paymentResult,
    planResult,
    partsResult,
    supportResult,
    snapshotResult,
    eventsResult,
    auditsResult,
    profileResult,
    merchantProfileResult,
    merchantWalletsResult,
    methodResult,
  ]) {
    if (result.error) return mapDatabaseError(result.error);
  }

  const plan = planResult.data ?? null;
  const parts = partsResult.data ?? [];
  const supports = supportResult.data ?? [];
  const hasBlockingSupport = supports.some((item) => ["open", "in_review"].includes(item.status));
  const hasAdminOverride = Boolean(deal.metadata?.rub_receipt_admin_override);
  const walletSnapshot =
    deal.usdt_release_wallet_id &&
    deal.usdt_release_wallet_address &&
    deal.usdt_release_wallet_source === "merchant_profile" &&
    deal.usdt_release_wallet_verified_at &&
    deal.usdt_release_network
      ? {
          network: deal.usdt_release_network as "TRC20" | "ERC20" | "BEP20",
          address: deal.usdt_release_wallet_address,
          status: "verified" as const,
          source: "merchant_profile" as const,
          verifiedAt: deal.usdt_release_wallet_verified_at,
        }
      : null;
  const walletSelection =
    walletSnapshot || !deal.merchant_id
      ? { wallet: walletSnapshot, state: walletSnapshot ? ("ready" as const) : ("missing" as const) }
      : selectCanonicalMerchantReleaseWallet(
          (merchantWalletsResult.data ?? []).map((wallet) => ({
            merchantId: wallet.merchant_id,
            network: wallet.network,
            address: wallet.address,
            isActive: wallet.is_active,
            verificationStatus: wallet.verification_status,
            verifiedAt: wallet.verified_at,
            source: wallet.source,
          })),
          deal.merchant_id,
          deal.network as "TRC20" | "ERC20" | "BEP20",
        );
  const readiness = calculateReleaseReadiness({
    status: deal.status,
    clientConfirmedRubAt: deal.client_confirmed_rub_at,
    hasAdminOverride,
    merchantId: deal.merchant_id,
    merchantAcceptedAt: deal.merchant_accepted_at,
    payoutPlanStatus: plan?.status ?? null,
    payoutPlanValid: isPlanValid(plan, parts),
    hasBlockingSupport,
    canonicalPayoutAmount: deal.merchant_usdt_payout_amount === null ? null : String(deal.merchant_usdt_payout_amount),
    clientUsdtAmount: String(deal.usdt_amount),
    releasedAt: deal.usdt_released_at,
    releaseTxHash: deal.usdt_release_tx_hash,
    merchantWalletState: walletSelection.state,
  });
  const timeline = [
    ...(eventsResult.data ?? []).map((event) => ({
      id: event.id,
      kind: "event" as const,
      actorType: event.actor,
      type: event.event_type,
      previousStatus: event.previous_status,
      newStatus: event.new_status,
      createdAt: event.created_at,
    })),
    ...(auditsResult.data ?? []).map((audit) => ({
      id: audit.id,
      kind: "audit" as const,
      actorType: audit.actor_type,
      type: audit.action,
      entityType: audit.entity_type,
      createdAt: audit.created_at,
    })),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const snapshot = snapshotResult.data;
  const payment = paymentResult.data;
  const profile = profileResult.data;
  const merchantProfile = merchantProfileResult.data;
  const method = methodResult.data;

  return {
    ok: true as const,
    value: {
      deal: {
        ...baseDeal(deal),
        rate: String(deal.rate),
        expiresAt: deal.expires_at,
        completedAt: deal.completed_at,
        clientReportedUsdtAt: deal.client_reported_usdt_at,
        usdtReceivedAt: deal.usdt_received_at,
        merchantAssignedAt: deal.merchant_assigned_at,
        payoutStartedAt: deal.payout_started_at,
        fiatMarkedSentAt: deal.fiat_marked_sent_at,
        rubSentAt: deal.rub_sent_at,
        merchantConfirmedUsdtAt: deal.merchant_confirmed_usdt_at,
        supportOpenedAt: deal.support_opened_at,
        cancelledAt: deal.cancelled_at,
        paymentMethod: payment
          ? { methodType: payment.method_type, bankName: payment.bank_name, maskedRecipient: payment.masked_recipient }
          : null,
      },
      pricing: snapshot
        ? {
            pricingVersion: snapshot.pricing_version,
            pricingSource: snapshot.pricing_source,
            rapiraRate: String(snapshot.rapira_rate),
            rapiraRateFetchedAt: snapshot.rapira_rate_fetched_at,
            economyPercent: String(snapshot.economy_percent),
            rivantPercent: String(snapshot.rivant_percent),
            merchantPercent: String(snapshot.merchant_percent),
            clientBonusPercent: String(snapshot.client_bonus_percent),
            clientRate: String(snapshot.client_rate),
            rubAmount: String(snapshot.rub_amount),
            usdtAmount: String(snapshot.usdt_amount),
            rivantUsdtAmount: String(snapshot.rivant_usdt_amount),
            merchantUsdtPayoutAmount: String(snapshot.merchant_usdt_payout_amount),
            quoteCreatedAt: snapshot.quote_created_at,
            quoteExpiresAt: snapshot.quote_expires_at,
          }
        : null,
      merchant: deal.merchant_id
        ? {
            id: deal.merchant_id,
            publicCode: merchantProfile?.public_code ?? null,
            displayAlias: profile?.display_name ?? null,
            profileStatus: profile?.status ?? null,
            merchantStatus: merchantProfile?.status ?? null,
            acceptedAt: deal.merchant_accepted_at,
            ...calculateAdminSla(deal.status, deal.payout_due_at),
            paymentMethod: method
              ? {
                  id: method.id,
                  methodType: method.method_type,
                  bankName: method.bank_name,
                  displayName: method.display_name,
                }
              : null,
          }
        : null,
      merchantReleaseWallet: walletSelection.wallet,
      payoutPlan: normalizePlan(plan, parts),
      supportCases: supports.map(normalizeSupport),
      release: {
        ...readiness,
        canonicalMerchantPayoutAmount:
          deal.merchant_usdt_payout_amount === null ? null : String(deal.merchant_usdt_payout_amount),
        rivantRetainedAmount:
          deal.merchant_usdt_payout_amount === null
            ? null
            : subtractDecimal(String(deal.usdt_amount), String(deal.merchant_usdt_payout_amount)),
        network: deal.usdt_release_network,
        txHash: deal.usdt_release_tx_hash,
        releasedAmount: deal.usdt_release_amount === null ? null : String(deal.usdt_release_amount),
        releasedAt: deal.usdt_released_at,
        adminReceiptOverride: hasAdminOverride,
      },
      timeline,
    },
  };
}

async function runMutation(
  supabase: SupabaseClient,
  rpcName: string,
  args: Record<string, unknown>,
  dealId: string,
  action?: "release" | "assign",
) {
  const existing = await getDeal(supabase, dealId);
  if (!existing.ok) return existing;
  const { error } = await supabase.rpc(rpcName, args);
  if (error) return mapDatabaseError(error, action);
  return readAdminDeal(supabase, dealId);
}

export function confirmAdminUsdt(
  supabase: SupabaseClient,
  dealId: string,
  actorId: string,
  requestId: string,
  input: ConfirmUsdtInput,
) {
  return runMutation(
    supabase,
    adminRpcNames.confirmUsdt,
    buildConfirmUsdtRpcArgs(dealId, actorId, requestId, input),
    dealId,
  );
}

export function assignAdminMerchant(
  supabase: SupabaseClient,
  dealId: string,
  actorId: string,
  requestId: string,
  input: AssignMerchantInput,
) {
  return runMutation(
    supabase,
    adminRpcNames.assignMerchant,
    buildAssignRpcArgs(dealId, actorId, requestId, input),
    dealId,
    "assign",
  );
}

export function resolveAdminSupport(
  supabase: SupabaseClient,
  dealId: string,
  actorId: string,
  requestId: string,
  input: ResolveSupportInput,
) {
  return runMutation(
    supabase,
    adminRpcNames.resolveSupport,
    buildResolveSupportRpcArgs(dealId, actorId, requestId, input),
    dealId,
  );
}

export function releaseAdminUsdt(
  supabase: SupabaseClient,
  dealId: string,
  actorId: string,
  requestId: string,
  input: ReleaseUsdtInput,
) {
  return runMutation(
    supabase,
    adminRpcNames.releaseUsdt,
    buildReleaseUsdtRpcArgs(dealId, actorId, requestId, input),
    dealId,
    "release",
  );
}

export async function listSupportCases(supabase: SupabaseClient, filters: SupportCaseFilters) {
  let query = supabase.from("deal_support_cases").select(supportSelect).order("created_at", { ascending: false });
  if (filters.status) query = query.eq("status", filters.status);
  const { data, error } = await query.limit(filters.limit).returns<SupportRow[]>();
  if (error) return mapDatabaseError(error);
  const cases = data ?? [];
  const dealIds = [...new Set(cases.map((item) => item.deal_id))];
  const dealsResult = dealIds.length
    ? await supabase.from("deals").select(dealSelect).in("id", dealIds).returns<DealRow[]>()
    : { data: [] as DealRow[], error: null };
  if (dealsResult.error) return mapDatabaseError(dealsResult.error);
  const deals = new Map((dealsResult.data ?? []).map((deal) => [deal.id, deal]));
  return {
    ok: true as const,
    value: cases.map((item) => ({
      ...normalizeSupport(item),
      deal: deals.has(item.deal_id) ? baseDeal(deals.get(item.deal_id)!) : null,
    })),
  };
}

export async function readSupportCase(supabase: SupabaseClient, caseId: string) {
  if (!isUuid(caseId)) return normalizedError(400, "invalid_request", "Support case id must be a UUID.");
  const { data, error } = await supabase
    .from("deal_support_cases")
    .select(supportSelect)
    .eq("id", caseId)
    .maybeSingle<SupportRow>();
  if (error) return mapDatabaseError(error);
  if (!data) return normalizedError(404, "not_found", "Support case not found.");
  const deal = await readAdminDeal(supabase, data.deal_id);
  if (!deal.ok) return deal;
  return {
    ok: true as const,
    value: {
      case: normalizeSupport(data),
      deal: deal.value.deal,
      merchant: deal.value.merchant,
      payoutPlan: deal.value.payoutPlan,
      release: {
        canReleaseUsdt: deal.value.release.canReleaseUsdt,
        releaseBlockingReasons: deal.value.release.releaseBlockingReasons,
        network: deal.value.release.network,
        txHash: deal.value.release.txHash,
        releasedAt: deal.value.release.releasedAt,
      },
      timeline: deal.value.timeline,
    },
  };
}

export async function reviewSupportCase(
  supabase: SupabaseClient,
  dealId: string,
  caseId: string,
  actorId: string,
  requestId: string,
) {
  if (!isUuid(dealId) || !isUuid(caseId))
    return normalizedError(400, "invalid_request", "Deal and case ids must be UUIDs.");
  const { error } = await supabase.rpc(adminRpcNames.reviewSupport, {
    p_deal_id: dealId,
    p_case_id: caseId,
    p_actor_id: actorId,
    p_request_id: requestId,
  });
  if (error) return mapDatabaseError(error);
  return readSupportCase(supabase, caseId);
}

export async function resolveSupportAsRole(
  supabase: SupabaseClient,
  dealId: string,
  actorId: string,
  requestId: string,
  input: ResolveSupportInput,
) {
  const { error } = await supabase.rpc(
    adminRpcNames.resolveSupport,
    buildResolveSupportRpcArgs(dealId, actorId, requestId, input),
  );
  if (error) return mapDatabaseError(error);
  return readSupportCase(supabase, input.supportCaseId);
}

export async function listAssignableMerchants(supabase: SupabaseClient) {
  const [profilesResult, merchantProfilesResult, methodsResult, dealsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, display_name, status")
      .eq("role", "merchant")
      .eq("status", "active")
      .returns<ProfileRow[]>(),
    supabase
      .from("merchant_profiles")
      .select("merchant_id, public_code, status, reserve_rub, daily_limit_rub, available_rub")
      .eq("status", "active")
      .returns<MerchantProfileRow[]>(),
    supabase
      .from("merchant_methods")
      .select(
        "id, merchant_id, method_type, bank_name, display_name, is_active, min_rub, max_rub, daily_limit_rub, available_rub",
      )
      .eq("is_active", true)
      .returns<MethodRow[]>(),
    supabase.from("deals").select("id, merchant_id, status, payout_due_at").not("merchant_id", "is", null),
  ]);
  for (const result of [profilesResult, merchantProfilesResult, methodsResult, dealsResult]) {
    if (result.error) return mapDatabaseError(result.error);
  }
  const profiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
  const methods = methodsResult.data ?? [];
  const deals = (dealsResult.data ?? []) as Array<{
    merchant_id: string;
    status: string;
    payout_due_at: string | null;
  }>;
  return {
    ok: true as const,
    value: (merchantProfilesResult.data ?? [])
      .filter((merchant) => profiles.has(merchant.merchant_id))
      .map((merchant) => {
        const merchantDeals = deals.filter((deal) => deal.merchant_id === merchant.merchant_id);
        return {
          id: merchant.merchant_id,
          publicCode: merchant.public_code,
          displayAlias: profiles.get(merchant.merchant_id)?.display_name ?? null,
          status: merchant.status,
          methods: methods
            .filter((method) => method.merchant_id === merchant.merchant_id)
            .map((method) => ({
              id: method.id,
              methodType: method.method_type,
              bankName: method.bank_name,
              displayName: method.display_name,
              minRub: String(method.min_rub),
              maxRub: String(method.max_rub),
              dailyLimitRub: method.daily_limit_rub === null ? null : String(method.daily_limit_rub),
              availableRub: method.available_rub === null ? null : String(method.available_rub),
            })),
          activeDealsCount: merchantDeals.filter((deal) => !["completed", "cancelled", "expired"].includes(deal.status))
            .length,
          overdueDealsCount: merchantDeals.filter(
            (deal) => calculateAdminSla(deal.status, deal.payout_due_at).isPayoutOverdue,
          ).length,
          limits: {
            reserveRub: String(merchant.reserve_rub),
            dailyLimitRub: merchant.daily_limit_rub === null ? null : String(merchant.daily_limit_rub),
            availableRub: merchant.available_rub === null ? null : String(merchant.available_rub),
          },
        };
      }),
  };
}
