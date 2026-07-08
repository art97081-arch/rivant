import { dealStatusByCode, type DealActor } from "@/lib/deal-status";
import type { DealEvent, DealStatus } from "@/lib/types";

type MockAuditAction =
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
  | "status_transition_blocked";

type BuildAuditInput = {
  dealId: string;
  action: MockAuditAction;
  actor: DealActor;
  fromStatus?: DealStatus;
  toStatus?: DealStatus;
  description?: string;
};

function eventTypeForAction(action: MockAuditAction, toStatus?: DealStatus): DealEvent["type"] {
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
  if (toStatus === "completed") return "deal_completed";
  if (toStatus === "cancelled") return "deal_cancelled";
  return "status_changed";
}

function titleForAction(action: MockAuditAction, toStatus?: DealStatus) {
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
  const fromLabel = fromStatus ? dealStatusByCode[fromStatus]?.adminLabel ?? fromStatus : undefined;
  const toLabel = toStatus ? dealStatusByCode[toStatus]?.adminLabel ?? toStatus : undefined;
  const fallbackDescription =
    fromLabel && toLabel
      ? `${actor} changed deal status: ${fromLabel} -> ${toLabel}.`
      : description ?? `${actor} updated deal ${dealId}.`;

  return {
    dealId,
    type: eventTypeForAction(action, toStatus),
    title: titleForAction(action, toStatus),
    description: description ?? fallbackDescription,
    actor,
  };
}
