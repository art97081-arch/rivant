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

type GuestStatusEnvelope = { enabled?: boolean };

export type ClientPricingPreview = {
  rate: string;
  usdtAmount: string;
  quoteCreatedAt: string;
  quoteExpiresAt: string;
};

export type ClientDealListItem = {
  id: string;
  publicId: string;
  status: DealLifecycleStatus;
  rubAmount: number;
  usdtAmount: number;
  network: UsdtNetwork;
  createdAt: string;
  paymentMethod: {
    methodType: "bank" | "sbp" | "card";
    bankName: string | null;
    maskedRecipient: string;
  } | null;
};

export type ClientAccountReadModel = {
  displayName: string | null;
  accountStatus: "pending_mfa" | "pending_activation" | "active" | "suspended";
  profileStatus: string;
  primaryAuthMethod: "telegram" | "email" | "phone";
  authMethods: Array<{
    provider: "telegram" | "email" | "phone";
    created_at: string;
    last_login_at: string;
  }>;
  mfaEnabled: boolean;
  securityState: "protected" | "action_required" | "suspended";
};

type PricingPreviewEnvelope = {
  quote?: ClientPricingPreview;
  error?: string;
};

type ActiveGuestDealEnvelope = {
  activeDeal?: { id: string; path: string; status: DealLifecycleStatus } | null;
  error?: string;
};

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

export async function readPricingPreview(rubAmount: string, signal?: AbortSignal) {
  const response = await fetch("/api/pricing/preview", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rubAmount }),
    signal,
  });
  const payload = (await response.json().catch(() => ({}))) as PricingPreviewEnvelope;
  if (!response.ok || !payload.quote) {
    throw new ClientApiError(response.status, payload.error ?? "Pricing preview is unavailable.");
  }
  return payload.quote;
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

export async function readGuestDealStatus() {
  const response = await fetch("/api/guest/status", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) return false;
  const payload = (await response.json().catch(() => ({}))) as GuestStatusEnvelope;
  return payload.enabled === true;
}

export async function readClientAccessStatus() {
  const response = await fetch("/api/client/access", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) return false;
  const payload = (await response.json().catch(() => ({}))) as { authenticated?: boolean };
  return payload.authenticated === true;
}

export async function readClientDeals(offset = 0, limit = 20, signal?: AbortSignal) {
  const response = await fetch(`/api/client/deals?offset=${offset}&limit=${limit}`, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = (await response.json().catch(() => ({}))) as {
    deals?: ClientDealListItem[];
    nextOffset?: number | null;
    error?: string;
  };
  if (!response.ok || !Array.isArray(payload.deals)) {
    throw new ClientApiError(response.status, payload.error ?? "Client deals are unavailable.");
  }
  return { deals: payload.deals, nextOffset: payload.nextOffset ?? null };
}

export async function readClientAccount(signal?: AbortSignal) {
  const response = await fetch("/api/client/account", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = (await response.json().catch(() => ({}))) as {
    account?: ClientAccountReadModel;
    error?: string;
  };
  if (!response.ok || !payload.account) {
    throw new ClientApiError(response.status, payload.error ?? "Client account is unavailable.");
  }
  return payload.account;
}

export async function readClientAmlChecks(signal?: AbortSignal) {
  const response = await fetch("/api/client/aml", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = (await response.json().catch(() => ({}))) as { checks?: unknown[]; error?: string };
  if (!response.ok || !Array.isArray(payload.checks)) {
    throw new ClientApiError(response.status, payload.error ?? "AML data is unavailable.");
  }
  return payload.checks;
}

export async function readActiveGuestDeal(signal?: AbortSignal) {
  const response = await fetch("/api/guest/deals/active", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = (await response.json().catch(() => ({}))) as ActiveGuestDealEnvelope;
  if (!response.ok) throw new ClientApiError(response.status, payload.error ?? "Failed to restore guest deal.");
  return payload.activeDeal ?? null;
}

export async function ensureGuestDealSession(signal?: AbortSignal) {
  const response = await fetch("/api/guest/session", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = (await response.json().catch(() => ({}))) as { ready?: boolean; error?: string };
  if (!response.ok || payload.ready !== true) {
    throw new ClientApiError(response.status, payload.error ?? "Failed to initialize guest session.");
  }
}

export async function createGuestDeal(input: {
  rubAmount: string;
  network: UsdtNetwork;
  paymentDetails: ClientPaymentDetails;
  telegramHandle: string;
  requestId: string;
}) {
  const response = await fetch("/api/guest/deals", {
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
      telegramHandle: input.telegramHandle,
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

export async function mutateClientDeal(dealId: string, action: "report-usdt-sent" | "confirm", requestId: string) {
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
