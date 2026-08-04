import type { DealLifecycleStatus, DealPayoutPlanStatus, DealPayoutProofStatus, UsdtNetwork } from "@/lib/types";

export type MerchantPaymentDetails = {
  methodType: "bank" | "sbp" | "card";
  bankName: string | null;
  maskedRecipient: string;
  recipientName: string | null;
  recipientAccount: string | null;
  recipientPhone: string | null;
};

export type MerchantPayoutPart = {
  id: string;
  sequenceNo: number;
  amountRub: string;
  methodType: string;
  bankName: string | null;
  proofUrl: string | null;
  proofReference: string | null;
  proofStatus: DealPayoutProofStatus;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MerchantPayoutPlan = {
  id: string;
  partsCount: number;
  totalRubAmount: string;
  status: DealPayoutPlanStatus;
  createdAt: string;
  updatedAt: string;
  lockedAt: string | null;
  completedAt: string | null;
  parts: MerchantPayoutPart[];
};

export type MerchantApiDeal = {
  id: string;
  status: DealLifecycleStatus;
  rubAmount: string;
  /** Safe read-model field. The UI never derives or submits this value. */
  merchantUsdtPayoutAmount?: string | null;
  network: UsdtNetwork;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  merchantAssignedAt: string | null;
  merchantAcceptedAt: string | null;
  payoutStartedAt: string | null;
  payoutDueAt: string | null;
  fiatMarkedSentAt: string | null;
  rubSentAt: string | null;
  merchantConfirmedUsdtAt: string | null;
  isPayoutOverdue: boolean;
  remainingSeconds: number | null;
  release: {
    txHash: string | null;
    network: string | null;
    amount: string | null;
    releasedAt: string | null;
  };
  paymentDetails?: MerchantPaymentDetails | null;
  payoutPlan?: MerchantPayoutPlan | null;
};

type MerchantErrorPayload = { code?: string; message?: string };

export class MerchantUiApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "MerchantUiApiError";
  }
}

async function readPayload(response: Response) {
  return (await response.json().catch(() => ({}))) as {
    deal?: MerchantApiDeal;
    deals?: MerchantApiDeal[];
    error?: MerchantErrorPayload | string;
  };
}

function throwApiError(response: Response, error?: MerchantErrorPayload | string): never {
  if (typeof error === "string") throw new MerchantUiApiError(response.status, "request_failed", error);
  throw new MerchantUiApiError(
    response.status,
    error?.code ?? "request_failed",
    error?.message ?? `Merchant API failed with status ${response.status}.`,
  );
}

export function merchantUiErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof MerchantUiApiError)) return fallback;
  if (error.status === 401) return "Сессия исполнителя истекла. Войдите в закрытую beta снова.";
  if (error.status === 403) return "У вас нет доступа к этой заявке.";
  if (error.status === 404) return "Заявка не найдена.";
  if (error.status === 409) return "Состояние заявки уже изменилось. Обновите данные.";
  if (error.status === 422) return error.message || "Действие нарушает правила сделки.";
  return fallback;
}

export async function listMerchantUiDeals(signal?: AbortSignal) {
  const response = await fetch("/api/merchant/deals", {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = await readPayload(response);
  if (!response.ok || !payload.deals) throwApiError(response, payload.error);
  return payload.deals;
}

export async function readMerchantUiDeal(dealId: string, signal?: AbortSignal) {
  const response = await fetch(`/api/merchant/deals/${encodeURIComponent(dealId)}`, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = await readPayload(response);
  if (!response.ok || !payload.deal) throwApiError(response, payload.error);
  return payload.deal;
}

type MerchantMutationAction =
  | "accept"
  | "payout-plan/lock"
  | "start-payout"
  | "mark-fiat-sent"
  | "confirm-usdt";

export async function mutateMerchantUiDeal(dealId: string, action: MerchantMutationAction, requestId: string) {
  const response = await fetch(`/api/merchant/deals/${encodeURIComponent(dealId)}/${action}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "idempotency-key": requestId },
  });
  const payload = await readPayload(response);
  if (!response.ok || !payload.deal) throwApiError(response, payload.error);
  return payload.deal;
}

export async function createMerchantUiPayoutPlan(
  dealId: string,
  requestId: string,
  parts: Array<{ sequenceNo: number; amountRub: string; methodType: "bank" | "sbp" | "card"; bankName?: string }>,
) {
  const response = await fetch(`/api/merchant/deals/${encodeURIComponent(dealId)}/payout-plan`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "idempotency-key": requestId },
    body: JSON.stringify({ parts }),
  });
  const payload = await readPayload(response);
  if (!response.ok || !payload.deal) throwApiError(response, payload.error);
  return payload.deal;
}

export async function markMerchantUiPartSent(
  dealId: string,
  partId: string,
  requestId: string,
  proofReference: string,
) {
  const response = await fetch(
    `/api/merchant/deals/${encodeURIComponent(dealId)}/payout-parts/${encodeURIComponent(partId)}/mark-sent`,
    {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "idempotency-key": requestId },
      body: JSON.stringify({ proofReference }),
    },
  );
  const payload = await readPayload(response);
  if (!response.ok || !payload.deal) throwApiError(response, payload.error);
  return payload.deal;
}
