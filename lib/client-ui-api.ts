import type { DealLifecycleStatus, DealSupportReason, UsdtNetwork } from "@/lib/types";

export type ClientPaymentDetails = {
  methodType: "bank" | "sbp" | "card";
  bankName?: string;
  recipientName?: string;
  recipientAccount?: string;
  recipientPhone?: string;
};

export type ClientDealEvent = {
  id: string;
  actor: string;
  eventType: string;
  previousStatus: string | null;
  newStatus: string | null;
  payload?: { title?: unknown; description?: unknown };
  createdAt: string;
};

export type ClientPayoutPart = {
  id: string;
  sequenceNo: number;
  amountRub: number;
  methodType: string;
  bankName: string | null;
  sentAt: string | null;
};

export type ClientSupportCase = {
  id: string;
  reason: DealSupportReason;
  comment: string | null;
  status: string;
  createdAt: string;
};

export type ClientApiDeal = {
  id: string;
  clientId: string;
  status: DealLifecycleStatus;
  usdtAmount: number;
  rubAmount: number;
  rate: number;
  network: UsdtNetwork;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  payoutDueAt: string | null;
  merchantAssignedAt: string | null;
  merchantAcceptedAt: string | null;
  completedAt: string | null;
  paymentDetails?: {
    methodType: "bank" | "sbp" | "card";
    bankName: string | null;
    maskedRecipient: string;
  } | null;
  payoutParts?: ClientPayoutPart[];
  events?: ClientDealEvent[];
  supportCases?: ClientSupportCase[];
};

type DealEnvelope = { deal?: ClientApiDeal; error?: string };

export class ClientApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ClientApiError";
  }
}

async function readJson(response: Response) {
  return (await response.json().catch(() => ({}))) as DealEnvelope;
}

function ensureDeal(response: Response, payload: DealEnvelope) {
  if (!response.ok || !payload.deal?.id) {
    throw new ClientApiError(response.status, payload.error ?? `API request failed with status ${response.status}.`);
  }
  return payload.deal;
}

export function clientErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof ClientApiError)) return fallback;
  if (error.status === 401) return "Сессия закрытой beta истекла. Войдите снова.";
  if (error.status === 403) return "У вас нет доступа к этой сделке.";
  if (error.status === 404) return "Сделка не найдена.";
  if (error.status === 409) return "Состояние сделки уже изменилось. Обновите данные и попробуйте снова.";
  if (error.status === 502 && /stale|old|60 seconds/i.test(error.message)) {
    return "Котировка Rapira устарела. Попробуйте создать заявку ещё раз.";
  }
  if (error.status === 502 || /rapira|rate service/i.test(error.message)) {
    return "Котировка Rapira сейчас недоступна. Попробуйте ещё раз немного позже.";
  }
  if (error.status === 400) return error.message || "Проверьте введённые данные.";
  return fallback;
}

export async function createClientDeal(input: {
  rubAmount: string;
  network: UsdtNetwork;
  paymentDetails: ClientPaymentDetails;
  requestId: string;
}) {
  const response = await fetch("/api/deals", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      "idempotency-key": input.requestId,
    },
    body: JSON.stringify({
      rubAmount: input.rubAmount,
      network: input.network,
      paymentDetails: input.paymentDetails,
    }),
  });
  return ensureDeal(response, await readJson(response));
}

export async function readClientDeal(dealId: string, signal?: AbortSignal) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  return ensureDeal(response, await readJson(response));
}

export async function mutateClientDeal(
  dealId: string,
  action: "report-usdt-sent" | "confirm",
  requestId: string,
) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}/${action}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "idempotency-key": requestId },
  });
  return ensureDeal(response, await readJson(response));
}

export async function openClientSupportCase(
  dealId: string,
  requestId: string,
  input: { reason: DealSupportReason; comment: string },
) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}/support`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      "idempotency-key": requestId,
    },
    body: JSON.stringify({
      reason: input.reason,
      comment: input.comment,
      evidenceUrls: [],
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as DealEnvelope & { supportCaseId?: string };
  return ensureDeal(response, payload);
}
