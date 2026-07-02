import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { DealStatus, RiskFlag, Trader } from "@/lib/types";
import { mockTraders } from "@/lib/mock-data";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRub(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatUsdt(value: number) {
  return `${new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2,
  }).format(value)} USDT`;
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  }).format(new Date(value));
}

export function formatTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  }).format(new Date(value));
}

export function getTrader(traderId: string, traders: Trader[] = mockTraders): Trader {
  return traders.find((trader) => trader.id === traderId) ?? traders[0] ?? mockTraders[0]!;
}

export const statusLabels: Record<DealStatus, string> = {
  rate_locked: "Курс зафиксирован",
  waiting_for_usdt: "Ожидается USDT",
  usdt_received: "USDT получены",
  dispatching_executor: "Назначаем исполнителя",
  executor_assigned: "Исполнитель назначен",
  executor_accepted: "Исполнитель принял",
  rub_payout_in_progress: "RUB в выплате",
  rub_sent: "RUB отправлены",
  waiting_client_confirmation: "Ожидается подтверждение",
  completed: "Сделка завершена",
  dispute_opened: "Открыт спор",
  support_review: "Проверка поддержки",
  cancelled: "Сделка отменена",
  expired: "Заявка истекла",
};

export const riskLabels: Record<RiskFlag, string> = {
  sla_overdue: "Просрочен SLA",
  large_amount: "Крупная сумма",
  trader_delay: "Задержка исполнителя",
  client_dispute: "Спор клиента",
  support_review: "Проверка поддержки",
};

export function isActiveStatus(status: DealStatus) {
  return !["completed", "cancelled", "dispute_opened", "expired"].includes(status);
}

export function isRiskStatus(status: DealStatus) {
  return ["dispute_opened", "support_review"].includes(status);
}

export function minutesLeft(expiresAt: string) {
  const expiresAtTime = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiresAtTime)) return 0;

  return Math.ceil((expiresAtTime - Date.now()) / 60000);
}

export function merchantScore(trader: Trader, rubAmount = 0) {
  const limitFit = rubAmount >= trader.minLimitRub && rubAmount <= trader.maxLimitRub ? 12 : 0;
  const online = trader.isOnline ? 12 : 0;
  const verified = trader.isVerified ? 10 : 0;
  const speed = Math.max(0, 20 - trader.avgSpeedMinutes) * 1.2;
  return trader.rate * 0.35 + trader.rating * 8 + trader.successRate * 0.28 + speed + online + verified + limitFit;
}

export function formatSla(expiresAt: string) {
  const minutes = minutesLeft(expiresAt);
  if (minutes <= 0) return "SLA истек";
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} ч ${rest} мин`;
}
