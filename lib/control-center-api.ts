import type { DealLifecycleStatus, DealSupportCaseStatus, DealSupportReason, UsdtNetwork } from "@/lib/types";

export type ControlMerchantSummary = {
  id: string;
  publicCode: string | null;
  displayAlias: string | null;
  status?: string | null;
  profileStatus?: string | null;
  merchantStatus?: string | null;
  acceptedAt?: string | null;
  payoutDueAt?: string | null;
  isPayoutOverdue?: boolean;
  remainingSeconds?: number | null;
  overdueBySeconds?: number | null;
  paymentMethod?: { id: string; methodType: string; bankName: string | null; displayName: string } | null;
};

export type AdminDealListItem = {
  id: string;
  status: DealLifecycleStatus;
  rubAmount: string;
  usdtAmount: string;
  network: UsdtNetwork;
  createdAt: string;
  updatedAt: string;
  merchantAcceptedAt: string | null;
  clientConfirmedRubAt: string | null;
  releaseReadyAt: string | null;
  payoutDueAt: string | null;
  isPayoutOverdue: boolean;
  remainingSeconds: number | null;
  overdueBySeconds: number | null;
  paymentMethod: { methodType: string; bankName: string | null } | null;
  merchant: { id: string; displayAlias: string | null; status: string | null } | null;
  merchantAssignedAt: string | null;
  payoutPlanStatus: string | null;
  sentPartsCount: number;
  totalPartsCount: number;
  supportStatus: DealSupportCaseStatus | null;
  accessMode?: "registered" | "guest";
};

export type ControlPayoutPart = {
  id: string;
  sequenceNo: number;
  amountRub: string;
  methodType: string;
  bankName: string | null;
  sentAt: string | null;
  proofReference: string | null;
  proofUrl: string | null;
  proofStatus: string;
  createdAt: string;
  updatedAt: string;
};

export type ControlPayoutPlan = {
  id: string;
  partsCount: number;
  totalRubAmount: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  lockedAt: string | null;
  completedAt: string | null;
  parts: ControlPayoutPart[];
};

export type ControlSupportCase = {
  id: string;
  dealId: string;
  openedByType: string;
  reason: DealSupportReason;
  comment: string | null;
  status: DealSupportCaseStatus;
  resolution: string | null;
  evidenceUrls: string[];
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

export type ControlTimelineItem = {
  id: string;
  kind: "event" | "audit";
  actorType: string;
  type: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  entityType?: string;
  createdAt: string;
};

export type AdminDealDetail = {
  deal: AdminDealListItem & {
    rate: string;
    expiresAt: string | null;
    completedAt: string | null;
    clientReportedUsdtAt: string | null;
    usdtReceivedAt: string | null;
    payoutStartedAt: string | null;
    fiatMarkedSentAt: string | null;
    rubSentAt: string | null;
    merchantConfirmedUsdtAt: string | null;
    supportOpenedAt: string | null;
    cancelledAt: string | null;
    paymentMethod: { methodType: string; bankName: string | null; maskedRecipient: string } | null;
  };
  pricing: {
    pricingVersion: string;
    pricingSource: string;
    rapiraRate: string;
    rapiraRateFetchedAt: string;
    rivantPercent: string;
    clientRate: string;
    rubAmount: string;
    usdtAmount: string;
    rivantUsdtAmount: string;
    merchantUsdtPayoutAmount: string;
    quoteCreatedAt: string;
    quoteExpiresAt: string;
  } | null;
  merchant: ControlMerchantSummary | null;
  merchantReleaseWallet: {
    network: UsdtNetwork;
    address: string;
    status: "verified";
    source: "merchant_profile";
    verifiedAt: string;
  } | null;
  payoutPlan: ControlPayoutPlan | null;
  supportCases: ControlSupportCase[];
  release: {
    canReleaseUsdt: boolean;
    releaseBlockingReasons: string[];
    canonicalMerchantPayoutAmount: string | null;
    rivantRetainedAmount: string | null;
    network: string | null;
    txHash: string | null;
    releasedAmount: string | null;
    releasedAt: string | null;
    adminReceiptOverride: boolean;
  };
  timeline: ControlTimelineItem[];
};

export type AssignableMerchant = ControlMerchantSummary & {
  methods: Array<{
    id: string;
    methodType: string;
    bankName: string | null;
    displayName: string;
    minRub: string;
    maxRub: string;
    dailyLimitRub: string | null;
    availableRub: string | null;
  }>;
  activeDealsCount: number;
  overdueDealsCount: number;
  limits: { reserveRub: string; dailyLimitRub: string | null; availableRub: string | null };
};

export type SupportCaseListItem = ControlSupportCase & { deal: AdminDealListItem | null };

export type SupportCaseDetail = {
  case: ControlSupportCase;
  deal: AdminDealDetail["deal"];
  merchant: ControlMerchantSummary | null;
  payoutPlan: ControlPayoutPlan | null;
  release: {
    canReleaseUsdt: boolean;
    releaseBlockingReasons: string[];
    network: string | null;
    txHash: string | null;
    releasedAt: string | null;
  };
  timeline: ControlTimelineItem[];
};

type ApiErrorPayload = { error?: { code?: string; message?: string } | string };

export class ControlCenterApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ControlCenterApiError";
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
  });
  const payload = (await response.json().catch(() => ({}))) as T & ApiErrorPayload;
  if (!response.ok) {
    const error = payload.error;
    throw new ControlCenterApiError(
      response.status,
      typeof error === "object" ? (error.code ?? "request_failed") : "request_failed",
      typeof error === "object" ? (error.message ?? "Запрос отклонён.") : (error ?? "Запрос отклонён."),
    );
  }
  return payload;
}

function mutationInit(body: unknown, requestId: string): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": requestId },
    body: JSON.stringify(body),
  };
}

export function controlCenterErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof ControlCenterApiError)) return fallback;
  if (error.status === 401) return "Сессия закрытой beta истекла.";
  if (error.status === 403) return "У этой роли нет доступа к операции.";
  if (error.status === 404) return "Запрошенная запись не найдена.";
  if (error.status === 409) return error.message || "Состояние уже изменилось. Обновите данные.";
  return error.message || fallback;
}

export async function listAdminControlDeals(signal?: AbortSignal) {
  return requestJson<{ deals: AdminDealListItem[]; nextCursor: string | null }>("/api/admin/deals?limit=100", {
    signal,
  });
}

export async function readAdminControlDeal(dealId: string, signal?: AbortSignal) {
  return requestJson<AdminDealDetail>(`/api/admin/deals/${encodeURIComponent(dealId)}`, { signal });
}

export async function revealAdminGuestContact(dealId: string) {
  return requestJson<{ channel: "telegram"; telegramHandle: string; masked: string }>(
    `/api/internal/deals/${encodeURIComponent(dealId)}/guest-contact`,
    { method: "POST" },
  );
}

export async function listAdminControlMerchants(signal?: AbortSignal) {
  const result = await requestJson<{ merchants: AssignableMerchant[] }>("/api/admin/merchants", { signal });
  return result.merchants;
}

export function confirmAdminControlUsdt(dealId: string, reason: string, requestId: string) {
  return requestJson<AdminDealDetail>(
    `/api/admin/deals/${encodeURIComponent(dealId)}/confirm-usdt`,
    mutationInit({ source: "manual_admin", reason }, requestId),
  );
}

export function assignAdminControlMerchant(
  dealId: string,
  merchantId: string,
  paymentMethodId: string | null,
  requestId: string,
) {
  return requestJson<AdminDealDetail>(
    `/api/admin/deals/${encodeURIComponent(dealId)}/assign`,
    mutationInit({ merchantId, paymentMethodId }, requestId),
  );
}

export function resolveAdminControlSupport(
  dealId: string,
  input: {
    supportCaseId: string;
    resolution: string;
    reason: string;
    targetStatus: "rub_payout_in_progress" | "rub_sent" | "usdt_release_pending" | "cancelled";
    adminOverride: boolean;
  },
  requestId: string,
) {
  return requestJson<AdminDealDetail>(
    `/api/admin/deals/${encodeURIComponent(dealId)}/support/resolve`,
    mutationInit(input, requestId),
  );
}

export function releaseAdminControlUsdt(
  dealId: string,
  input: { txHash: string; network: UsdtNetwork; note?: string },
  requestId: string,
) {
  return requestJson<AdminDealDetail>(
    `/api/admin/deals/${encodeURIComponent(dealId)}/release-usdt`,
    mutationInit(input, requestId),
  );
}

export async function listSupportControlCases(role: "admin" | "support", signal?: AbortSignal) {
  const prefix = role === "admin" ? "/api/admin/support-cases" : "/api/support/cases";
  const result = await requestJson<{ cases: SupportCaseListItem[] }>(`${prefix}?limit=100`, { signal });
  return result.cases;
}

export function readSupportControlCase(role: "admin" | "support", caseId: string, signal?: AbortSignal) {
  const prefix = role === "admin" ? "/api/admin/support-cases" : "/api/support/cases";
  return requestJson<SupportCaseDetail>(`${prefix}/${encodeURIComponent(caseId)}`, { signal });
}

export function reviewSupportControlCase(caseId: string, dealId: string, requestId: string) {
  return requestJson<SupportCaseDetail>(
    `/api/support/cases/${encodeURIComponent(caseId)}/review`,
    mutationInit({ dealId }, requestId),
  );
}

export function resolveSupportControlCase(
  caseId: string,
  input: {
    dealId: string;
    resolution: string;
    reason: string;
    targetStatus: "rub_payout_in_progress" | "rub_sent" | "usdt_release_pending" | "cancelled";
  },
  requestId: string,
) {
  return requestJson<SupportCaseDetail>(
    `/api/support/cases/${encodeURIComponent(caseId)}/resolve`,
    mutationInit({ ...input, adminOverride: false }, requestId),
  );
}
