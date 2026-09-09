import {
  parseCreateDealPayload,
  type ApiResult,
  type CreateDealInput,
  type JsonRecord,
} from "../api/client-api-contract.ts";

const TELEGRAM_HANDLE_PATTERN = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/u;

export type CreateGuestDealInput = {
  deal: CreateDealInput;
  telegramHandle: string;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeTelegramHandle(value: string) {
  const trimmed = value.trim();
  return (trimmed.startsWith("@") ? trimmed : `@${trimmed}`).toLowerCase();
}

export function parseCreateGuestDealPayload(value: unknown): ApiResult<CreateGuestDealInput> {
  if (!isRecord(value)) return { ok: false, status: 400, error: "Request body must be a JSON object." };
  const allowed = ["rubAmount", "network", "paymentDetails", "telegramHandle"];
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    return { ok: false, status: 400, error: "Guest deal payload contains unsupported fields." };
  }
  const telegramHandle = typeof value.telegramHandle === "string" ? normalizeTelegramHandle(value.telegramHandle) : "";
  if (!TELEGRAM_HANDLE_PATTERN.test(telegramHandle)) {
    return { ok: false, status: 400, error: "Укажите Telegram в формате @username." };
  }
  const deal = parseCreateDealPayload({
    rubAmount: value.rubAmount,
    network: value.network,
    paymentDetails: value.paymentDetails,
  });
  if (!deal.ok) return deal;
  return { ok: true, value: { deal: deal.value, telegramHandle } };
}
