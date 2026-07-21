import { dealStatusByCode } from "@/lib/deal-status";
import type { DealEvent, DealEventActor, DealLifecycleStatus } from "@/lib/types";

export type DealAuditAction =
  | "deal_created"
  | "status_changed"
  | "client_marked_usdt_sent"
  | "client_confirmed_rub_received"
  | "merchant_accepted"
  | "merchant_marked_rub_sent"
  | "merchant_uploaded_proof"
  | "dispute_opened"
  | "admin_changed_status"
  | "support_review_started"
  | "status_transition_blocked"
  | "report_usdt_sent"
  | "confirm_usdt_received"
  | "assign_executor"
  | "accept_deal"
  | "start_payout"
  | "create_payout_plan"
  | "lock_payout_plan"
  | "update_payout_part"
  | "mark_payout_part_sent"
  | "mark_fiat_sent"
  | "confirm_rub_received"
  | "open_support_case"
  | "resolve_support_case"
  | "release_usdt"
  | "confirm_usdt_received_by_executor"
  | "complete_deal";

type BuildAuditInput = {
  dealId: string;
  action: DealAuditAction;
  actor: DealEventActor;
  fromStatus?: DealLifecycleStatus;
  toStatus?: DealLifecycleStatus;
  description?: string;
};

function eventTypeForAction(action: DealAuditAction, toStatus?: DealLifecycleStatus): DealEvent["type"] {
  if (action === "deal_created") return "deal_created";
  if (action === "client_marked_usdt_sent") return "client_marked_usdt_sent";
  if (action === "client_confirmed_rub_received") return "client_confirmed_rub_received";
  if (action === "merchant_accepted") return "merchant_accepted";
  if (action === "merchant_marked_rub_sent") return "merchant_marked_rub_sent";
  if (action === "merchant_uploaded_proof") return "merchant_uploaded_proof";
  if (action === "dispute_opened") return "dispute_opened";
  if (action === "admin_changed_status") return "admin_status_changed";
  if (action === "support_review_started") return "support_review_started";
  if (action === "status_transition_blocked") return "status_transition_blocked";
  if (action === "report_usdt_sent") return "client_reported_usdt_sent";
  if (action === "confirm_usdt_received") return "admin_confirmed_usdt_received";
  if (action === "assign_executor") return "executor_assigned";
  if (action === "accept_deal") return "executor_accepted";
  if (action === "start_payout") return "executor_started_payout";
  if (action === "create_payout_plan") return "payout_plan_created";
  if (action === "lock_payout_plan") return "payout_plan_locked";
  if (action === "mark_payout_part_sent") return "payout_part_sent";
  if (action === "update_payout_part") return "payout_proof_added";
  if (action === "mark_fiat_sent") return "fiat_marked_sent";
  if (action === "confirm_rub_received") return "client_confirmed_rub_received";
  if (action === "open_support_case") return "support_requested";
  if (action === "resolve_support_case") return "support_resolved";
  if (action === "release_usdt") return "admin_released_usdt";
  if (action === "confirm_usdt_received_by_executor") return "executor_confirmed_usdt_received";
  if (action === "complete_deal") return "deal_completed";
  if (toStatus === "completed") return "deal_completed";
  if (toStatus === "cancelled") return "deal_cancelled";
  return "status_changed";
}

function titleForAction(action: DealAuditAction, toStatus?: DealLifecycleStatus) {
  if (action === "client_marked_usdt_sent") return "Клиент отметил перевод USDT";
  if (action === "client_confirmed_rub_received") return "Клиент подтвердил получение RUB";
  if (action === "merchant_accepted") return "Исполнитель принял заявку";
  if (action === "merchant_marked_rub_sent") return "Исполнитель отметил выплату RUB";
  if (action === "merchant_uploaded_proof") return "Чек загружен";
  if (action === "dispute_opened") return "Открыт спор";
  if (action === "admin_changed_status") return "Admin manual override";
  if (action === "support_review_started") return "Начата проверка поддержки";
  if (action === "status_transition_blocked") return "Переход статуса заблокирован";
  if (toStatus === "completed") return "Сделка завершена";
  if (toStatus === "cancelled") return "Сделка отменена";
  return "Статус обновлен";
}

export function buildDealAuditEvent({
  dealId,
  action,
  actor,
  fromStatus,
  toStatus,
  description,
}: BuildAuditInput): Omit<DealEvent, "id" | "createdAt"> {
  const fromLabel = fromStatus
    ? (dealStatusByCode[fromStatus as keyof typeof dealStatusByCode]?.adminLabel ?? fromStatus)
    : undefined;
  const toLabel = toStatus
    ? (dealStatusByCode[toStatus as keyof typeof dealStatusByCode]?.adminLabel ?? toStatus)
    : undefined;
  const fallbackDescription =
    fromLabel && toLabel
      ? `${actor} changed deal status: ${fromLabel} -> ${toLabel}.`
      : (description ?? `${actor} updated deal ${dealId}.`);

  return {
    dealId,
    type: eventTypeForAction(action, toStatus),
    title: titleForAction(action, toStatus),
    description: description ?? fallbackDescription,
    actor,
  };
}
