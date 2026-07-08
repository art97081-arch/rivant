"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  advanceClientSentUsdt as buildClientSentUsdtStep,
  assignDemoExecutor as buildAssignDemoExecutorStep,
  clientConfirmRubReceived as buildClientConfirmStep,
  createDemoDeal as buildDemoDealInput,
  merchantAcceptDemoDeal as buildMerchantAcceptStep,
  merchantMarkRubSent as buildMerchantRubSentStep,
  resetDemoDealFlow as buildResetDemoDealFlow,
} from "@/lib/demo-flow";
import {
  mockDeals,
  mockAssignedExecutors,
  mockChatMessages,
  mockMerchantAds,
  mockMerchantPaymentMethods,
  mockMerchantReviews,
  mockTraders,
  paymentMethods,
  rivantRate,
} from "@/lib/mock-data";
import { buildDealAuditEvent } from "@/lib/deal-audit";
import { canTransitionDealStatus, type DealActor } from "@/lib/deal-status";
import { getPreviewRole, makePreviewAuthState, setPreviewRole } from "@/lib/preview-role";
import type {
  AdminNote,
  AuthState,
  Deal,
  DealChatMessage,
  DealEvent,
  DealStatus,
  MerchantAd,
  MerchantPaymentMethod,
  MerchantReview,
  MockRole,
  PaymentMethod,
  RiskFlag,
  Trader,
} from "@/lib/types";

const DEALS_KEY = "rivant_p2p_deals_v5";
const TRADERS_KEY = "rivant_p2p_traders_v5";
const LAST_DEAL_KEY = "rivant_p2p_last_deal_id_v5";
const ADS_KEY = "rivant_p2p_ads_v1";
const MERCHANT_METHODS_KEY = "rivant_p2p_merchant_methods_v2";
const AUTH_KEY = "rivant_p2p_auth_v1";
const CHAT_KEY = "rivant_p2p_chat_messages_v2";
export const MOCK_STORE_EVENT = "rivant_dark_store_updated";

type CreateDealInput = {
  trader?: Trader;
  id?: string;
  usdtAmount: number;
  rubAmount?: number;
  rate?: number;
  network?: Deal["network"];
  paymentMethod: PaymentMethod;
  status?: DealStatus;
  createdAt?: string;
  updatedAt?: string;
  expiresAt?: string;
};

type CreateMerchantPaymentMethodInput = {
  name: string;
  type: PaymentMethod["type"];
  status: MerchantPaymentMethod["status"];
  minLimitRub: number;
  maxLimitRub: number;
  dailyLimitRub: number;
  reserveRub: number;
  averagePayoutMinutes: number;
};

type MockStore = {
  deals: Deal[];
  traders: Trader[];
  chatMessages: DealChatMessage[];
  merchantAds: MerchantAd[];
  merchantPaymentMethods: MerchantPaymentMethod[];
  merchantReviews: MerchantReview[];
  authState: AuthState;
  lastDealId: string | null;
  login: (role?: MockRole) => void;
  logout: () => void;
  setTraderOnline: (traderId: string, isOnline: boolean) => void;
  createDeal: (input: CreateDealInput) => Deal;
  createDemoDeal: () => Deal;
  advanceClientSentUsdt: (dealId: string) => boolean;
  assignDemoExecutor: (dealId: string) => boolean;
  merchantAcceptDemoDeal: (dealId: string) => boolean;
  merchantMarkRubSent: (dealId: string) => boolean;
  clientConfirmRubReceived: (dealId: string) => boolean;
  resetDemoDealFlow: () => void;
  updateDealStatus: (dealId: string, status: DealStatus, actor?: DealActor, description?: string) => boolean;
  addDealEvent: (dealId: string, event: Omit<DealEvent, "id" | "dealId" | "createdAt">) => void;
  sendDealChatMessage: (dealId: string, traderName: string, text: string) => void;
  addAdminNote: (dealId: string, text: string) => void;
  openDispute: (dealId: string, actor?: DealEvent["actor"]) => void;
  cancelDeal: (dealId: string, actor?: DealEvent["actor"]) => void;
  completeDeal: (dealId: string, actor?: DealEvent["actor"]) => void;
  markSupportReview: (dealId: string) => void;
  markRubSent: (dealId: string) => void;
  markMerchantProofUploaded: (dealId: string) => void;
  updateMerchantAd: (adId: string, patch: Partial<MerchantAd>) => void;
  createMerchantAd: () => void;
  createMerchantPaymentMethod: (input: CreateMerchantPaymentMethodInput) => void;
  deleteMerchantPaymentMethod: (id: string) => void;
  toggleMerchantPaymentMethod: (id: string) => void;
  setPrimaryMerchantPaymentMethod: (id: string) => void;
  resetMockState: () => void;
};

const StoreContext = createContext<MockStore | null>(null);

function canUseStorage() {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}

function readJson<T>(key: string, fallback: T): T {
  if (!canUseStorage()) return fallback;
  const raw = window.localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeState(deals: Deal[], traders: Trader[], lastDealId: string | null) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(DEALS_KEY, JSON.stringify(deals));
  window.localStorage.setItem(TRADERS_KEY, JSON.stringify(traders));
  if (lastDealId) window.localStorage.setItem(LAST_DEAL_KEY, lastDealId);
  window.dispatchEvent(new Event(MOCK_STORE_EVENT));
}

function writeMerchantState(ads: MerchantAd[], merchantPaymentMethods: MerchantPaymentMethod[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(ADS_KEY, JSON.stringify(ads));
  window.localStorage.setItem(MERCHANT_METHODS_KEY, JSON.stringify(merchantPaymentMethods));
  window.dispatchEvent(new Event(MOCK_STORE_EVENT));
}

function writeChatState(messages: DealChatMessage[]) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(CHAT_KEY, JSON.stringify(messages));
  window.dispatchEvent(new Event(MOCK_STORE_EVENT));
}

function nowIso() {
  return new Date().toISOString();
}

function makeLocalId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function expiresInHours(hours: number) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function normalizeDeals(input: Deal[]) {
  const fallbackExecutor = mockAssignedExecutors[0]!;
  return input.map((deal) => ({
    ...deal,
    assignedExecutor: deal.assignedExecutor ?? fallbackExecutor,
  }));
}

function makeEvent(
  dealId: string,
  type: DealEvent["type"],
  title: string,
  description: string,
  actor: DealEvent["actor"],
): DealEvent {
  return {
    id: `${dealId}_${type}_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    dealId,
    type,
    title,
    description,
    actor,
    createdAt: nowIso(),
  };
}

function makeAuditEvent(event: Omit<DealEvent, "id" | "createdAt">): DealEvent {
  return {
    ...event,
    id: `${event.dealId}_${event.type}_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    createdAt: nowIso(),
  };
}

function makeChatMessage(
  dealId: string,
  role: DealChatMessage["role"],
  authorName: string,
  text: string,
): DealChatMessage {
  return {
    id: `chat_${dealId}_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    dealId,
    role,
    authorName,
    text,
    createdAt: nowIso(),
  };
}

function makeMerchantPaymentMethod(
  current: MerchantPaymentMethod[],
  input: CreateMerchantPaymentMethodInput,
): MerchantPaymentMethod {
  const merchantId = current[0]?.merchantId ?? mockTraders[0]!.id;
  const paymentMethod: PaymentMethod = {
    id: makeLocalId("custom_method"),
    name: input.name,
    type: input.type,
  };

  return {
    id: makeLocalId("mpm"),
    merchantId,
    paymentMethod,
    status: input.status,
    isPrimary: current.filter((method) => method.merchantId === merchantId).length === 0,
    minLimitRub: input.minLimitRub,
    maxLimitRub: input.maxLimitRub,
    dailyLimitRub: input.dailyLimitRub,
    reserveRub: input.reserveRub,
    averagePayoutMinutes: input.averagePayoutMinutes,
    activeRequests: 0,
    limitRub: input.maxLimitRub,
    dealsCount: 0,
    successRate: 0,
  };
}

function riskForStatus(status: DealStatus, current: RiskFlag[]) {
  const next = new Set(current);
  if (status === "dispute_opened") next.add("client_dispute");
  if (status === "support_review") next.add("support_review");
  if (status === "completed" || status === "cancelled" || status === "expired") {
    next.delete("client_dispute");
    next.delete("trader_delay");
    next.delete("support_review");
  }
  return [...next];
}

export function MockStoreProvider({ children }: { children: ReactNode }) {
  const [deals, setDeals] = useState<Deal[]>(mockDeals);
  const [traders, setTraders] = useState<Trader[]>(mockTraders);
  const [chatMessages, setChatMessages] = useState<DealChatMessage[]>(mockChatMessages);
  const [merchantAds, setMerchantAds] = useState<MerchantAd[]>(mockMerchantAds);
  const [merchantPaymentMethods, setMerchantPaymentMethods] =
    useState<MerchantPaymentMethod[]>(mockMerchantPaymentMethods);
  const [lastDealId, setLastDealId] = useState<string | null>(mockDeals[0]?.id ?? null);
  const [authState, setAuthState] = useState<AuthState>({ isAuthenticated: false });

  useEffect(() => {
    const storedDeals = normalizeDeals(readJson<Deal[]>(DEALS_KEY, mockDeals));
    const storedTraders = readJson<Trader[]>(TRADERS_KEY, mockTraders);
    const storedAds = readJson<MerchantAd[]>(ADS_KEY, mockMerchantAds);
    const storedChatMessages = readJson<DealChatMessage[]>(CHAT_KEY, mockChatMessages);
    const storedMerchantPaymentMethods = readJson<MerchantPaymentMethod[]>(
      MERCHANT_METHODS_KEY,
      mockMerchantPaymentMethods,
    );
    const storedLastDealId = canUseStorage() ? window.localStorage.getItem(LAST_DEAL_KEY) : null;
    const storedPreviewRole = getPreviewRole();
    const storedAuth = storedPreviewRole
      ? makePreviewAuthState(storedPreviewRole)
      : readJson<AuthState>(AUTH_KEY, { isAuthenticated: false });

    setDeals(storedDeals);
    setTraders(storedTraders);
    setMerchantAds(storedAds);
    setChatMessages(storedChatMessages);
    setMerchantPaymentMethods(storedMerchantPaymentMethods);
    setLastDealId(storedLastDealId ?? storedDeals[0]?.id ?? null);
    setAuthState(storedAuth);
  }, []);

  const login = useCallback<MockStore["login"]>((role = "client") => {
    const next = makePreviewAuthState(role);
    setAuthState(next);
    if (canUseStorage()) {
      setPreviewRole(role);
      window.localStorage.setItem(AUTH_KEY, JSON.stringify(next));
    }
  }, []);

  const logout = useCallback(() => {
    const next: AuthState = { isAuthenticated: false };
    setAuthState(next);
    if (canUseStorage()) window.localStorage.setItem(AUTH_KEY, JSON.stringify(next));
  }, []);

  const persist = useCallback(
    (nextDeals: Deal[], nextTraders = traders, nextLastDealId = lastDealId) => {
      setDeals(nextDeals);
      setTraders(nextTraders);
      setLastDealId(nextLastDealId);
      writeState(nextDeals, nextTraders, nextLastDealId);
    },
    [lastDealId, traders],
  );

  const mutateDeal = useCallback(
    (dealId: string, updater: (deal: Deal) => Deal) => {
      const nextDeals = deals.map((deal) => (deal.id === dealId ? updater(deal) : deal));
      persist(nextDeals);
    },
    [deals, persist],
  );

  const appendChatMessages = useCallback((messages: DealChatMessage[]) => {
    setChatMessages((current) => {
      const next = [...current, ...messages];
      writeChatState(next);
      return next;
    });
  }, []);

  const addDealEvent = useCallback<MockStore["addDealEvent"]>(
    (dealId, event) => {
      appendChatMessages([makeChatMessage(dealId, "system", "Rivant", event.title)]);
      mutateDeal(dealId, (deal) => ({
        ...deal,
        updatedAt: nowIso(),
        events: [makeEvent(dealId, event.type, event.title, event.description, event.actor), ...deal.events],
      }));
    },
    [appendChatMessages, mutateDeal],
  );

  const sendDealChatMessage = useCallback<MockStore["sendDealChatMessage"]>(
    (dealId, traderName, text) => {
      const normalized = text.trim();
      if (!normalized) return;
      const hasDirectContact = /(@\w{3,}|(?:\+?\d[\d\s().-]{8,})|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i.test(
        normalized,
      );
      if (hasDirectContact) {
        appendChatMessages([
          makeChatMessage(
            dealId,
            "system",
            "Rivant",
            "Сообщение не отправлено: прямые контакты запрещены правилами защищенной сделки.",
          ),
        ]);
        return;
      }
      const isMerchantSender = traderName.startsWith("Исполнитель");
      appendChatMessages([
        makeChatMessage(
          dealId,
          isMerchantSender ? "trader" : "client",
          isMerchantSender ? traderName : "Клиент",
          normalized,
        ),
      ]);
      window.setTimeout(() => {
        if (isMerchantSender) {
          appendChatMessages([makeChatMessage(dealId, "system", "Rivant", "Сообщение сохранено в истории сделки.")]);
        } else {
          appendChatMessages([
            makeChatMessage(
              dealId,
              "trader",
              traderName,
              "Принял сообщение, проверяю информацию по сделке через Rivant.",
            ),
          ]);
        }
      }, 1200);
    },
    [appendChatMessages],
  );

  const createDeal = useCallback<MockStore["createDeal"]>(
    ({ trader, id, usdtAmount, rubAmount, rate, network, paymentMethod, status, createdAt, updatedAt, expiresAt }) => {
      const dealId = id ?? `deal_${Date.now()}`;
      const createdAtValue = createdAt ?? nowIso();
      const assignedTrader = trader ?? traders.find((item) => item.isOnline && item.isVerified) ?? traders[0]!;
      const assignedExecutor = mockAssignedExecutors.find((item) => item.isOnline) ?? mockAssignedExecutors[0]!;
      const dealRate = rate ?? rivantRate;
      const dealRubAmount = rubAmount ?? Math.round(usdtAmount * dealRate);
      const deal: Deal = {
        id: dealId,
        clientId: "client_current",
        clientName: "Клиент",
        traderId: assignedTrader.id,
        assignedExecutor,
        direction: "USDT_RUB",
        usdtAmount,
        rubAmount: dealRubAmount,
        rate: dealRate,
        network: network ?? "TRC20",
        paymentMethod,
        status: status ?? "waiting_for_usdt",
        createdAt: createdAtValue,
        updatedAt: updatedAt ?? createdAtValue,
        expiresAt: expiresAt ?? expiresInHours(3),
        riskFlags: dealRubAmount >= 200000 ? ["large_amount"] : [],
        adminNotes: [],
        events: [
          makeEvent(
            dealId,
            "status_changed",
            "Ожидается перевод USDT",
            "Сделка создана и ожидает перевод USDT в защищенный маршрут Rivant.",
            "system",
          ),
          makeEvent(
            dealId,
            "executor_assigned",
            "Исполнитель назначен",
            `Rivant назначил обезличенного исполнителя ${assignedExecutor.code}.`,
            "system",
          ),
          makeEvent(
            dealId,
            "dispatch_started",
            "Запущено распределение",
            "Rivant проверил доступность исполнителей и метод выплаты.",
            "system",
          ),
          makeEvent(
            dealId,
            "rate_locked",
            "Курс Rivant зафиксирован",
            `Курс ${dealRate.toFixed(2)} ₽/USDT закреплен для заявки.`,
            "system",
          ),
          makeEvent(
            dealId,
            "deal_created",
            "Заявка создана",
            `Клиент указал ${usdtAmount} USDT и метод ${paymentMethod.name}.`,
            "client",
          ),
        ],
      };

      const nextDeals = [deal, ...deals];
      appendChatMessages([
        makeChatMessage(dealId, "system", "Rivant", "Заявка создана"),
        makeChatMessage(dealId, "system", "Rivant", "Курс Rivant зафиксирован"),
        makeChatMessage(dealId, "system", "Rivant", "Ожидается перевод USDT в защищенный маршрут Rivant"),
        makeChatMessage(dealId, "system", "Rivant", `Исполнитель ${assignedExecutor.code} назначен`),
      ]);
      persist(nextDeals, traders, deal.id);
      return deal;
    },
    [appendChatMessages, deals, persist, traders],
  );

  const updateDealStatus = useCallback<MockStore["updateDealStatus"]>(
    (dealId, status, actor = "system", description) => {
      const currentDeal = deals.find((deal) => deal.id === dealId);
      if (!currentDeal) return false;

      if (!canTransitionDealStatus(currentDeal.status, status, actor)) {
        const blocked = buildDealAuditEvent({
          dealId,
          action: "status_transition_blocked",
          actor,
          fromStatus: currentDeal.status,
          toStatus: status,
          description: `Mock guard blocked ${actor} transition ${currentDeal.status} -> ${status}.`,
        });
        appendChatMessages([
          makeChatMessage(dealId, "system", "Rivant", "Переход статуса заблокирован правилами mock-flow."),
        ]);
        mutateDeal(dealId, (deal) => ({
          ...deal,
          updatedAt: nowIso(),
          events: [makeAuditEvent(blocked), ...deal.events],
        }));
        return false;
      }

      const action =
        actor === "client" && status === "usdt_received"
          ? "client_marked_usdt_sent"
          : actor === "trader" && status === "executor_accepted"
            ? "merchant_accepted"
            : actor === "trader" && status === "rub_sent"
              ? "merchant_marked_rub_sent"
              : actor === "admin" && status === "support_review"
                ? "support_review_started"
                : actor === "admin"
                  ? "admin_changed_status"
                  : "status_changed";
      const auditEvent = buildDealAuditEvent({
        dealId,
        action,
        actor,
        fromStatus: currentDeal.status,
        toStatus: status,
        description,
      });
      appendChatMessages([
        makeChatMessage(dealId, "system", "Rivant", description ?? `Статус сделки изменен на "${status}".`),
      ]);
      mutateDeal(dealId, (deal) => ({
        ...deal,
        status,
        updatedAt: nowIso(),
        riskFlags: riskForStatus(status, deal.riskFlags),
        events: [makeAuditEvent(auditEvent), ...deal.events],
      }));
      return true;
    },
    [appendChatMessages, deals, mutateDeal],
  );

  const createDemoDeal = useCallback<MockStore["createDemoDeal"]>(() => createDeal(buildDemoDealInput()), [createDeal]);

  const applyDemoTransition = useCallback(
    (
      dealId: string,
      status: DealStatus,
      actor: DealActor,
      action: Parameters<typeof buildDealAuditEvent>[0]["action"],
      description: string,
      extraEvents: Array<Pick<DealEvent, "type" | "title" | "description" | "actor">> = [],
      chatTexts: string[] = [],
    ) => {
      const currentDeal = deals.find((deal) => deal.id === dealId);
      if (!currentDeal) return false;
      if (currentDeal.status === status) return false;
      if (!canTransitionDealStatus(currentDeal.status, status, actor)) {
        return updateDealStatus(dealId, status, actor, description);
      }

      const auditEvent = buildDealAuditEvent({
        dealId,
        action,
        actor,
        fromStatus: currentDeal.status,
        toStatus: status,
        description,
      });
      appendChatMessages([description, ...chatTexts].map((text) => makeChatMessage(dealId, "system", "Rivant", text)));
      mutateDeal(dealId, (deal) => ({
        ...deal,
        status,
        updatedAt: nowIso(),
        riskFlags: riskForStatus(status, deal.riskFlags),
        events: [
          makeAuditEvent(auditEvent),
          ...extraEvents.map((event) =>
            makeEvent(dealId, event.type, event.title, event.description, event.actor),
          ),
          ...deal.events,
        ],
      }));
      return true;
    },
    [appendChatMessages, deals, mutateDeal, updateDealStatus],
  );

  const advanceClientSentUsdt = useCallback<MockStore["advanceClientSentUsdt"]>(
    (dealId) => {
      const step = buildClientSentUsdtStep(dealId);
      return applyDemoTransition(
        step.dealId,
        step.status,
        step.actor,
        "client_marked_usdt_sent",
        step.description,
        [
          {
            type: "usdt_received",
            title: "USDT получен Rivant",
            description: "Rivant зафиксировал получение USDT и оставил заявку назначенной исполнителю.",
            actor: "system",
          },
        ],
        ["USDT получен Rivant", "Исполнитель назначен"],
      );
    },
    [applyDemoTransition],
  );

  const assignDemoExecutor = useCallback<MockStore["assignDemoExecutor"]>(
    (dealId) => {
      const currentDeal = deals.find((deal) => deal.id === dealId);
      if (!currentDeal) return false;
      const step = buildAssignDemoExecutorStep(dealId);
      if (currentDeal.status !== "waiting_for_usdt") {
        addDealEvent(dealId, {
          type: "executor_assigned",
          title: "Исполнитель назначен",
          description: "Обезличенный исполнитель уже закреплен за демонстрационной сделкой.",
          actor: "system",
        });
        return true;
      }
      return applyDemoTransition(
        step.dealId,
        step.status,
        step.actor,
        "status_changed",
        step.description,
        [],
        ["Исполнитель назначен"],
      );
    },
    [addDealEvent, applyDemoTransition, deals],
  );

  const merchantAcceptDemoDeal = useCallback<MockStore["merchantAcceptDemoDeal"]>(
    (dealId) => {
      const currentDeal = deals.find((deal) => deal.id === dealId);
      if (!currentDeal) return false;
      if (currentDeal.status === "executor_assigned") {
        return applyDemoTransition(
          dealId,
          "executor_accepted",
          "trader",
          "merchant_accepted",
          "Исполнитель принял заявку. Реквизиты клиента открыты исполнителю для RUB-выплаты.",
          [
            {
              type: "merchant_accepted",
              title: "Реквизиты открыты исполнителю",
              description: "Реквизиты клиента открыты исполнителю после принятия демонстрационной заявки.",
              actor: "system",
            },
          ],
          ["Реквизиты открыты исполнителю"],
        );
      }
      const step = buildMerchantAcceptStep(dealId);
      return applyDemoTransition(
        step.dealId,
        step.status,
        step.actor,
        "merchant_accepted",
        step.description,
        [
          {
            type: "merchant_accepted",
            title: "Реквизиты открыты исполнителю",
            description: "Реквизиты клиента открыты исполнителю после принятия демонстрационной заявки.",
            actor: "system",
          },
        ],
        ["Исполнитель принял заявку", "Реквизиты открыты исполнителю"],
      );
    },
    [applyDemoTransition, deals],
  );

  const merchantMarkRubSent = useCallback<MockStore["merchantMarkRubSent"]>(
    (dealId) => {
      const step = buildMerchantRubSentStep(dealId);
      return applyDemoTransition(
        step.dealId,
        step.status,
        step.actor,
        "merchant_marked_rub_sent",
        step.description,
      );
    },
    [applyDemoTransition],
  );

  const clientConfirmRubReceived = useCallback<MockStore["clientConfirmRubReceived"]>(
    (dealId) => {
      const step = buildClientConfirmStep(dealId);
      return applyDemoTransition(
        step.dealId,
        step.status,
        step.actor,
        "status_changed",
        step.description,
      );
    },
    [applyDemoTransition],
  );

  const openDispute = useCallback<MockStore["openDispute"]>(
    (dealId, actor = "client") => updateDealStatus(dealId, "dispute_opened", actor, "Сделка передана на арбитраж Rivant."),
    [updateDealStatus],
  );

  const cancelDeal = useCallback<MockStore["cancelDeal"]>(
    (dealId, actor = "client") => updateDealStatus(dealId, "cancelled", actor, "Сделка отменена."),
    [updateDealStatus],
  );

  const markRubSent = useCallback<MockStore["markRubSent"]>(
    (dealId) => merchantMarkRubSent(dealId),
    [merchantMarkRubSent],
  );

  const completeDeal = useCallback<MockStore["completeDeal"]>(
    (dealId, actor = "client") =>
      actor === "client"
        ? clientConfirmRubReceived(dealId)
        : updateDealStatus(dealId, "completed", actor, "Сделка завершена."),
    [clientConfirmRubReceived, updateDealStatus],
  );

  const markSupportReview = useCallback<MockStore["markSupportReview"]>(
    (dealId) => updateDealStatus(dealId, "support_review", "admin", "Сделка отправлена на проверку поддержки."),
    [updateDealStatus],
  );

  const markMerchantProofUploaded = useCallback<MockStore["markMerchantProofUploaded"]>(
    (dealId) => {
      const currentDeal = deals.find((deal) => deal.id === dealId);
      if (!currentDeal) return;
      const proofAllowed = currentDeal.status === "rub_sent";
      const proofAlreadyUploaded = currentDeal.events.some((event) => event.type === "merchant_uploaded_proof");
      if (proofAlreadyUploaded) return;
      const auditEvent = buildDealAuditEvent({
        dealId,
        action: proofAllowed ? "merchant_uploaded_proof" : "status_transition_blocked",
        actor: "trader",
        fromStatus: currentDeal.status,
        description: proofAllowed
          ? "Исполнитель загрузил чек выплаты."
          : `Mock guard blocked proof upload in status ${currentDeal.status}.`,
      });
      appendChatMessages([
        makeChatMessage(
          dealId,
          "system",
          "Rivant",
          proofAllowed ? "Чек загружен" : "Загрузка чека недоступна на текущем статусе.",
        ),
      ]);
      mutateDeal(dealId, (deal) => ({
        ...deal,
        updatedAt: nowIso(),
        events: [makeAuditEvent(auditEvent), ...deal.events],
      }));
    },
    [appendChatMessages, deals, mutateDeal],
  );

  const addAdminNote = useCallback<MockStore["addAdminNote"]>(
    (dealId, text) => {
      if (!text.trim()) return;
      mutateDeal(dealId, (deal) => {
        const note: AdminNote = {
          id: `note_${Date.now()}`,
          dealId,
          text: text.trim(),
          createdAt: nowIso(),
          author: "Support",
        };
        return {
          ...deal,
          updatedAt: nowIso(),
          adminNotes: [note, ...deal.adminNotes],
          events: [
            makeEvent(dealId, "admin_note_added", "Добавлен комментарий поддержки", text.trim(), "admin"),
            ...deal.events,
          ],
        };
      });
    },
    [mutateDeal],
  );

  const setTraderOnline = useCallback<MockStore["setTraderOnline"]>(
    (traderId, isOnline) => {
      const nextTraders = traders.map((trader) => (trader.id === traderId ? { ...trader, isOnline } : trader));
      persist(deals, nextTraders, lastDealId);
    },
    [deals, lastDealId, persist, traders],
  );

  const resetMockState = useCallback(() => {
    buildResetDemoDealFlow();
    const preservedRole = authState.user?.role ?? getPreviewRole() ?? "client";
    const nextAuth = makePreviewAuthState(preservedRole);
    persist(normalizeDeals(mockDeals), mockTraders, mockDeals[0]?.id ?? null);
    setChatMessages(mockChatMessages);
    writeChatState(mockChatMessages);
    setAuthState(nextAuth);
    if (canUseStorage()) {
      setPreviewRole(preservedRole);
      window.localStorage.setItem(AUTH_KEY, JSON.stringify(nextAuth));
      window.localStorage.removeItem("rivant_client_payment_methods_v1");
      window.localStorage.removeItem("rivant_client_reviews_v1");
      window.localStorage.removeItem("rivant_dark_deals_v1");
      window.localStorage.removeItem("rivant_dark_traders_v1");
      window.localStorage.removeItem("rivant_dark_last_deal_id");
    }
    setMerchantAds(mockMerchantAds);
    setMerchantPaymentMethods(mockMerchantPaymentMethods);
    writeMerchantState(mockMerchantAds, mockMerchantPaymentMethods);
  }, [authState.user?.role, persist]);

  const resetDemoDealFlow = useCallback<MockStore["resetDemoDealFlow"]>(() => {
    resetMockState();
  }, [resetMockState]);

  const updateMerchantAd = useCallback<MockStore["updateMerchantAd"]>(
    (adId, patch) => {
      setMerchantAds((current) => {
        const next = current.map((ad) => (ad.id === adId ? { ...ad, ...patch } : ad));
        writeMerchantState(next, merchantPaymentMethods);
        return next;
      });
    },
    [merchantPaymentMethods],
  );

  const createMerchantAd = useCallback<MockStore["createMerchantAd"]>(() => {
    setMerchantAds((current) => {
      const base = mockMerchantAds[0]!;
      const nextAd: MerchantAd = {
        ...base,
        id: `ad_${Date.now()}`,
        rate: 91.35,
        status: "paused",
        requestsCount: 0,
        conversionRate: 0,
        marketplacePosition: current.length + 1,
      };
      const next = [nextAd, ...current];
      writeMerchantState(next, merchantPaymentMethods);
      return next;
    });
  }, [merchantPaymentMethods]);

  const createMerchantPaymentMethod = useCallback<MockStore["createMerchantPaymentMethod"]>(
    (input) => {
      setMerchantPaymentMethods((current) => {
        const next = [makeMerchantPaymentMethod(current, input), ...current];
        writeMerchantState(merchantAds, next);
        return next;
      });
    },
    [merchantAds],
  );

  const deleteMerchantPaymentMethod = useCallback<MockStore["deleteMerchantPaymentMethod"]>(
    (id) => {
      setMerchantPaymentMethods((current) => {
        const removed = current.find((method) => method.id === id);
        let next = current.filter((method) => method.id !== id);
        if (removed?.isPrimary && next.length > 0) {
          const [first, ...rest] = next;
          next = [{ ...first!, isPrimary: true }, ...rest.map((method) => ({ ...method, isPrimary: false }))];
        }
        writeMerchantState(merchantAds, next);
        return next;
      });
    },
    [merchantAds],
  );

  const toggleMerchantPaymentMethod = useCallback<MockStore["toggleMerchantPaymentMethod"]>(
    (id) => {
      setMerchantPaymentMethods((current) => {
        const next: MerchantPaymentMethod[] = current.map((method) =>
          method.id === id ? { ...method, status: method.status === "active" ? "paused" : "active" } : method,
        );
        writeMerchantState(merchantAds, next);
        return next;
      });
    },
    [merchantAds],
  );

  const setPrimaryMerchantPaymentMethod = useCallback<MockStore["setPrimaryMerchantPaymentMethod"]>(
    (id) => {
      setMerchantPaymentMethods((current) => {
        const next = current.map((method) => ({ ...method, isPrimary: method.id === id }));
        writeMerchantState(merchantAds, next);
        return next;
      });
    },
    [merchantAds],
  );

  const value = useMemo<MockStore>(
    () => ({
      deals,
      traders,
      chatMessages,
      merchantAds,
      merchantPaymentMethods,
      merchantReviews: mockMerchantReviews,
      authState,
      lastDealId,
      login,
      logout,
      setTraderOnline,
      createDeal,
      createDemoDeal,
      advanceClientSentUsdt,
      assignDemoExecutor,
      merchantAcceptDemoDeal,
      merchantMarkRubSent,
      clientConfirmRubReceived,
      resetDemoDealFlow,
      updateDealStatus,
      addDealEvent,
      sendDealChatMessage,
      addAdminNote,
      openDispute,
      cancelDeal,
      completeDeal,
      markSupportReview,
      markRubSent,
      markMerchantProofUploaded,
      updateMerchantAd,
      createMerchantAd,
      createMerchantPaymentMethod,
      deleteMerchantPaymentMethod,
      toggleMerchantPaymentMethod,
      setPrimaryMerchantPaymentMethod,
      resetMockState,
    }),
    [
      addAdminNote,
      addDealEvent,
      advanceClientSentUsdt,
      assignDemoExecutor,
      authState,
      cancelDeal,
      completeDeal,
      clientConfirmRubReceived,
      createDeal,
      createDemoDeal,
      deals,
      chatMessages,
      lastDealId,
      login,
      logout,
      markSupportReview,
      merchantAcceptDemoDeal,
      merchantMarkRubSent,
      markRubSent,
      markMerchantProofUploaded,
      createMerchantAd,
      createMerchantPaymentMethod,
      deleteMerchantPaymentMethod,
      merchantAds,
      merchantPaymentMethods,
      openDispute,
      resetMockState,
      resetDemoDealFlow,
      setPrimaryMerchantPaymentMethod,
      setTraderOnline,
      sendDealChatMessage,
      toggleMerchantPaymentMethod,
      traders,
      updateDealStatus,
      updateMerchantAd,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useMockStore() {
  const store = useContext(StoreContext);
  if (!store) {
    throw new Error("useMockStore must be used inside MockStoreProvider");
  }
  return store;
}

export function getPaymentMethod(id?: string | null) {
  return paymentMethods.find((method) => method.id === id) ?? paymentMethods[0]!;
}

export function getLastDealIdFromStorage() {
  if (!canUseStorage()) return mockDeals[0]?.id ?? null;
  return window.localStorage.getItem(LAST_DEAL_KEY) ?? readJson<Deal[]>(DEALS_KEY, mockDeals)[0]?.id ?? null;
}
