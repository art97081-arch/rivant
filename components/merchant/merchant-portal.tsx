"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock3,
  FileUp,
  Headphones,
  MessageSquareText,
  PlayCircle,
  ShieldAlert,
  Star,
  TimerReset,
  Trash2,
  Upload,
  WalletCards,
  X,
} from "lucide-react";
import type { Deal, DealStatus, MerchantPaymentMethod, PaymentMethod } from "@/lib/types";
import { paymentMethods } from "@/lib/mock-data";
import { isMerchantQueueStatus } from "@/lib/mock-deals";
import { mockAssignedExecutors, mockClientPayoutDetails, prototypeMerchantId } from "@/lib/mock-merchants";
import { useMockStore } from "@/lib/mock-store";
import { type AppTheme, useTheme } from "@/lib/theme";
import {
  cn,
  formatDate,
  formatRub,
  formatSla,
  formatUsdt,
  isActiveStatus,
  riskLabels,
  statusLabels,
} from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/deals/status-chip";
import { DealChat } from "@/components/deals/deal-chat";
import { EventLog } from "@/components/deals/event-log";

const BETA_MERCHANT_ID = "00000000-0000-0000-0000-000000000002";
const USE_BACKEND = process.env.NEXT_PUBLIC_APP_MODE === "backend";

type DataSource = "db" | "mock";

type MerchantApiPaymentDetails = {
  id: string;
  dealId: string;
  clientId: string;
  methodType: PaymentMethod["type"];
  bankName: string | null;
  maskedRecipient: string;
  recipientName: string | null;
  recipientAccount: string | null;
  recipientPhone: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  revealedToMerchantAt: string | null;
  revealed: boolean;
};

type MerchantApiEvent = {
  id: string;
  dealId: string;
  actor: Deal["events"][number]["actor"];
  eventType: Deal["events"][number]["type"];
  payload: Record<string, unknown>;
  createdAt: string;
};

type MerchantApiDeal = {
  id: string;
  clientId: string;
  merchantId: string | null;
  status: DealStatus;
  usdtAmount: number;
  rubAmount: number;
  rate: number;
  paymentMethodId: string | null;
  network: Deal["network"];
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  paymentDetails?: MerchantApiPaymentDetails | null;
  events?: MerchantApiEvent[];
};

type MerchantUiDeal = Deal & {
  backendPaymentDetails?: MerchantApiPaymentDetails | null;
};

type PaymentMethodFormState = {
  bankName: string;
  isAnyBank: boolean;
  type: Extract<PaymentMethod["type"], "sbp" | "card">;
  status: MerchantPaymentMethod["status"];
  minLimitRub: string;
  maxLimitRub: string;
  dailyLimitRub: string;
};

const initialPaymentMethodForm: PaymentMethodFormState = {
  bankName: "",
  isAnyBank: false,
  type: "sbp",
  status: "paused",
  minLimitRub: "5.000",
  maxLimitRub: "150.000",
  dailyLimitRub: "300.000",
};

const russianBanks = [
  "Сбербанк",
  "Т-Банк",
  "Альфа-Банк",
  "ВТБ",
  "Газпромбанк",
  "Райффайзен",
  "Открытие",
  "Россельхозбанк",
  "Промсвязьбанк",
  "Совкомбанк",
  "МКБ",
  "Росбанк",
  "ЮMoney",
  "Почта Банк",
  "Уралсиб",
];

function formatThousandsInput(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("ru-RU").replace(/\s/g, ".");
}

function parseThousandsInput(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) : Number.NaN;
}

function isKnownEventType(value: string): value is Deal["events"][number]["type"] {
  return [
    "deal_created",
    "rate_locked",
    "dispatch_started",
    "executor_assigned",
    "executor_accepted",
    "usdt_received",
    "rub_payout_started",
    "rub_sent",
    "client_confirmation_requested",
    "status_changed",
    "status_transition_blocked",
    "dispute_opened",
    "admin_note_added",
    "admin_status_changed",
    "client_marked_usdt_sent",
    "merchant_accepted",
    "merchant_marked_rub_sent",
    "merchant_uploaded_proof",
    "support_review_started",
    "deal_completed",
    "deal_cancelled",
  ].includes(value);
}

function shortId(id: string | null) {
  if (!id) return "Не назначен";
  return id.length > 12 ? `${id.slice(0, 8)}...${id.slice(-4)}` : id;
}

function paymentMethodFromApi(apiDeal: MerchantApiDeal): PaymentMethod {
  const knownMethod = paymentMethods.find((method) => method.id === apiDeal.paymentMethodId);
  if (knownMethod) return knownMethod;

  const methodType = apiDeal.paymentDetails?.methodType ?? "sbp";
  const bankName = apiDeal.paymentDetails?.bankName ?? "DB payout";
  return {
    id: apiDeal.paymentMethodId ?? `db_${methodType}`,
    name: bankName,
    type: methodType,
  };
}

function eventTitle(eventType: Deal["events"][number]["type"]) {
  if (eventType === "merchant_accepted") return "Исполнитель принял заявку";
  if (eventType === "merchant_marked_rub_sent") return "Исполнитель отправил RUB";
  if (eventType === "status_changed") return "Статус обновлен";
  return eventType.replace(/_/g, " ");
}

function mapMerchantApiDeal(apiDeal: MerchantApiDeal): MerchantUiDeal {
  const paymentMethod = paymentMethodFromApi(apiDeal);
  const createdAt = apiDeal.createdAt;

  return {
    id: apiDeal.id,
    clientId: apiDeal.clientId,
    clientName: `Клиент ${shortId(apiDeal.clientId)}`,
    traderId: apiDeal.merchantId ?? BETA_MERCHANT_ID,
    assignedExecutor: mockAssignedExecutors[0]!,
    direction: "USDT_RUB",
    usdtAmount: apiDeal.usdtAmount,
    rubAmount: apiDeal.rubAmount,
    rate: apiDeal.rate,
    network: apiDeal.network,
    paymentMethod,
    status: apiDeal.status,
    createdAt,
    updatedAt: apiDeal.updatedAt,
    expiresAt: apiDeal.expiresAt ?? new Date(new Date(createdAt).getTime() + 3 * 60 * 60 * 1000).toISOString(),
    events: (apiDeal.events ?? []).map((event) => {
      const type = isKnownEventType(event.eventType) ? event.eventType : "status_changed";
      const title = typeof event.payload.title === "string" ? event.payload.title : eventTitle(type);
      const description =
        typeof event.payload.description === "string" ? event.payload.description : `Backend event ${event.eventType}.`;

      return {
        id: event.id,
        dealId: event.dealId,
        type,
        title,
        description,
        actor: event.actor,
        createdAt: event.createdAt,
      };
    }),
    riskFlags: [],
    adminNotes: [],
    backendPaymentDetails: apiDeal.paymentDetails ?? null,
  };
}

function clientDetailsForDeal(deal: Deal) {
  const paymentDetails = (deal as MerchantUiDeal).backendPaymentDetails;
  if (!paymentDetails?.revealed) return mockClientPayoutDetails;

  return {
    maskedName: `Клиент ${shortId(paymentDetails.clientId)}`,
    bank: paymentDetails.bankName ?? deal.paymentMethod.name,
    receiver: paymentDetails.recipientName ?? paymentDetails.maskedRecipient,
    account: paymentDetails.recipientAccount ?? paymentDetails.maskedRecipient,
    sbpPhone: paymentDetails.recipientPhone ?? "не указан",
    comment:
      typeof paymentDetails.metadata.comment === "string"
        ? paymentDetails.metadata.comment
        : "Без комментария к платежу",
  };
}

const notifications = [
  { id: "n1", title: "Новый спор по заявке", text: "RVNT-250518-5A1F", time: "2 мин назад", tone: "red" },
  { id: "n2", title: "Дедлайн через 30 минут", text: "RVNT-250518-9F8A", time: "5 мин назад", tone: "amber" },
  { id: "n3", title: "Выплата выполнена", text: "RVNT-250518-8G7H", time: "18 мин назад", tone: "blue" },
  { id: "n4", title: "Заявка завершена", text: "RVNT-250518-0J1K", time: "32 мин назад", tone: "green" },
  { id: "n5", title: "Системное уведомление", text: "Плановые работы", time: "1 ч назад", tone: "blue" },
];

const dashboardTasks = [
  {
    id: "RVNT-250518-9F8A",
    created: "10:32",
    action: "Подтвердить реквизиты",
    description: "Проверьте реквизиты получателя",
    deadline: "14:32",
    timeLeft: "через 23 мин",
    amount: "245 300,00 ₽",
    priority: "Высокий",
    priorityTone: "red",
    cta: "Подтвердить",
  },
  {
    id: "RVNT-250518-7B3C",
    created: "10:15",
    action: "Принять заявку",
    description: "Назначена на вас диспетчером",
    deadline: "11:05",
    timeLeft: "через 56 мин",
    amount: "182 900,00 ₽",
    priority: "Средний",
    priorityTone: "amber",
    cta: "Принять",
  },
  {
    id: "RVNT-250518-6D2E",
    created: "09:58",
    action: "Загрузить чек/подтверждение",
    description: "Отправьте подтверждение оплаты",
    deadline: "12:10",
    timeLeft: "через 2 ч 1 мин",
    amount: "96 450,00 ₽",
    priority: "Средний",
    priorityTone: "amber",
    cta: "Загрузить",
  },
  {
    id: "RVNT-250518-5A1F",
    created: "09:41",
    action: "Уточнить информацию",
    description: "Запрос дополнительной информации",
    deadline: "11:20",
    timeLeft: "через 1 ч 11 мин",
    amount: "73 200,00 ₽",
    priority: "Средний",
    priorityTone: "amber",
    cta: "Уточнить",
  },
  {
    id: "RVNT-250518-4C9B",
    created: "09:35",
    action: "Решение по спору",
    description: "Спор: оплата не получена",
    deadline: "13:00",
    timeLeft: "через 2 ч 51 мин",
    amount: "58 750,00 ₽",
    priority: "Высокий",
    priorityTone: "red",
    cta: "Рассмотреть",
  },
  {
    id: "RVNT-250518-3E7D",
    created: "09:12",
    action: "Принять заявку",
    description: "Назначена на вас диспетчером",
    deadline: "11:45",
    timeLeft: "через 1 ч 36 мин",
    amount: "37 800,00 ₽",
    priority: "Низкий",
    priorityTone: "green",
    cta: "Принять",
  },
  {
    id: "RVNT-250518-2B6A",
    created: "08:50",
    action: "Подтвердить реквизиты",
    description: "Проверьте данные получателя",
    deadline: "10:50",
    timeLeft: "через 41 мин",
    amount: "26 400,00 ₽",
    priority: "Низкий",
    priorityTone: "green",
    cta: "Подтвердить",
  },
  {
    id: "RVNT-250518-1D4F",
    created: "08:30",
    action: "Загрузить чек/подтверждение",
    description: "Отправьте подтверждение оплаты",
    deadline: "11:15",
    timeLeft: "через 1 ч 6 мин",
    amount: "14 250,00 ₽",
    priority: "Низкий",
    priorityTone: "green",
    cta: "Загрузить",
  },
];

const reserveRows = [
  { label: "Сбербанк", value: "856 240 ₽", percent: 39, tone: "green" },
  { label: "Т-Банк", value: "612 500 ₽", percent: 28, tone: "amber" },
  { label: "Альфа-Банк", value: "402 300 ₽", percent: 19, tone: "red" },
  { label: "ВТБ", value: "285 740 ₽", percent: 13, tone: "blue" },
  { label: "Открытие", value: "—", percent: 0, tone: "gray" },
];

const merchantProfile = {
  code: "Исполнитель R-204",
  level: "Verified",
  verification: "Проверен Rivant",
  connectedAt: "12.02.2026",
  repeatedClients: "31%",
  positiveReviews: "96%",
  negativeReviews: "4%",
};

function useMerchantData() {
  const store = useMockStore();
  const merchant = store.traders.find((item) => item.id === prototypeMerchantId) ?? store.traders[0]!;
  const [dbDeals, setDbDeals] = useState<MerchantUiDeal[] | null>(null);
  const [dataSource, setDataSource] = useState<DataSource>("mock");
  const [backendLoading, setBackendLoading] = useState(true);
  const [backendBusy, setBackendBusy] = useState(false);
  const [backendMessage, setBackendMessage] = useState("");

  const loadMerchantDeals = useCallback(async () => {
    if (!USE_BACKEND) {
      setDbDeals(null);
      setDataSource("mock");
      setBackendMessage("");
      setBackendLoading(false);
      return;
    }

    setBackendLoading(true);
    try {
      const response = await fetch("/api/merchant/deals", {
        headers: {
          "x-rivant-merchant-id": BETA_MERCHANT_ID,
        },
      });
      const payload = (await response.json().catch(() => ({}))) as { deals?: MerchantApiDeal[]; error?: string };

      if (!response.ok || !payload.deals) {
        throw new Error(payload.error ?? `Merchant deals API failed with status ${response.status}`);
      }

      setDbDeals(payload.deals.map(mapMerchantApiDeal));
      setDataSource("db");
      setBackendMessage("");
    } catch (caughtError) {
      console.warn("[Rivant merchant] backend deals unavailable", caughtError);
      setDbDeals(null);
      setDataSource("mock");
      setBackendMessage("DB merchant API недоступен.");
    } finally {
      setBackendLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMerchantDeals();
  }, [loadMerchantDeals]);

  const refreshDbDeal = useCallback(async (dealId: string) => {
    const response = await fetch(`/api/merchant/deals/${encodeURIComponent(dealId)}`, {
      headers: {
        "x-rivant-merchant-id": BETA_MERCHANT_ID,
      },
    });
    const payload = (await response.json().catch(() => ({}))) as { deal?: MerchantApiDeal; error?: string };

    if (!response.ok || !payload.deal) {
      throw new Error(payload.error ?? `Merchant deal API failed with status ${response.status}`);
    }

    const nextDeal = mapMerchantApiDeal(payload.deal);
    setDbDeals((current) => {
      const list = current ?? [];
      return list.some((deal) => deal.id === nextDeal.id)
        ? list.map((deal) => (deal.id === nextDeal.id ? nextDeal : deal))
        : [nextDeal, ...list];
    });
    return nextDeal;
  }, []);

  const merchantAcceptDeal = useCallback(
    async (dealId: string) => {
      if (dataSource !== "db") return store.merchantAcceptDemoDeal(dealId);

      setBackendBusy(true);
      try {
        const response = await fetch(`/api/merchant/deals/${encodeURIComponent(dealId)}/accept`, {
          method: "POST",
          headers: {
            "x-rivant-merchant-id": BETA_MERCHANT_ID,
          },
        });
        const payload = (await response.json().catch(() => ({}))) as { deal?: MerchantApiDeal; error?: string };
        if (!response.ok || !payload.deal) {
          throw new Error(payload.error ?? `Merchant accept API failed with status ${response.status}`);
        }
        const nextDeal = mapMerchantApiDeal(payload.deal);
        setDbDeals((current) => (current ?? []).map((deal) => (deal.id === dealId ? nextDeal : deal)));
        return true;
      } catch (caughtError) {
        console.error("[Rivant merchant] failed to accept DB deal", caughtError);
        setBackendMessage(caughtError instanceof Error ? caughtError.message : "Не удалось принять DB-сделку.");
        return false;
      } finally {
        setBackendBusy(false);
      }
    },
    [dataSource, store],
  );

  const merchantMarkPaid = useCallback(
    async (dealId: string) => {
      if (dataSource !== "db") return store.markRubSent(dealId);

      setBackendBusy(true);
      try {
        const response = await fetch(`/api/merchant/deals/${encodeURIComponent(dealId)}/mark-paid`, {
          method: "POST",
          headers: {
            "x-rivant-merchant-id": BETA_MERCHANT_ID,
          },
        });
        const payload = (await response.json().catch(() => ({}))) as { deal?: MerchantApiDeal; error?: string };
        if (!response.ok || !payload.deal) {
          throw new Error(payload.error ?? `Merchant mark-paid API failed with status ${response.status}`);
        }
        const nextDeal = mapMerchantApiDeal(payload.deal);
        setDbDeals((current) => (current ?? []).map((deal) => (deal.id === dealId ? nextDeal : deal)));
        return true;
      } catch (caughtError) {
        console.error("[Rivant merchant] failed to mark DB deal paid", caughtError);
        setBackendMessage(caughtError instanceof Error ? caughtError.message : "Не удалось отметить RUB-выплату.");
        return false;
      } finally {
        setBackendBusy(false);
      }
    },
    [dataSource, store],
  );

  const deals =
    dataSource === "db" && dbDeals
      ? dbDeals
      : store.deals.filter((deal) => deal.traderId === merchant.id && isMerchantQueueStatus(deal.status));
  const methods = store.merchantPaymentMethods.filter((method) => method.merchantId === merchant.id);
  const completed = deals.filter((deal) => deal.status === "completed");
  const active = deals.filter((deal) => isActiveStatus(deal.status));
  const disputes = deals.filter((deal) => deal.status === "dispute_opened");
  const waitingMe = deals.filter((deal) =>
    ["executor_assigned", "executor_accepted", "usdt_received", "rub_payout_in_progress", "dispute_opened"].includes(
      deal.status,
    ),
  );
  const turnover = completed.reduce((sum, deal) => sum + deal.rubAmount, 0);
  const usdtReceivable = active.reduce((sum, deal) => sum + deal.usdtAmount, 0);
  const reserve = methods.reduce((sum, method) => sum + method.reserveRub, 0);

  return {
    ...store,
    merchant,
    merchantDeals: deals,
    dataSource,
    backendLoading,
    backendBusy,
    backendMessage,
    loadMerchantDeals,
    refreshDbDeal,
    merchantAcceptDeal,
    merchantMarkPaid,
    methods,
    completed,
    active,
    disputes,
    waitingMe,
    turnover,
    usdtReceivable,
    reserve,
  };
}

export function MerchantDashboard() {
  const {
    waitingMe,
    dataSource,
    backendLoading,
    backendBusy,
    backendMessage,
    loadMerchantDeals,
    merchantAcceptDeal,
    merchantMarkPaid,
    openDispute,
    cancelDeal,
  } = useMerchantData();

  return (
    <MerchantSurface compact>
      <div className="merchant-status-ribbon">
        <RibbonMetric label="Статус" value="Online" dot />
        <RibbonMetric label="Уровень" value="Verified" accent="blue" />
        <RibbonMetric label="Выплаты доступны" value="512 840,23 ₽" accent="green" />
        <RibbonMetric label="Нагрузка" value="68%" progress={68} />
        <RibbonMetric label="Среднее время выплаты" value="18 мин" accent="green" />
        <RibbonMetric label="Успешность" value="98,42%" accent="green" />
        <RibbonMetric label="Доля споров" value="0,32%" accent="red" />
        <RibbonMetric label="Оборот за сегодня" value="12 842 530,00 ₽" />
        <RibbonMetric label="Резерв (RUB)" value="2 156 780,45 ₽" />
        <RibbonMetric label="К получению (USDT)" value="8 542,65" accent="blue" />
        <RibbonMetric label="Активные заявки" value="47" accent="blue" />
      </div>

      <div className="merchant-reference-grid">
        <div className="merchant-reference-left">
          <div className="merchant-metrics reference">
            <Metric label="Новые назначения" value={12} hint="+3 за час" icon={<WalletCards size={18} />} />
            <Metric label="Ожидают принятия" value={18} hint="+5 за час" tone="amber" icon={<TimerReset size={18} />} />
            <Metric label="В работе" value={27} hint="+2 за час" icon={<PlayCircle size={18} />} />
            <Metric label="Ожидают оплаты" value={15} hint="-1 за час" tone="violet" icon={<Clock3 size={18} />} />
            <Metric label="Споры" value={3} hint="+1 за час" tone="red" icon={<ShieldAlert size={18} />} />
            <Metric
              label="Завершено сегодня"
              value={156}
              hint="+18% к вчера"
              tone="green"
              icon={<CheckCircle2 size={18} />}
            />
            <Metric
              label="Оборот сегодня"
              value="12 842 530 ₽"
              hint="+21% к вчера"
              tone="blue"
              icon={<Banknote size={18} />}
            />
          </div>

          <Panel
            title="Требуют действия"
            action={
              <div className="merchant-panel-actions">
                <span className="merchant-count-pill">{waitingMe.length}</span>
                <button className="merchant-filter-button">Фильтры</button>
                {USE_BACKEND ? (
                  <button
                    className="merchant-refresh-button"
                    onClick={() => void loadMerchantDeals()}
                    disabled={backendLoading || backendBusy}
                  >
                    ↻
                  </button>
                ) : null}
              </div>
            }
          >
            <div className="mb-3 text-xs font-bold text-slate-500">
              Источник: {dataSource === "db" ? "Backend beta" : "локальный mock store"}
              {backendMessage ? ` · ${backendMessage}` : ""}
            </div>
            <MerchantDealTable
              rows={waitingMe}
              mode="todo"
              onAccept={(dealId) => void merchantAcceptDeal(dealId)}
              onMarkPaid={(dealId) => void merchantMarkPaid(dealId)}
              onCancel={(dealId) => cancelDeal(dealId, "trader")}
              onOpenDispute={(dealId) => openDispute(dealId, "trader")}
              busy={backendBusy}
            />
          </Panel>
        </div>

        <div className="merchant-reference-right">
          <NotificationCenter />
          <ReservePanel />
          <PriorityPanel />
        </div>
      </div>
    </MerchantSurface>
  );
}

export function MerchantRequestsPage() {
  const { merchantDeals, merchantAcceptDeal, merchantMarkPaid, openDispute, cancelDeal, backendBusy } =
    useMerchantData();
  const [tab, setTab] = useState<OrdersTab>("all");
  const tabs: { key: OrdersTab; label: string }[] = [
    { key: "all", label: "Все" },
    { key: "new", label: "Новые" },
    { key: "mine", label: "Ожидают меня" },
    { key: "active", label: "В работе" },
    { key: "client", label: "Ожидают клиента" },
    { key: "completed", label: "Завершенные" },
    { key: "disputes", label: "Споры" },
    { key: "expired", label: "Просроченные" },
  ];
  const rows = filterMerchantWorkRows(merchantDeals, tab);

  return (
    <MerchantSurface>
      <PageHead
        title="Заявки"
        text="Единая рабочая очередь мерчанта: новые назначения, активные выплаты, споры, завершенные и просроченные операции."
      />
      <Panel title="Фильтры" action={<span className="merchant-muted">статус · риск · банк · дедлайн</span>}>
        <div className="merchant-tabs">
          {tabs.map((item) => (
            <button
              key={item.key}
              className={cn("merchant-tab", tab === item.key && "active")}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </Panel>
      <Panel title="Вся работа">
        <MerchantDealTable
          rows={rows}
          mode="requests"
          onAccept={(dealId) => void merchantAcceptDeal(dealId)}
          onMarkPaid={(dealId) => void merchantMarkPaid(dealId)}
          onCancel={(dealId) => cancelDeal(dealId, "trader")}
          onOpenDispute={(dealId) => openDispute(dealId, "trader")}
          busy={backendBusy}
        />
      </Panel>
    </MerchantSurface>
  );
}

type OrdersTab = "all" | "new" | "mine" | "active" | "client" | "completed" | "disputes" | "expired";

function filterMerchantWorkRows(merchantDeals: Deal[], tab: OrdersTab) {
  return merchantDeals.filter((deal) => {
    if (tab === "new") return deal.status === "executor_assigned";
    if (tab === "mine")
      return ["executor_assigned", "usdt_received", "rub_payout_in_progress", "dispute_opened"].includes(deal.status);
    if (tab === "active") return isActiveStatus(deal.status);
    if (tab === "client") return ["rub_sent", "waiting_client_confirmation"].includes(deal.status);
    if (tab === "completed") return deal.status === "completed";
    if (tab === "disputes") return deal.status === "dispute_opened";
    if (tab === "expired") return deal.status === "expired" || deal.riskFlags.includes("sla_overdue");
    return true;
  });
}

export function MerchantDealRoom({ id }: { id: string }) {
  const {
    merchantDeals,
    dataSource,
    backendBusy,
    backendMessage,
    refreshDbDeal,
    merchantAcceptDeal,
    merchantMarkPaid,
    cancelDeal,
    openDispute,
    markSupportReview,
    markMerchantProofUploaded,
  } = useMerchantData();
  const [proofJustUploaded, setProofJustUploaded] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailMessage, setDetailMessage] = useState("");
  const [dbDealDetail, setDbDealDetail] = useState<MerchantUiDeal | null>(null);

  useEffect(() => {
    if (dataSource !== "db") {
      setDbDealDetail(null);
      setDetailMessage("");
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    refreshDbDeal(id)
      .then((deal) => {
        if (!cancelled) setDbDealDetail(deal);
      })
      .catch((caughtError) => {
        console.warn("[Rivant merchant] backend deal detail unavailable", caughtError);
        if (!cancelled) {
          setDbDealDetail(null);
          setDetailMessage(caughtError instanceof Error ? caughtError.message : "DB-сделка недоступна.");
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dataSource, id, refreshDbDeal]);

  const deal = merchantDeals.find((item) => item.id === id);
  const activeDeal = dataSource === "db" ? (dbDealDetail ?? deal) : deal;

  if (!activeDeal) {
    return (
      <MerchantSurface>
        <Panel title="Сделка не найдена">
          <p className="merchant-muted">Исполнитель видит только свои назначенные заявки.</p>
        </Panel>
      </MerchantSurface>
    );
  }

  const canAccept = activeDeal.status === "executor_assigned" || activeDeal.status === "usdt_received";
  const accepted = !["executor_assigned", "dispatching_executor", "usdt_received"].includes(activeDeal.status);
  const canPay = activeDeal.status === "rub_payout_in_progress";
  const proofIsUploaded = activeDeal.events.some((event) => event.type === "merchant_uploaded_proof");
  const canUploadProof = dataSource !== "db" && !proofIsUploaded && activeDeal.status === "rub_sent";
  const showDisabledPayment = !canPay && !["completed", "cancelled", "dispute_opened"].includes(activeDeal.status);
  const revealedDetails = clientDetailsForDeal(activeDeal);

  return (
    <MerchantSurface>
      <div className="merchant-deal-hero">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2>{activeDeal.id}</h2>
            <StatusChip status={activeDeal.status} />
            {activeDeal.riskFlags.map((flag) => (
              <span key={flag} className="merchant-chip red">
                {riskLabels[flag]}
              </span>
            ))}
          </div>
          <p>
            Deal Room исполнителя. Реквизиты клиента скрыты до принятия заявки.
            {dataSource === "db" ? " Источник: Supabase DB." : ""}
          </p>
        </div>
        <div className="merchant-amounts">
          <Amount label="RUB к выплате" value={formatRub(activeDeal.rubAmount)} />
          <Amount label="USDT к получению" value={formatUsdt(activeDeal.usdtAmount)} />
          <Amount label="Удержание Rivant" value="рассчитывается сервером" />
        </div>
      </div>

      <div className="merchant-grid-main">
        <div className="space-y-4">
          <Panel
            title="Что сделать сейчас"
            action={<span className="merchant-chip amber">SLA {formatSla(activeDeal.expiresAt)}</span>}
          >
            <div className="merchant-next-action">
              <div>
                <h3>{merchantActionTitle(activeDeal.status)}</h3>
                <p>
                  {accepted
                    ? "Проверьте сумму, реквизиты и загрузите чек после выплаты."
                    : "Примите заявку, чтобы Rivant открыл только необходимые реквизиты для выплаты."}
                </p>
                {detailLoading || backendMessage || detailMessage ? (
                  <p className="mt-2 text-xs">
                    {detailLoading ? "Загружаем DB-сделку..." : detailMessage || backendMessage}
                  </p>
                ) : null}
              </div>
              <div className="merchant-action-stack">
                {canAccept ? (
                  <>
                    <Button onClick={() => void merchantAcceptDeal(activeDeal.id)} disabled={backendBusy}>
                      Принять заявку
                    </Button>
                    {activeDeal.status === "executor_assigned" && dataSource !== "db" ? (
                      <Button variant="danger" onClick={() => cancelDeal(activeDeal.id, "trader")}>
                        Отклонить
                      </Button>
                    ) : null}
                  </>
                ) : null}
                {canPay ? (
                  <Button variant="success" onClick={() => void merchantMarkPaid(activeDeal.id)} disabled={backendBusy}>
                    RUB отправлены
                  </Button>
                ) : null}
                {showDisabledPayment ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-700">
                    <Button variant="secondary" disabled>
                      RUB отправлены
                    </Button>
                    <div className="mt-2">Доступно после получения USDT и принятия заявки.</div>
                  </div>
                ) : null}
                <Button
                  variant="secondary"
                  disabled={!canUploadProof}
                  onClick={() => {
                    if (!canUploadProof) return;
                    setProofJustUploaded(true);
                    markMerchantProofUploaded(activeDeal.id);
                  }}
                >
                  <Upload size={16} />
                  Загрузить чек
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => markSupportReview(activeDeal.id)}
                  disabled={dataSource === "db"}
                >
                  Передать в поддержку
                </Button>
                <Button
                  variant="danger"
                  onClick={() => openDispute(activeDeal.id, "trader")}
                  disabled={dataSource === "db"}
                >
                  Открыть спор
                </Button>
              </div>
            </div>
            {proofJustUploaded || proofIsUploaded ? (
              <div className="merchant-proof">
                <FileUp size={17} /> Чек загружен: proof-{activeDeal.id}.png
              </div>
            ) : null}
          </Panel>

          <Panel title={accepted ? "Реквизиты клиента" : "Реквизиты скрыты"}>
            {accepted ? (
              <div className="merchant-details-grid">
                <Detail label="Получатель" value={revealedDetails.receiver} compactValue />
                <Detail label="Банк" value={revealedDetails.bank} compactValue />
                <Detail label="Счет/карта" value={revealedDetails.account} />
                <Detail label="СБП" value={revealedDetails.sbpPhone} />
                <Detail label="Комментарий" value={revealedDetails.comment} />
                <Detail label="Идентификатор" value={revealedDetails.maskedName} />
              </div>
            ) : (
              <p className="merchant-warning">
                До принятия доступны только сумма, метод, банк и SLA. Клиентские реквизиты не раскрываются.
              </p>
            )}
          </Panel>

          <Panel title="Параметры сделки">
            <div className="merchant-details-grid">
              <Detail label="Метод выплаты" value={activeDeal.paymentMethod.name} />
              <Detail label="Банк" value={bankForDeal(activeDeal)} />
              <Detail label="Таймер принятия" value={formatSla(activeDeal.expiresAt)} />
              <Detail label="Таймер оплаты" value={accepted ? "18 мин" : "после принятия"} />
              <Detail
                label="Риск"
                value={
                  activeDeal.riskFlags.length ? activeDeal.riskFlags.map((flag) => riskLabels[flag]).join(", ") : "нет"
                }
              />
              <Detail label="Следующий шаг" value={merchantActionTitle(activeDeal.status)} />
              <Detail label="Event log" value="действия логируются" />
            </div>
          </Panel>

          <Panel title="История событий">
            <div className="merchant-event-log">
              <EventLog events={activeDeal.events} />
            </div>
          </Panel>
        </div>
        <div className="merchant-chat-column space-y-4">
          <DealChat deal={activeDeal} surface="merchant" />
          <Panel title="Поддержка">
            <div className="merchant-support-actions">
              <Button variant="secondary">
                <MessageSquareText size={16} />
                Открыть чат
              </Button>
              <Button variant="secondary">
                <Headphones size={16} />
                Обращение
              </Button>
            </div>
          </Panel>
        </div>
      </div>
    </MerchantSurface>
  );
}

export function MerchantPaymentsView() {
  const { theme } = useTheme();
  const {
    methods,
    createMerchantPaymentMethod,
    deleteMerchantPaymentMethod,
    toggleMerchantPaymentMethod,
    setPrimaryMerchantPaymentMethod,
  } = useMerchantData();
  const [isAddMethodOpen, setIsAddMethodOpen] = useState(false);
  const [methodPendingDelete, setMethodPendingDelete] = useState<MerchantPaymentMethod | null>(null);
  const [methodForm, setMethodForm] = useState<PaymentMethodFormState>(initialPaymentMethodForm);
  const [methodFormError, setMethodFormError] = useState("");

  const updateMethodForm = <K extends keyof PaymentMethodFormState>(field: K, value: PaymentMethodFormState[K]) => {
    setMethodForm((current) => ({ ...current, [field]: value }));
    if (methodFormError) setMethodFormError("");
  };

  const setAnyBankMethod = () => {
    setMethodForm((current) => ({ ...current, bankName: "Любой банк", isAnyBank: true }));
    if (methodFormError) setMethodFormError("");
  };

  const closeAddMethodModal = () => {
    setIsAddMethodOpen(false);
    setMethodForm(initialPaymentMethodForm);
    setMethodFormError("");
  };

  const submitPaymentMethod = () => {
    const bankName = methodForm.isAnyBank ? "Любой банк" : methodForm.bankName.trim();
    const minLimitRub = parseThousandsInput(methodForm.minLimitRub);
    const maxLimitRub = parseThousandsInput(methodForm.maxLimitRub);
    const dailyLimitRub = parseThousandsInput(methodForm.dailyLimitRub);
    const reserveRub = 0;
    const averagePayoutMinutes = 15;

    if (!bankName) {
      setMethodFormError("Выберите банк или нажмите «Любой банк».");
      return;
    }
    if (!Number.isFinite(minLimitRub) || !Number.isFinite(maxLimitRub) || !Number.isFinite(dailyLimitRub)) {
      setMethodFormError("Заполните числовые поля корректными значениями.");
      return;
    }
    if (minLimitRub <= 0 || maxLimitRub < minLimitRub || dailyLimitRub < maxLimitRub) {
      setMethodFormError("Проверьте лимиты: максимум должен быть выше минимума, дневной лимит — не ниже максимума.");
      return;
    }
    createMerchantPaymentMethod({
      name: bankName,
      type: methodForm.type,
      status: methodForm.status,
      minLimitRub,
      maxLimitRub,
      dailyLimitRub,
      reserveRub,
      averagePayoutMinutes,
    });
    closeAddMethodModal();
  };

  return (
    <MerchantSurface>
      <PageHead
        title="Методы"
        text="Методы выплаты используются внутри назначенной сделки и не публикуются клиенту напрямую."
        action={
          <Button variant="secondary" onClick={() => setIsAddMethodOpen(true)}>
            Добавить метод
          </Button>
        }
      />
      <div className="merchant-method-grid">
        {methods.map((method) => (
          <PaymentMethodCard
            key={method.id}
            method={method}
            onToggle={() => toggleMerchantPaymentMethod(method.id)}
            onPrimary={() => setPrimaryMerchantPaymentMethod(method.id)}
            onDelete={() => setMethodPendingDelete(method)}
          />
        ))}
      </div>
      {isAddMethodOpen ? (
        <AddPaymentMethodModal
          theme={theme}
          form={methodForm}
          error={methodFormError}
          onChange={updateMethodForm}
          onAnyBank={setAnyBankMethod}
          onClose={closeAddMethodModal}
          onSubmit={submitPaymentMethod}
        />
      ) : null}
      {methodPendingDelete ? (
        <DeletePaymentMethodModal
          theme={theme}
          method={methodPendingDelete}
          onClose={() => setMethodPendingDelete(null)}
          onConfirm={() => {
            deleteMerchantPaymentMethod(methodPendingDelete.id);
            setMethodPendingDelete(null);
          }}
        />
      ) : null}
    </MerchantSurface>
  );
}

export function MerchantLimitsView() {
  const { merchant, methods, active, reserve } = useMerchantData();
  return (
    <MerchantSurface>
      <PageHead
        title="Лимиты и доступность"
        text="MVP-настройки доступности, резервов и dispatch priority. Production enforcement остается backend-side."
      />
      <div className="merchant-four-grid">
        <Panel title="Доступность">
          <SettingRows
            rows={[
              ["Статус", merchant.isOnline ? "online" : "offline"],
              ["Принимаю заявки", "да"],
              ["Пауза", "выключена"],
              ["Расписание", "10:00-23:00 МСК"],
            ]}
          />
        </Panel>
        <Panel title="Лимиты">
          <SettingRows
            rows={[
              ["Min RUB", formatRub(merchant.minLimitRub)],
              ["Max RUB", formatRub(merchant.maxLimitRub)],
              ["Дневной лимит", formatRub(2600000)],
              ["Активные заявки", `${active.length}/6`],
            ]}
          />
        </Panel>
        <Panel title="Резерв">
          <SettingRows
            rows={[
              ["Общий RUB-резерв", formatRub(reserve)],
              ["Доступно сейчас", formatRub(Math.max(0, reserve - 410000))],
              ["Занято в сделках", formatRub(410000)],
              ["Банков", String(methods.length)],
            ]}
          />
        </Panel>
        <Panel title="Dispatch priority">
          <SettingRows
            rows={[
              ["Уровень", merchantProfile.level],
              ["Рейтинг исполнения", "86/100"],
              ["Среднее время", `${merchant.avgSpeedMinutes} мин`],
              ["Коэффициент нагрузки", "0.42"],
            ]}
          />
        </Panel>
      </div>
      <Panel title="Резерв по банкам">
        <MiniBars items={methods.map((method) => ({ label: method.paymentMethod.name, value: method.reserveRub }))} />
      </Panel>
    </MerchantSurface>
  );
}

export function MerchantDisputesView() {
  const { disputes } = useMerchantData();
  return (
    <MerchantSurface>
      <PageHead
        title="Споры"
        text="Арбитражная очередь исполнителя: чек, ответ, чат, системные события и действия поддержки."
      />
      <Panel title="Открытые споры">
        <div className="merchant-table-wrap">
          <table className="merchant-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Дата</th>
                <th>Причина</th>
                <th>Сумма</th>
                <th>Статус</th>
                <th>Клиентское подтверждение</th>
                <th>Чек</th>
                <th>Ответ трейдера</th>
                <th>Арбитр</th>
                <th>Действие</th>
              </tr>
            </thead>
            <tbody>
              {disputes.map((deal) => (
                <tr key={deal.id}>
                  <td>{deal.id}</td>
                  <td>{formatDate(deal.updatedAt)}</td>
                  <td>Задержка выплаты</td>
                  <td>{formatRub(deal.rubAmount)}</td>
                  <td>
                    <StatusChip status={deal.status} />
                  </td>
                  <td>ожидается</td>
                  <td>запрошен</td>
                  <td>нужен ответ</td>
                  <td>Rivant</td>
                  <td>
                    <LinkButton href={`/merchant/deals/${deal.id}`}>Открыть</LinkButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {disputes[0] ? (
        <Panel title="Карточка спора">
          <DisputeCard deal={disputes[0]} />
        </Panel>
      ) : null}
    </MerchantSurface>
  );
}

export function MerchantReviewsView() {
  const { merchant, merchantReviews } = useMerchantData();
  return (
    <MerchantSurface>
      <PageHead title="Отзывы" text="Репутация исполнителя без раскрытия клиентских персональных данных." />
      <div className="merchant-metrics">
        <Metric label="Success rate" value={`${merchant.successRate}%`} tone="green" icon={<Star size={18} />} />
        <Metric label="Dispute rate" value="0.8%" icon={<ShieldAlert size={18} />} />
        <Metric label="Среднее время выплаты" value={`${merchant.avgSpeedMinutes} мин`} icon={<Clock3 size={18} />} />
        <Metric
          label="Завершенные сделки"
          value={merchant.completedDeals.toLocaleString("ru-RU")}
          icon={<CheckCircle2 size={18} />}
        />
        <Metric label="Повторные клиенты" value={merchantProfile.repeatedClients} />
        <Metric label="Положительные" value={merchantProfile.positiveReviews} tone="green" />
        <Metric label="Отрицательные" value={merchantProfile.negativeReviews} tone="red" />
      </div>
      <Panel title="Список отзывов">
        <div className="merchant-review-list">
          {merchantReviews
            .filter((review) => review.merchantId === merchant.id)
            .map((review) => (
              <div key={review.id} className="merchant-review">
                <div>
                  <strong>{formatDate(review.createdAt)}</strong>
                  <span>Сделка #{review.id.replace("review_", "RV-")}</span>
                </div>
                <div>{review.rating} ★</div>
                <p>{review.text}</p>
                <span className="merchant-chip green">завершена · сумма диапазоном</span>
              </div>
            ))}
        </div>
      </Panel>
    </MerchantSurface>
  );
}

export function MerchantAnalyticsView() {
  const { completed, turnover, usdtReceivable, merchantDeals } = useMerchantData();
  return (
    <MerchantSurface>
      <PageHead
        title="Аналитика"
        text="Performance исполнителя: оборот, скорость, споры, просрочки и нагрузка по каналам."
      />
      <div className="merchant-metrics">
        <Metric label="Оборот RUB" value={formatRub(turnover)} tone="green" />
        <Metric label="USDT получено" value={formatUsdt(usdtReceivable + 2500)} />
        <Metric label="Завершено сделок" value={completed.length} tone="green" />
        <Metric label="Среднее принятие" value="1 мин 42 сек" />
        <Metric label="Средняя выплата" value="11 мин" />
        <Metric label="Success rate" value="98.7%" tone="green" />
        <Metric label="Dispute rate" value="0.8%" />
        <Metric
          label="Просрочки"
          value={merchantDeals.filter((deal) => deal.riskFlags.includes("sla_overdue")).length}
          tone="red"
        />
      </div>
      <div className="merchant-grid-main">
        <Panel title="Нагрузка по часам">
          <MiniBars items={[9, 14, 21, 18, 12, 7].map((value, index) => ({ label: `${10 + index}:00`, value }))} />
        </Panel>
        <Panel title="Банки по объему">
          <MiniBars
            items={[
              { label: "СБП", value: 820000 },
              { label: "Сбер", value: 640000 },
              { label: "Т-Банк", value: 260000 },
              { label: "Другой банк", value: 360000 },
            ]}
          />
        </Panel>
      </div>
    </MerchantSurface>
  );
}

export function MerchantProfileView() {
  const { merchant, methods, active, reserve } = useMerchantData();
  return (
    <MerchantSurface>
      <PageHead
        title="Профиль исполнителя"
        text="Внутренний профиль Merchant Portal. Клиент видит только обезличенный код исполнителя."
      />
      <Panel title={merchantProfile.code}>
        <div className="merchant-profile-grid">
          <Detail label="Уровень" value={merchantProfile.level} />
          <Detail label="Статус проверки" value={merchantProfile.verification} />
          <Detail label="Success rate" value={`${merchant.successRate}%`} />
          <Detail label="Dispute rate" value="0.8%" />
          <Detail label="Среднее время выплаты" value={`${merchant.avgSpeedMinutes} мин`} />
          <Detail label="Завершенные сделки" value={merchant.completedDeals.toLocaleString("ru-RU")} />
          <Detail
            label="Активные методы"
            value={methods.filter((method) => method.status === "active").length.toString()}
          />
          <Detail label="Лимиты" value={`${formatRub(merchant.minLimitRub)} - ${formatRub(merchant.maxLimitRub)}`} />
          <Detail label="Дата подключения" value={merchantProfile.connectedAt} />
        </div>
      </Panel>
      <div className="merchant-four-grid">
        <Panel title="Доступность">
          <SettingRows
            rows={[
              ["Статус", merchant.isOnline ? "online" : "offline"],
              ["Принимаю заявки", "да"],
              ["Пауза", "выключена"],
              ["Расписание", "10:00-23:00 МСК"],
            ]}
          />
        </Panel>
        <Panel title="Лимиты">
          <SettingRows
            rows={[
              ["Min RUB", formatRub(merchant.minLimitRub)],
              ["Max RUB", formatRub(merchant.maxLimitRub)],
              ["Дневной лимит", formatRub(2600000)],
              ["Активные заявки", `${active.length}/6`],
            ]}
          />
        </Panel>
        <Panel title="Резерв">
          <SettingRows
            rows={[
              ["Общий RUB-резерв", formatRub(reserve)],
              ["Доступно сейчас", formatRub(Math.max(0, reserve - 410000))],
              ["Занято в сделках", formatRub(410000)],
              ["Банков", String(methods.length)],
            ]}
          />
        </Panel>
        <Panel title="Dispatch priority">
          <SettingRows
            rows={[
              ["Уровень", merchantProfile.level],
              ["Рейтинг исполнения", "86/100"],
              ["Среднее время", `${merchant.avgSpeedMinutes} мин`],
              ["Коэффициент нагрузки", "0.42"],
            ]}
          />
        </Panel>
      </div>
      <Panel title="Резерв по банкам">
        <MiniBars items={methods.map((method) => ({ label: method.paymentMethod.name, value: method.reserveRub }))} />
      </Panel>
    </MerchantSurface>
  );
}

export function MerchantSettingsView() {
  const { theme, setTheme } = useTheme();
  return (
    <MerchantSurface>
      <PageHead
        title="Настройки"
        text="Тема, уведомления, язык, безопасность, сессии и автоматические правила Merchant Portal."
      />
      <div className="merchant-grid-main">
        <Panel title="Тема">
          <div className="merchant-segmented">
            <button className={cn(theme === "light" && "active")} onClick={() => setTheme("light")}>
              Light theme
            </button>
            <button className={cn(theme === "dark" && "active")} onClick={() => setTheme("dark")}>
              Dark theme
            </button>
          </div>
        </Panel>
        <Panel title="Безопасность и уведомления">
          <SettingRows
            rows={[
              ["Уведомления", "включены"],
              ["Язык", "Русский"],
              ["2FA", "включена"],
              ["Сессии", "2 активные"],
              ["Авто-пауза при просрочках", "включена"],
              ["Авто-пауза при низком резерве", "включена"],
              ["Чат-фильтр контактов", "включен"],
              ["Лимиты уведомлений", "85% / 95%"],
            ]}
          />
        </Panel>
      </div>
    </MerchantSurface>
  );
}

function MerchantSurface({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) {
  return <div className={cn("merchant-surface", compact ? "space-y-4" : "space-y-5")}>{children}</div>;
}

function PageHead({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="merchant-page-head">
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      {action}
    </div>
  );
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="merchant-panel">
      <header>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}

function NotificationCenter() {
  return (
    <Panel title="Уведомления" action={<Link href="/merchant/settings">Все</Link>}>
      <div className="merchant-notification-list">
        {notifications.map((item) => (
          <div key={item.id} className={cn("merchant-notification", item.tone)}>
            <span className="merchant-notification-dot" />
            <div>
              <strong>{item.title}</strong>
              <b>{item.text}</b>
            </div>
            <time>{item.time}</time>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Metric({
  label,
  value,
  hint,
  tone = "blue",
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "blue" | "green" | "amber" | "red" | "violet";
  icon?: React.ReactNode;
}) {
  return (
    <div className={cn("merchant-metric", tone)}>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {hint ? <em>{hint}</em> : null}
      </div>
      {icon}
    </div>
  );
}

function RibbonMetric({
  label,
  value,
  accent,
  dot = false,
  progress,
}: {
  label: string;
  value: string;
  accent?: "blue" | "green" | "red";
  dot?: boolean;
  progress?: number;
}) {
  return (
    <div className="merchant-ribbon-metric">
      <span>{label}</span>
      <strong className={cn(accent && `accent-${accent}`)}>
        {dot ? <i /> : null}
        {value}
      </strong>
      {typeof progress === "number" ? (
        <b>
          <em style={{ width: `${progress}%` }} />
        </b>
      ) : null}
    </div>
  );
}

function _ReferenceTaskTable() {
  return (
    <div className="merchant-table-wrap reference-actions-wrap">
      <table className="merchant-table reference-table">
        <thead>
          <tr>
            <th>ID заявки</th>
            <th>Действие</th>
            <th>Дедлайн</th>
            <th>Сумма</th>
            <th>Приоритет</th>
            <th>Действие</th>
          </tr>
        </thead>
        <tbody>
          {dashboardTasks.map((task) => (
            <tr key={task.id}>
              <td>
                <Link href="/merchant/deals/deal_new_102" className="merchant-id">
                  {task.id}
                </Link>
                <small>Создана: {task.created}</small>
              </td>
              <td>
                <strong>{task.action}</strong>
                <small>{task.description}</small>
              </td>
              <td>
                <span>{task.deadline}</span>
                <small className={task.priorityTone === "green" ? "success" : "warning"}>{task.timeLeft}</small>
              </td>
              <td>{task.amount}</td>
              <td>
                <span className={cn("merchant-priority-pill", task.priorityTone)}>{task.priority}</span>
              </td>
              <td>
                <div className="merchant-action-split">
                  <button type="button" className="merchant-primary-action">
                    {task.cta}
                  </button>
                  <details className="merchant-action-dropdown">
                    <summary aria-label={`Дополнительные действия: ${task.cta}`}>⌄</summary>
                    <div className="merchant-action-menu">
                      <button type="button">Открыть заявку</button>
                      <button type="button">{getTaskSecondaryAction(task.cta)}</button>
                      <button type="button">Передать в поддержку</button>
                    </div>
                  </details>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Link href="/merchant/requests" className="merchant-see-all">
        Смотреть все (18)
      </Link>
    </div>
  );
}

function getTaskSecondaryAction(cta: string) {
  if (cta === "Загрузить") return "Загрузить чек";
  if (cta === "Рассмотреть") return "Открыть спор";
  if (cta === "Уточнить") return "Открыть чат";
  return "Открыть чат";
}

function ReservePanel() {
  return (
    <Panel
      title="Резерв по банкам (RUB)"
      action={
        <details className="merchant-info-popover">
          <summary className="merchant-info-dot" aria-label="Что такое резерв по банкам">
            i
          </summary>
          <div className="merchant-info-card">
            <strong>Что показывает резерв</strong>
            <p>
              Это свободная сумма в рублях, которую мерчант готов использовать для выплат клиентам по каждому банку.
            </p>
            <p>
              Процент справа показывает долю банка в общем резерве. Чем выше резерв по нужному банку, тем больше заявок
              система может назначать на этот метод.
            </p>
          </div>
        </details>
      }
    >
      <div className="merchant-reserve-list">
        {reserveRows.map((row) => (
          <div key={row.label} className="merchant-reserve-row">
            <div>
              <span>{row.label}</span>
              <strong>{row.value}</strong>
              <b>{row.percent}%</b>
            </div>
            <i>
              <em className={row.tone} style={{ width: `${row.percent}%` }} />
            </i>
          </div>
        ))}
        <div className="merchant-reserve-total">
          <span>Итого резерв</span>
          <strong>2 156 780,45 ₽</strong>
        </div>
      </div>
    </Panel>
  );
}

function PriorityPanel() {
  return (
    <Panel
      title="Приоритет диспетчеризации"
      action={
        <details className="merchant-info-popover">
          <summary className="merchant-info-dot" aria-label="Что такое приоритет диспетчеризации">
            i
          </summary>
          <div className="merchant-info-card">
            <strong>Что показывает приоритет</strong>
            <p>
              Это внутренний score мерчанта. Он влияет на то, как часто система назначает заявки и какие заявки попадают
              в работу.
            </p>
          </div>
        </details>
      }
    >
      <div className="merchant-score">
        <div>
          <strong>68</strong>
          <span>/100</span>
          <b>Хороший</b>
        </div>
        <i>
          <em style={{ width: "68%" }} />
        </i>
        <div className="merchant-score-scale">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
        <p>Определяет частоту и качество назначений</p>
        <details className="merchant-priority-help">
          <summary>Как повысить приоритет</summary>
          <ol>
            <li>
              <strong>Быть Online</strong>
              <span>Работайте с включенным статусом и активными платежными методами.</span>
            </li>
            <li>
              <strong>Держать резерв</strong>
              <span>Пополняйте RUB-резерв по банкам, куда чаще приходят заявки.</span>
            </li>
            <li>
              <strong>Принимать вовремя</strong>
              <span>Берите назначенные заявки быстро и не пропускайте дедлайны.</span>
            </li>
            <li>
              <strong>Платить без задержек</strong>
              <span>После выплаты сразу загружайте чек или подтверждение.</span>
            </li>
            <li>
              <strong>Снижать спорность</strong>
              <span>Следите за лимитами банков и доводите заявки без споров.</span>
            </li>
          </ol>
          <Link href="/merchant/limits">Открыть лимиты и доступность</Link>
        </details>
      </div>
    </Panel>
  );
}

function MerchantDealTable({
  rows,
  mode,
  onAccept,
  onMarkPaid,
  onCancel,
  onOpenDispute,
  busy = false,
}: {
  rows: Deal[];
  mode: "todo" | "requests" | "orders";
  onAccept: (dealId: string) => void;
  onMarkPaid: (dealId: string) => void;
  onCancel: (dealId: string) => void;
  onOpenDispute: (dealId: string) => void;
  busy?: boolean;
}) {
  return (
    <div className="merchant-table-wrap">
      <table className="merchant-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>{mode === "orders" ? "Дата" : "Статус"}</th>
            <th>RUB</th>
            <th>USDT</th>
            <th>Метод</th>
            <th>Банк</th>
            <th>{mode === "orders" ? "Время" : "Таймер принятия"}</th>
            <th>{mode === "todo" ? "Приоритет" : "Риск"}</th>
            <th>Действие</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((deal) => (
            <tr key={deal.id}>
              <td>
                <Link href={`/merchant/deals/${deal.id}`} className="merchant-id">
                  {deal.id}
                </Link>
              </td>
              <td>{mode === "orders" ? formatDate(deal.createdAt) : <StatusChip status={deal.status} />}</td>
              <td>{formatRub(deal.rubAmount)}</td>
              <td>{formatUsdt(deal.usdtAmount)}</td>
              <td>{deal.paymentMethod.name}</td>
              <td>{bankForDeal(deal)}</td>
              <td>{formatSla(deal.expiresAt)}</td>
              <td>
                {deal.riskFlags.length ? (
                  deal.riskFlags.map((flag) => (
                    <span key={flag} className="merchant-chip red">
                      {riskLabels[flag]}
                    </span>
                  ))
                ) : (
                  <span className="merchant-chip green">норма</span>
                )}
              </td>
              <td>
                <div className="merchant-row-actions">
                  {deal.status === "executor_assigned" || deal.status === "usdt_received" ? (
                    <Button size="sm" onClick={() => onAccept(deal.id)} disabled={busy}>
                      Принять
                    </Button>
                  ) : null}
                  {deal.status === "executor_assigned" ? (
                    <Button size="sm" variant="danger" onClick={() => onCancel(deal.id)} disabled={busy}>
                      Отклонить
                    </Button>
                  ) : null}
                  {deal.status === "rub_payout_in_progress" ? (
                    <Button size="sm" variant="success" onClick={() => onMarkPaid(deal.id)} disabled={busy}>
                      RUB отправлены
                    </Button>
                  ) : null}
                  <LinkButton href={`/merchant/deals/${deal.id}`}>Открыть</LinkButton>
                  {deal.status !== "completed" ? (
                    <Button size="sm" variant="secondary" onClick={() => onOpenDispute(deal.id)} disabled={busy}>
                      Спор
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
          {!rows.length ? (
            <tr>
              <td colSpan={9} className="text-center">
                Нет данных для выбранного представления.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function PaymentMethodCard({
  method,
  onToggle,
  onPrimary,
  onDelete,
}: {
  method: MerchantPaymentMethod;
  onToggle: () => void;
  onPrimary: () => void;
  onDelete: () => void;
}) {
  return (
    <Panel
      title={method.paymentMethod.name}
      action={
        <span className={cn("merchant-chip", method.status === "active" ? "green" : "amber")}>
          {method.status === "active" ? "active" : method.status}
        </span>
      }
    >
      <div className="merchant-details-grid">
        <Detail label="Min / Max" value={`${formatRub(method.minLimitRub)} - ${formatRub(method.maxLimitRub)}`} />
        <Detail label="Дневной лимит" value={formatRub(method.dailyLimitRub)} />
        <Detail label="RUB-резерв" value={formatRub(method.reserveRub)} />
        <Detail label="Среднее время" value={`${method.averagePayoutMinutes} мин`} />
        <Detail label="Активные заявки" value={String(method.activeRequests)} />
        <Detail
          label="Метод"
          value={method.paymentMethod.type === "card" ? "Карта" : method.paymentMethod.type === "sbp" ? "СБП" : "Банк"}
        />
      </div>
      <div className="merchant-support-actions">
        <Button size="sm" onClick={onToggle}>
          {method.status === "active" ? "Выключить" : "Включить"}
        </Button>
        <Button size="sm" variant={method.isPrimary ? "success" : "secondary"} onClick={onPrimary}>
          {method.isPrimary ? "Основной" : "Сделать основным"}
        </Button>
        <Button size="sm" variant="secondary">
          Изменить лимиты
        </Button>
        <Button size="sm" variant="secondary">
          Изменить резерв
        </Button>
        <Button size="sm" variant="danger" onClick={onDelete}>
          <Trash2 size={14} />
          Удалить
        </Button>
      </div>
    </Panel>
  );
}

function AddPaymentMethodModal({
  theme,
  form,
  error,
  onChange,
  onAnyBank,
  onClose,
  onSubmit,
}: {
  theme: AppTheme;
  form: PaymentMethodFormState;
  error: string;
  onChange: <K extends keyof PaymentMethodFormState>(field: K, value: PaymentMethodFormState[K]) => void;
  onAnyBank: () => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const [isBankListOpen, setIsBankListOpen] = useState(false);
  const filteredBanks = russianBanks
    .filter((bank) => bank.toLowerCase().includes(form.bankName.trim().toLowerCase()))
    .slice(0, 8);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="merchant-modal-backdrop"
      role="presentation"
      data-theme={theme}
      style={{ backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }}
    >
      <section className="merchant-modal" role="dialog" aria-modal="true" aria-labelledby="add-payment-method-title">
        <header>
          <div>
            <h3 id="add-payment-method-title">Добавить метод</h3>
            <p>Заполните параметры метода выплаты. После сохранения метод появится в списке.</p>
          </div>
          <button type="button" className="merchant-modal-close" aria-label="Закрыть" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="merchant-form-grid">
          <label className="merchant-form-field wide">
            <span>Банк</span>
            <div className="merchant-bank-combobox">
              <input
                value={form.bankName}
                placeholder="Начните вводить банк"
                aria-controls="merchant-bank-list"
                onFocus={() => setIsBankListOpen(true)}
                onChange={(event) => {
                  onChange("bankName", event.target.value);
                  onChange("isAnyBank", false);
                  setIsBankListOpen(true);
                }}
              />
              {isBankListOpen ? (
                <div id="merchant-bank-list" className="merchant-bank-list" role="listbox" aria-label="Банки РФ">
                  {filteredBanks.length > 0 ? (
                    filteredBanks.map((bank) => (
                      <button
                        key={bank}
                        type="button"
                        className={cn(form.bankName === bank && !form.isAnyBank && "is-selected")}
                        onClick={() => {
                          onChange("bankName", bank);
                          onChange("isAnyBank", false);
                          setIsBankListOpen(false);
                        }}
                      >
                        {bank}
                      </button>
                    ))
                  ) : (
                    <span>Банк не найден</span>
                  )}
                </div>
              ) : null}
            </div>
          </label>
          <div className="merchant-form-helper wide">
            <button
              type="button"
              className={cn(form.isAnyBank && "is-selected")}
              onClick={() => {
                onAnyBank();
                setIsBankListOpen(false);
              }}
            >
              Любой банк
            </button>
            <span>Можно выбрать конкретный банк из списка или принимать заявки с любого банка РФ.</span>
          </div>
          <label className="merchant-form-field">
            <span>Метод</span>
            <select
              value={form.type}
              onChange={(event) => onChange("type", event.target.value as PaymentMethodFormState["type"])}
            >
              <option value="sbp">СБП</option>
              <option value="card">Карта</option>
            </select>
          </label>
          <label className="merchant-form-field">
            <span>Статус</span>
            <select
              value={form.status}
              onChange={(event) => onChange("status", event.target.value as MerchantPaymentMethod["status"])}
            >
              <option value="paused">Пауза</option>
              <option value="active">Активен</option>
              <option value="inactive">Неактивен</option>
            </select>
          </label>
          <label className="merchant-form-field">
            <span>Минимум, RUB</span>
            <input
              inputMode="numeric"
              value={form.minLimitRub}
              onChange={(event) => onChange("minLimitRub", formatThousandsInput(event.target.value))}
            />
          </label>
          <label className="merchant-form-field">
            <span>Максимум, RUB</span>
            <input
              inputMode="numeric"
              value={form.maxLimitRub}
              onChange={(event) => onChange("maxLimitRub", formatThousandsInput(event.target.value))}
            />
          </label>
          <label className="merchant-form-field">
            <span>Лимит, RUB</span>
            <input
              inputMode="numeric"
              value={form.dailyLimitRub}
              onChange={(event) => onChange("dailyLimitRub", formatThousandsInput(event.target.value))}
            />
          </label>
        </div>

        {error ? <p className="merchant-form-error">{error}</p> : null}

        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            Отмена
          </Button>
          <Button type="button" onClick={onSubmit}>
            Сохранить метод
          </Button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

function DeletePaymentMethodModal({
  theme,
  method,
  onClose,
  onConfirm,
}: {
  theme: AppTheme;
  method: MerchantPaymentMethod;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="merchant-modal-backdrop"
      role="presentation"
      data-theme={theme}
      style={{ backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }}
    >
      <section
        className="merchant-modal merchant-modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-payment-method-title"
      >
        <header>
          <div>
            <h3 id="delete-payment-method-title">Удалить метод</h3>
            <p>Метод исчезнет из списка доступных способов выплаты.</p>
          </div>
          <button type="button" className="merchant-modal-close" aria-label="Закрыть" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="merchant-delete-summary">
          <span>Метод</span>
          <strong>{method.paymentMethod.name}</strong>
          <small>
            {method.activeRequests > 0
              ? `По методу сейчас ${method.activeRequests} активных заявок. В MVP удаление меняет только список методов.`
              : "Активных заявок на методе сейчас нет."}
          </small>
        </div>
        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            Отмена
          </Button>
          <Button type="button" variant="danger" onClick={onConfirm}>
            Удалить метод
          </Button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

function DisputeCard({ deal }: { deal: Deal }) {
  return (
    <div className="merchant-dispute-card">
      <div>
        <strong>Причина</strong>
        <span>Клиент сообщил, что RUB не поступили.</span>
      </div>
      <div>
        <strong>Таймлайн</strong>
        <span>
          {deal.events
            .slice(0, 3)
            .map((event) => event.title)
            .join(" · ")}
        </span>
      </div>
      <div>
        <strong>Чек</strong>
        <span>ожидается загрузка исполнителем</span>
      </div>
      <div>
        <strong>Поле ответа</strong>
        <textarea placeholder="Ответ по спору..." />
      </div>
    </div>
  );
}

function MiniBars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.label} className="merchant-priority-row">
          <div>
            <span>{item.label}</span>
            <strong>{typeof item.value === "number" && item.value > 1000 ? formatRub(item.value) : item.value}</strong>
          </div>
          <div>
            <i style={{ width: `${Math.max(8, (item.value / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function SettingRows({ rows }: { rows: [string, string][] }) {
  return (
    <div className="merchant-setting-rows">
      {rows.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}

function Detail({ label, value, compactValue = false }: { label: string; value: string; compactValue?: boolean }) {
  return (
    <div className="merchant-detail">
      <span>{label}</span>
      <strong className={cn(compactValue && "merchant-detail-value-compact")}>{value}</strong>
    </div>
  );
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function LinkButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="merchant-link-button">
      {children}
      <ArrowUpRight size={13} />
    </Link>
  );
}

function bankForDeal(deal: Deal) {
  if (deal.paymentMethod.id === "sbp") return "СБП";
  if (deal.paymentMethod.id === "anybank") return "Другой банк";
  return deal.paymentMethod.name;
}

function merchantActionTitle(status: DealStatus) {
  if (status === "executor_assigned") return "Примите или отклоните назначение";
  if (status === "executor_accepted") return "Ожидайте USDT и готовьте выплату";
  if (status === "usdt_received") return "Примите заявку";
  if (status === "rub_payout_in_progress") return "Выполните RUB-выплату";
  if (status === "rub_sent" || status === "waiting_client_confirmation") return "Ожидайте подтверждение клиента";
  if (status === "dispute_opened") return "Ответьте по спору";
  return statusLabels[status];
}
