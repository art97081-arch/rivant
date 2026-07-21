import type { CanonicalDealStatus, DealEvent, DealLifecycleActor, DealStatus } from "@/lib/types";

export type DealActor = DealEvent["actor"];

export type DealTransitionActor = DealLifecycleActor;

export const canonicalDealStatusCodes = [
  "waiting_for_usdt",
  "client_reported_usdt_sent",
  "usdt_received",
  "executor_assigned",
  "executor_accepted",
  "rub_payout_in_progress",
  "rub_sent",
  "usdt_release_pending",
  "support_review",
  "completed",
  "cancelled",
  "expired",
] as const satisfies readonly CanonicalDealStatus[];

export const legacyDealStatusMapping = {
  rate_locked: "waiting_for_usdt",
  dispatching_executor: "usdt_received",
  waiting_client_confirmation: "rub_sent",
  dispute_opened: "support_review",
  created: "waiting_for_usdt",
  trader_selected: "executor_assigned",
  waiting_for_trader_acceptance: "executor_assigned",
  waiting_for_client_transfer: "waiting_for_usdt",
  client_marked_paid: "client_reported_usdt_sent",
  trader_confirming_payment: "client_reported_usdt_sent",
  merchant_assigned: "executor_assigned",
  merchant_accepted: "executor_accepted",
} as const satisfies Record<string, CanonicalDealStatus>;

type DealTransitionV2 = {
  to: CanonicalDealStatus;
  actors: readonly DealTransitionActor[];
};

/**
 * Canonical backend transition matrix for deal-flow v2.
 * Cross-row guards (assigned merchant, payout-plan completion, open support case)
 * must additionally be checked transactionally by the backend/RPC.
 */
export const dealTransitionMatrixV2: Record<CanonicalDealStatus, readonly DealTransitionV2[]> = {
  waiting_for_usdt: [
    { to: "client_reported_usdt_sent", actors: ["client"] },
    { to: "cancelled", actors: ["client", "admin", "support"] },
    { to: "expired", actors: ["system"] },
  ],
  client_reported_usdt_sent: [
    { to: "usdt_received", actors: ["admin", "system"] },
    { to: "support_review", actors: ["admin", "support"] },
    { to: "cancelled", actors: ["admin", "support"] },
  ],
  usdt_received: [
    { to: "executor_assigned", actors: ["admin", "system"] },
    { to: "support_review", actors: ["admin", "support"] },
  ],
  executor_assigned: [
    { to: "executor_accepted", actors: ["trader"] },
    { to: "support_review", actors: ["admin", "support"] },
  ],
  executor_accepted: [
    { to: "rub_payout_in_progress", actors: ["trader"] },
    { to: "support_review", actors: ["admin", "support"] },
  ],
  rub_payout_in_progress: [
    { to: "rub_sent", actors: ["trader"] },
    { to: "support_review", actors: ["client", "admin", "support"] },
  ],
  rub_sent: [
    { to: "usdt_release_pending", actors: ["client"] },
    { to: "support_review", actors: ["client", "admin", "support"] },
  ],
  usdt_release_pending: [
    { to: "completed", actors: ["admin"] },
    { to: "support_review", actors: ["admin", "support"] },
  ],
  support_review: [
    { to: "rub_payout_in_progress", actors: ["admin", "support"] },
    { to: "rub_sent", actors: ["admin", "support"] },
    { to: "usdt_release_pending", actors: ["admin", "support"] },
    { to: "cancelled", actors: ["admin", "support"] },
  ],
  completed: [],
  cancelled: [],
  expired: [],
};

export function getAllowedDealTransitionsV2(status: CanonicalDealStatus, actor: DealTransitionActor) {
  return dealTransitionMatrixV2[status].filter((transition) => transition.actors.includes(actor));
}

export function canTransitionDealStatusV2(
  from: CanonicalDealStatus,
  to: CanonicalDealStatus,
  actor: DealTransitionActor,
) {
  if (from === to) return false;
  return getAllowedDealTransitionsV2(from, actor).some((transition) => transition.to === to);
}

export type DealStatusMeta = {
  code: DealStatus;
  clientLabel: string;
  merchantLabel: string;
  adminLabel: string;
  description: string;
  progressOrder: number;
  terminal: boolean;
  risk: boolean;
  allowedNext: Record<DealActor, DealStatus[]>;
};

const noNext: Record<DealActor, DealStatus[]> = {
  client: [],
  trader: [],
  admin: [],
  system: [],
};

export const dealStatuses = [
  {
    code: "rate_locked",
    clientLabel: "Курс зафиксирован",
    merchantLabel: "Курс зафиксирован",
    adminLabel: "Курс зафиксирован",
    description: "Клиент получил фиксированный курс Rivant для заявки.",
    progressOrder: 10,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["usdt_received", "cancelled", "dispute_opened"],
      trader: [],
      admin: ["waiting_for_usdt", "dispatching_executor", "cancelled", "support_review", "dispute_opened"],
      system: ["dispatching_executor", "executor_assigned", "expired"],
    },
  },
  {
    code: "waiting_for_usdt",
    clientLabel: "Ожидается USDT",
    merchantLabel: "Ожидается USDT",
    adminLabel: "Ожидается USDT",
    description: "Клиент должен отправить USDT в защищенный маршрут Rivant.",
    progressOrder: 20,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["usdt_received", "cancelled", "dispute_opened"],
      trader: [],
      admin: ["usdt_received", "cancelled", "support_review", "dispute_opened"],
      system: ["executor_assigned", "expired"],
    },
  },
  {
    code: "dispatching_executor",
    clientLabel: "Назначаем исполнителя",
    merchantLabel: "Назначение",
    adminLabel: "Назначение исполнителя",
    description: "Rivant автоматически подбирает обезличенного исполнителя.",
    progressOrder: 30,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["usdt_received", "cancelled", "dispute_opened"],
      trader: [],
      admin: ["executor_assigned", "cancelled", "support_review", "dispute_opened"],
      system: ["executor_assigned", "expired"],
    },
  },
  {
    code: "executor_assigned",
    clientLabel: "Исполнитель назначен",
    merchantLabel: "Новая заявка",
    adminLabel: "Исполнитель назначен",
    description: "Сделка назначена исполнителю, но он еще не принял ее в работу.",
    progressOrder: 40,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["usdt_received", "cancelled", "dispute_opened"],
      trader: ["executor_accepted", "cancelled", "dispute_opened", "support_review"],
      admin: ["executor_accepted", "usdt_received", "cancelled", "support_review", "dispute_opened"],
      system: ["expired"],
    },
  },
  {
    code: "executor_accepted",
    clientLabel: "Исполнитель принял",
    merchantLabel: "Заявка принята",
    adminLabel: "Исполнитель принял",
    description: "Исполнитель принял назначение; клиентская выплата еще не подтверждена Rivant.",
    progressOrder: 50,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["usdt_received", "cancelled", "dispute_opened"],
      trader: ["support_review", "dispute_opened", "cancelled"],
      admin: ["usdt_received", "cancelled", "support_review", "dispute_opened"],
      system: ["usdt_received", "expired"],
    },
  },
  {
    code: "usdt_received",
    clientLabel: "USDT получены",
    merchantLabel: "USDT получены",
    adminLabel: "USDT получены",
    description: "USDT отмечены как полученные в защищенном маршруте Rivant.",
    progressOrder: 60,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["dispute_opened"],
      trader: ["rub_payout_in_progress", "support_review", "dispute_opened"],
      admin: ["rub_payout_in_progress", "rub_sent", "cancelled", "support_review", "dispute_opened"],
      system: ["rub_payout_in_progress"],
    },
  },
  {
    code: "rub_payout_in_progress",
    clientLabel: "RUB в выплате",
    merchantLabel: "RUB в выплате",
    adminLabel: "RUB в выплате",
    description: "Исполнитель готовит RUB-выплату под контролем Rivant.",
    progressOrder: 70,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["dispute_opened"],
      trader: ["rub_sent", "support_review", "dispute_opened"],
      admin: ["rub_sent", "cancelled", "support_review", "dispute_opened"],
      system: [],
    },
  },
  {
    code: "rub_sent",
    clientLabel: "RUB отправлены",
    merchantLabel: "RUB отправлены",
    adminLabel: "RUB отправлены",
    description: "Исполнитель отметил отправку RUB клиенту.",
    progressOrder: 80,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["completed", "dispute_opened"],
      trader: ["support_review", "dispute_opened"],
      admin: ["waiting_client_confirmation", "completed", "support_review", "dispute_opened"],
      system: ["waiting_client_confirmation"],
    },
  },
  {
    code: "waiting_client_confirmation",
    clientLabel: "Ожидается подтверждение",
    merchantLabel: "Ожидается клиент",
    adminLabel: "Ожидается подтверждение",
    description: "Клиент должен проверить поступление RUB и подтвердить получение.",
    progressOrder: 90,
    terminal: false,
    risk: false,
    allowedNext: {
      client: ["completed", "dispute_opened"],
      trader: ["support_review", "dispute_opened"],
      admin: ["completed", "support_review", "dispute_opened"],
      system: [],
    },
  },
  {
    code: "completed",
    clientLabel: "Сделка завершена",
    merchantLabel: "Завершена",
    adminLabel: "Сделка завершена",
    description: "Клиент подтвердил получение RUB.",
    progressOrder: 100,
    terminal: true,
    risk: false,
    allowedNext: noNext,
  },
  {
    code: "dispute_opened",
    clientLabel: "Открыт спор",
    merchantLabel: "Спор",
    adminLabel: "Открыт спор",
    description: "Сделка передана на арбитраж Rivant.",
    progressOrder: 110,
    terminal: false,
    risk: true,
    allowedNext: {
      client: [],
      trader: ["support_review"],
      admin: ["support_review", "completed", "cancelled"],
      system: [],
    },
  },
  {
    code: "support_review",
    clientLabel: "Проверка поддержки",
    merchantLabel: "Проверка поддержки",
    adminLabel: "Проверка поддержки",
    description: "Поддержка Rivant вручную проверяет сделку.",
    progressOrder: 120,
    terminal: false,
    risk: true,
    allowedNext: {
      client: [],
      trader: ["dispute_opened"],
      admin: ["rub_sent", "waiting_client_confirmation", "completed", "cancelled", "dispute_opened"],
      system: [],
    },
  },
  {
    code: "cancelled",
    clientLabel: "Сделка отменена",
    merchantLabel: "Отменена",
    adminLabel: "Сделка отменена",
    description: "Сделка отменена в mock flow.",
    progressOrder: 130,
    terminal: true,
    risk: false,
    allowedNext: noNext,
  },
  {
    code: "expired",
    clientLabel: "Заявка истекла",
    merchantLabel: "Истекла",
    adminLabel: "Заявка истекла",
    description: "Срок действия заявки истек.",
    progressOrder: 140,
    terminal: true,
    risk: true,
    allowedNext: noNext,
  },
] as const satisfies readonly DealStatusMeta[];

export const dealStatusCodes = dealStatuses.map((status) => status.code);

export const dealStatusByCode = Object.fromEntries(dealStatuses.map((status) => [status.code, status])) as Record<
  DealStatus,
  DealStatusMeta
>;

export const statusLabels: Record<DealStatus, string> = Object.fromEntries(
  dealStatuses.map((status) => [status.code, status.clientLabel]),
) as Record<DealStatus, string>;

export function getAllowedNextStatuses(status: DealStatus, actor: DealActor) {
  return dealStatusByCode[status]?.allowedNext[actor] ?? [];
}

export function canTransitionDealStatus(from: DealStatus, to: DealStatus, actor: DealActor) {
  if (from === to) return true;
  return getAllowedNextStatuses(from, actor).includes(to);
}

export function getStatusOptionsForActor(status: DealStatus, actor: DealActor) {
  return [status, ...getAllowedNextStatuses(status, actor)];
}

export function isTerminalStatus(status: DealStatus) {
  return dealStatusByCode[status]?.terminal ?? false;
}

export function isRiskStatusCode(status: DealStatus) {
  return dealStatusByCode[status]?.risk ?? false;
}

export function isActiveDealStatus(status: DealStatus) {
  return !isTerminalStatus(status) && status !== "dispute_opened";
}
