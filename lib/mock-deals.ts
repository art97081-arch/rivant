import { mockChatMessages, mockDeals } from "@/lib/mock-data";
import type { DealStatus } from "@/lib/types";

export { mockChatMessages, mockDeals };

export const clientDealTimeline = [
  "Создана",
  "USDT получен",
  "Исполнитель назначен",
  "RUB отправлены",
  "Завершена",
] as const;

const executorVisibleStatuses = new Set<DealStatus>([
  "usdt_received",
  "executor_assigned",
  "executor_accepted",
  "rub_payout_in_progress",
  "rub_sent",
  "waiting_client_confirmation",
  "completed",
  "dispute_opened",
  "support_review",
]);

const merchantQueueStatuses = new Set<DealStatus>([
  "usdt_received",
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
]);

export function isExecutorVisible(status: DealStatus) {
  return executorVisibleStatuses.has(status);
}

export function isMerchantQueueStatus(status: DealStatus) {
  return merchantQueueStatuses.has(status);
}
