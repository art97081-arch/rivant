import type { DealActor } from "@/lib/deal-status";
import { paymentMethods } from "@/lib/mock-data";
import type { DealStatus, PaymentMethod } from "@/lib/types";

export const demoDealDefaultUsdtAmount = 1250;

export const demoFlowInstruction =
  "Демо-сделка проходит в одном браузере. Переключайтесь между режимами Клиент и Исполнитель в верхнем меню.";

export type DemoDealInput = {
  usdtAmount?: number;
  paymentMethod?: PaymentMethod;
};

export type DemoFlowTransition = {
  dealId: string;
  status: DealStatus;
  actor: DealActor;
  description: string;
};

export function createDemoDeal(input: DemoDealInput = {}) {
  return {
    usdtAmount: input.usdtAmount ?? demoDealDefaultUsdtAmount,
    paymentMethod: input.paymentMethod ?? paymentMethods[0]!,
  };
}

export function advanceClientSentUsdt(dealId: string): DemoFlowTransition {
  return {
    dealId,
    status: "usdt_received",
    actor: "client",
    description: "Клиент отметил перевод. Rivant получил USDT и автоматически назначил обезличенного исполнителя.",
  };
}

export function assignDemoExecutor(dealId: string): DemoFlowTransition {
  return {
    dealId,
    status: "executor_assigned",
    actor: "system",
    description: "Rivant назначил обезличенного исполнителя для демо-сделки.",
  };
}

export function merchantAcceptDemoDeal(dealId: string): DemoFlowTransition {
  return {
    dealId,
    status: "rub_payout_in_progress",
    actor: "trader",
    description: "Исполнитель принял заявку. Реквизиты клиента открыты исполнителю для RUB-выплаты.",
  };
}

export function merchantMarkRubSent(dealId: string): DemoFlowTransition {
  return {
    dealId,
    status: "rub_sent",
    actor: "trader",
    description: "Исполнитель отметил выплату RUB. Чек можно приложить как подтверждение выплаты.",
  };
}

export function clientConfirmRubReceived(dealId: string): DemoFlowTransition {
  return {
    dealId,
    status: "completed",
    actor: "client",
    description: "Клиент подтвердил получение RUB. Сделка завершена.",
  };
}

export function resetDemoDealFlow() {
  return { preservePreviewRole: true };
}
