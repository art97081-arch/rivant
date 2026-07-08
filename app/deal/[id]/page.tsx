"use client";

import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Copy,
  Headphones,
  RadioTower,
  ShieldAlert,
  TimerReset,
  Wallet,
} from "lucide-react";
import { mockAssignedExecutors, mockWalletAddress, paymentMethods } from "@/lib/mock-data";
import { useMockStore } from "@/lib/mock-store";
import { formatDate, formatRub, formatSla, formatUsdt, minutesLeft } from "@/lib/utils";
import type { Deal, DealEvent, DealStatus, PaymentMethod, UsdtNetwork } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusChip } from "@/components/deals/status-chip";
import { DealStatusStepper } from "@/components/deals/deal-status-stepper";
import { EventLog } from "@/components/deals/event-log";
import { DealChat } from "@/components/deals/deal-chat";
import { AuthGate } from "@/components/auth/auth-gate";

const BETA_CLIENT_ID = "00000000-0000-0000-0000-000000000001";
const APP_MODE = process.env.NEXT_PUBLIC_APP_MODE ?? "mock";

type ApiDealEvent = {
  id: string;
  dealId: string;
  actor: DealEvent["actor"];
  eventType: string;
  payload?: {
    title?: unknown;
    description?: unknown;
  };
  createdAt: string;
};

type ApiDeal = {
  id: string;
  clientId: string;
  status: DealStatus;
  usdtAmount: number;
  rubAmount: number;
  rate: number;
  network: UsdtNetwork;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  paymentDetails?: {
    methodType: PaymentMethod["type"];
    bankName: string | null;
    maskedRecipient: string;
  } | null;
  events?: ApiDealEvent[];
};

type ApiDealResponse = {
  deal?: ApiDeal;
  error?: string;
};

function readPaymentMethod(apiDeal: ApiDeal): PaymentMethod {
  const paymentDetails = apiDeal.paymentDetails;
  const normalizedBank = paymentDetails?.bankName?.trim().toLowerCase();
  const normalizedMasked = paymentDetails?.maskedRecipient?.trim().toLowerCase();

  return (
    paymentMethods.find((item) => item.name.toLowerCase() === normalizedBank) ??
    paymentMethods.find((item) => item.name.toLowerCase() === normalizedMasked) ??
    paymentMethods.find((item) => item.type === paymentDetails?.methodType) ??
    paymentMethods[0]!
  );
}

function mapApiEvent(event: ApiDealEvent): DealEvent {
  const knownEventTypes: DealEvent["type"][] = [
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
    "client_confirmed_rub_received",
    "merchant_accepted",
    "merchant_marked_rub_sent",
    "merchant_uploaded_proof",
    "support_review_started",
    "deal_completed",
    "deal_cancelled",
  ];
  const type = knownEventTypes.includes(event.eventType as DealEvent["type"])
    ? (event.eventType as DealEvent["type"])
    : "status_changed";
  const title = typeof event.payload?.title === "string" ? event.payload.title : event.eventType;
  const description =
    typeof event.payload?.description === "string" ? event.payload.description : "Событие сохранено в истории сделки.";

  return {
    id: event.id,
    dealId: event.dealId,
    type,
    title,
    description,
    actor: event.actor,
    createdAt: event.createdAt,
  };
}

function mapApiDealToDisplayDeal(apiDeal: ApiDeal): Deal {
  const createdAt = apiDeal.createdAt;

  return {
    id: apiDeal.id,
    clientId: apiDeal.clientId,
    clientName: "Клиент",
    traderId: "backend_pending",
    assignedExecutor: mockAssignedExecutors[0]!,
    direction: "USDT_RUB",
    usdtAmount: apiDeal.usdtAmount,
    rubAmount: apiDeal.rubAmount,
    rate: apiDeal.rate,
    network: apiDeal.network,
    paymentMethod: readPaymentMethod(apiDeal),
    status: apiDeal.status,
    createdAt,
    updatedAt: apiDeal.updatedAt,
    expiresAt: apiDeal.expiresAt ?? new Date(new Date(createdAt).getTime() + 3 * 60 * 60 * 1000).toISOString(),
    events: (apiDeal.events ?? []).map(mapApiEvent),
    riskFlags: [],
    adminNotes: [],
  };
}

async function readBackendDeal(dealId: string) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
    headers: {
      "x-rivant-client-id": BETA_CLIENT_ID,
    },
  });
  const payload = (await response.json().catch(() => ({}))) as ApiDealResponse;

  if (!response.ok || !payload.deal?.id) {
    throw new Error(payload.error ?? `Backend deal API failed with status ${response.status}`);
  }

  return mapApiDealToDisplayDeal(payload.deal);
}

async function confirmBackendDeal(dealId: string) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}/confirm`, {
    method: "POST",
    headers: {
      "x-rivant-client-id": BETA_CLIENT_ID,
    },
  });
  const payload = (await response.json().catch(() => ({}))) as ApiDealResponse;

  if (!response.ok || !payload.deal?.id) {
    throw new Error(payload.error ?? `Backend confirm API failed with status ${response.status}`);
  }

  return mapApiDealToDisplayDeal(payload.deal);
}

export default function DealPage() {
  const params = useParams<{ id: string }>();
  const { deals, advanceClientSentUsdt, openDispute, cancelDeal, completeDeal, authState } = useMockStore();
  const [backendDeal, setBackendDeal] = useState<Deal | null>(null);
  const [backendReadPending, setBackendReadPending] = useState(true);
  const [backendReadFailed, setBackendReadFailed] = useState(false);
  const [backendActionPending, setBackendActionPending] = useState(false);
  const [backendActionError, setBackendActionError] = useState("");
  const mockDeal = deals.find((item) => item.id === params.id);
  const deal = backendDeal ?? mockDeal;

  useEffect(() => {
    let cancelled = false;

    setBackendReadPending(true);
    setBackendReadFailed(false);

    void readBackendDeal(params.id)
      .then((nextDeal) => {
        if (cancelled) return;
        setBackendDeal(nextDeal);
      })
      .catch((caughtError) => {
        console.warn("[Rivant beta] backend deal read unavailable", caughtError);
        if (cancelled) return;
        setBackendDeal(null);
        setBackendReadFailed(true);
      })
      .finally(() => {
        if (cancelled) return;
        setBackendReadPending(false);
      });

    return () => {
      cancelled = true;
    };
  }, [params.id]);

  const shouldShowMissingDeal = useMemo(() => {
    if (deal) return false;
    if (backendReadPending) return false;
    return APP_MODE === "mock" ? backendReadFailed : true;
  }, [backendReadFailed, backendReadPending, deal]);

  const confirmRubReceived = async () => {
    setBackendActionError("");
    if (!deal) return;

    if (!backendDeal) {
      completeDeal(deal.id, "client");
      return;
    }

    setBackendActionPending(true);
    try {
      const nextDeal = await confirmBackendDeal(backendDeal.id);
      setBackendDeal(nextDeal);
    } catch (caughtError) {
      console.error("[Rivant beta] failed to confirm backend deal", caughtError);
      setBackendActionError(
        caughtError instanceof Error ? caughtError.message : "Не удалось подтвердить получение RUB.",
      );
    } finally {
      setBackendActionPending(false);
    }
  };

  if (authState.user?.role !== "client") {
    return <AuthGate message="Для просмотра клиентской части включите режим “Клиент”." previewRole="client" />;
  }

  if (!deal && backendReadPending) {
    return (
      <Card className="border-[#E5EAF0] bg-white p-8 shadow-[0_18px_50px_rgba(15,23,42,0.08)]">
        <h2 className="text-2xl font-black text-slate-950">Загружаем сделку</h2>
        <p className="mt-2 text-slate-500">Проверяем Deal Room и подготавливаем данные заявки.</p>
      </Card>
    );
  }

  if (shouldShowMissingDeal) {
    return (
      <Card className="border-[#E5EAF0] bg-white p-8 shadow-[0_18px_50px_rgba(15,23,42,0.08)]">
        <h2 className="text-2xl font-black text-slate-950">Сделка не найдена</h2>
        <p className="mt-2 text-slate-500">Создайте новую заявку или откройте последнюю сделку из навигации.</p>
      </Card>
    );
  }

  if (!deal) return null;

  const slaOverdue = minutesLeft(deal.expiresAt) <= 0 || deal.riskFlags.includes("sla_overdue");
  const canTransfer = [
    "rate_locked",
    "waiting_for_usdt",
    "dispatching_executor",
    "executor_assigned",
    "executor_accepted",
  ].includes(deal.status);
  const executorName = `Исполнитель ${deal.assignedExecutor.code}`;

  return (
    <div className="space-y-6">
      <Card className="relative overflow-hidden rounded-[30px] border-white/10 bg-[#0B111A] p-5 text-white shadow-[0_26px_80px_rgba(11,17,26,0.24)]">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#15BDEB]/20 blur-3xl" />
          <div className="absolute bottom-0 left-1/3 h-20 w-80 rounded-full bg-[#B6FF3B]/12 blur-3xl" />
        </div>
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="break-all text-2xl font-black text-white sm:text-3xl">{deal.id}</h2>
              <StatusChip status={deal.status} />
            </div>
            <p className="mt-2 text-sm text-slate-300">
              Создана {formatDate(deal.createdAt)} · исполнитель назначается автоматически
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-left sm:text-right">
            <Amount label="USDT" value={formatUsdt(deal.usdtAmount)} />
            <Amount label="RUB" value={formatRub(deal.rubAmount)} />
          </div>
        </div>
        <div className="relative mt-5 grid gap-3 md:grid-cols-4">
          <DealFact dark icon={<RadioTower size={17} />} label="Курс Rivant" value={`${deal.rate.toFixed(2)} ₽`} />
          <DealFact
            dark
            icon={<TimerReset size={17} />}
            label="Осталось"
            value={formatSla(deal.expiresAt)}
            tone={slaOverdue ? "amber" : "default"}
          />
          <DealFact dark icon={<Wallet size={17} />} label="Выплата" value={deal.paymentMethod.name} />
          <DealFact
            dark
            icon={<CheckCircle2 size={17} />}
            label="Исполнитель"
            value={`R-${deal.assignedExecutor.code.replace("R-", "")}`}
          />
        </div>
      </Card>

      {slaOverdue ? (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-700">
          <div className="flex items-center gap-2 font-black">
            <AlertTriangle size={18} /> Время действия сделки истекло.
          </div>
          <div className="mt-1 text-sm text-orange-700/75">Откройте спор, если следующий шаг не выполнен в срок.</div>
        </div>
      ) : null}

      {deal.status === "dispute_opened" ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
          <div className="flex items-center gap-2 font-black">
            <ShieldAlert size={18} /> По сделке открыт спор.
          </div>
          <div className="mt-1 text-sm text-red-700/75">
            Поддержка Rivant проверит историю сделки и поможет решить ситуацию.
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1fr_390px]">
        <div className="space-y-4">
          <Card className="rounded-[26px] border-[#15BDEB]/20 bg-white p-5 shadow-[0_18px_50px_rgba(21,189,235,0.12)]">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="text-xs font-black uppercase tracking-[0.16em] text-[#1797D8]">Что сделать сейчас</div>
                <h3 className="mt-2 text-3xl font-black text-slate-950">{actionTitle(deal.status)}</h3>
                <div className="mt-3">
                  <ActionState status={deal.status} />
                </div>
              </div>
              <div className="grid gap-2 lg:min-w-56">
                {canTransfer ? (
                  <>
                    <Button
                      onClick={() => advanceClientSentUsdt(deal.id)}
                    >
                      Я отправил USDT
                    </Button>
                    <Button variant="secondary" onClick={() => cancelDeal(deal.id, "client")}>
                      Отменить сделку
                    </Button>
                  </>
                ) : null}
                {deal.status === "rub_sent" || deal.status === "waiting_client_confirmation" ? (
                  <Button variant="success" onClick={() => void confirmRubReceived()} disabled={backendActionPending}>
                    Я получил RUB
                  </Button>
                ) : null}
                {backendActionError ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700">
                    {backendActionError}
                  </div>
                ) : null}
                {deal.status === "completed" ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-700">
                    <div className="font-black">Сделка завершена</div>
                    <div className="mt-1 text-sm">
                      Вы обменяли {formatUsdt(deal.usdtAmount)} на {formatRub(deal.rubAmount)}.
                    </div>
                    <Button className="mt-3" size="sm" variant="secondary">
                      Оставить отзыв
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </Card>

          <div className="grid gap-3 md:grid-cols-4">
            <DealFact icon={<RadioTower size={17} />} label="Курс" value={`${deal.rate.toFixed(2)} ₽`} />
            <DealFact
              icon={<TimerReset size={17} />}
              label="Осталось"
              value={formatSla(deal.expiresAt)}
              tone={slaOverdue ? "amber" : "default"}
            />
            <DealFact icon={<Wallet size={17} />} label="Получение" value={deal.paymentMethod.name} />
            <DealFact icon={<CheckCircle2 size={17} />} label="Сеть" value={deal.network} />
          </div>

          <Card className="rounded-[26px] border-[#E3E7EE] bg-white p-4 shadow-[0_12px_34px_rgba(15,23,42,0.05)]">
            <h3 className="text-lg font-black text-slate-950">Статус сделки</h3>
            <div className="mt-3">
              <DealStatusStepper status={deal.status} />
            </div>
          </Card>

          <Card className="rounded-[26px] border-[#E3E7EE] bg-white p-4 shadow-[0_12px_34px_rgba(15,23,42,0.05)]">
            <h3 className="text-xl font-black text-slate-950">Инструкция по переводу</h3>
            <div className="mt-4 rounded-2xl border border-[#E5EAF0] bg-[#F7F9FC] p-4">
              <div className="text-xs font-black uppercase tracking-[0.14em] text-slate-500">Адрес TRC20</div>
              <div className="mt-2 flex flex-wrap items-center gap-2 break-all font-mono text-sm text-sky-700">
                {mockWalletAddress}
                <Copy size={15} className="text-slate-500" />
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <Mini label="Сеть" value={deal.network} />
              <Mini label="Сумма" value={formatUsdt(deal.usdtAmount)} />
              <Mini label="Получение" value={deal.paymentMethod.name} />
            </div>
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-700">
              Проверьте сеть перед переводом. Защищенный маршрут Rivant активен для этой заявки.
            </p>
          </Card>

          <Card className="deal-desktop-only rounded-[26px] border-[#E3E7EE] bg-white p-4 shadow-[0_12px_34px_rgba(15,23,42,0.05)]">
            <h3 className="text-xl font-black text-slate-950">История сделки</h3>
            <div className="mt-4">
              <EventLog events={deal.events} />
            </div>
          </Card>

          <div className="deal-mobile-only space-y-3">
            <details className="deal-mobile-details">
              <summary>Чат сделки</summary>
              <div className="mt-3">
                <DealChat deal={deal} />
              </div>
            </details>
            <details className="deal-mobile-details">
              <summary>История сделки</summary>
              <div className="mt-3">
                <EventLog events={deal.events} />
              </div>
            </details>
          </div>
        </div>

        <div className="deal-side-column space-y-4">
          <DealChat deal={deal} />

          <Card className="rounded-[24px] border-[#E5EAF0] bg-white p-5 shadow-[0_12px_34px_rgba(15,23,42,0.05)]">
            <h3 className="text-xl font-black text-slate-950">Обезличенный исполнитель</h3>
            <div className="mt-4 flex items-start gap-3">
              <Avatar label={deal.assignedExecutor.code} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="font-black text-slate-950">{executorName}</div>
                  {deal.assignedExecutor.tier === "проверенный" || deal.assignedExecutor.tier === "pro" ? (
                    <BadgeCheck size={15} className="text-sky-600" />
                  ) : null}
                </div>
                <div
                  className={
                    deal.assignedExecutor.isOnline
                      ? "mt-1 text-xs font-black text-emerald-600"
                      : "mt-1 text-xs font-black text-slate-400"
                  }
                >
                  {deal.assignedExecutor.isOnline ? "на линии" : "не на линии"}
                </div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <Mini label="Статус" value={deal.assignedExecutor.tier} />
              <Mini label="Успешность" value={`${deal.assignedExecutor.successRate}%`} />
              <Mini label="Среднее время" value={`${deal.assignedExecutor.avgSpeedMinutes} мин`} />
              <Mini label="Сделки" value={deal.assignedExecutor.completedDeals.toLocaleString("ru-RU")} />
              <Mini label="Споры" value={`${deal.assignedExecutor.disputeRate}%`} />
              <Mini label="Доступность" value={deal.assignedExecutor.isOnline ? "на линии" : "не на линии"} />
            </div>
          </Card>

          <Card className="rounded-[24px] border-[#E5EAF0] bg-white p-5 shadow-[0_12px_34px_rgba(15,23,42,0.05)]">
            <h3 className="flex items-center gap-2 text-xl font-black text-slate-950">
              <Clock size={19} /> Таймер
            </h3>
            <div className="mt-3 text-3xl font-black text-slate-950">{formatSla(deal.expiresAt)}</div>
            <p className="mt-2 text-sm text-slate-500">
              Если время истекло и следующий шаг не выполнен, откройте спор.
            </p>
          </Card>

          <Card className="rounded-[24px] border-[#E5EAF0] bg-white p-5 shadow-[0_12px_34px_rgba(15,23,42,0.05)]">
            <h3 className="flex items-center gap-2 text-xl font-black text-slate-950">
              <Headphones size={19} /> Поддержка и спор
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Открывайте спор, если перевод отправлен, но RUB не поступили, либо следующий шаг задерживается.
            </p>
            {deal.status !== "completed" && deal.status !== "cancelled" && deal.status !== "dispute_opened" ? (
              <Button className="mt-4 w-full" variant="danger" onClick={() => openDispute(deal.id, "client")}>
                Открыть спор
              </Button>
            ) : null}
            {deal.status === "cancelled" ? (
              <div className="mt-4 rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3 text-sm text-slate-500">
                Сделка отменена. Вы можете создать новую заявку, исполнитель будет назначен автоматически.
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}

function ActionState({ status }: { status: string }) {
  if (status === "usdt_received" || status === "rub_payout_in_progress") {
    return (
      <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-700">
        USDT зафиксированы. Rivant контролирует подготовку RUB-выплаты исполнителем.
      </p>
    );
  }
  if (status === "rub_sent" || status === "waiting_client_confirmation") {
    return (
      <p className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm leading-6 text-teal-700">
        Исполнитель отметил отправку RUB. Проверьте поступление и подтвердите получение.
      </p>
    );
  }
  if (status === "dispute_opened") {
    return (
      <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-700">
        По сделке открыт спор. Поддержка Rivant проверит историю сделки и поможет решить ситуацию.
      </p>
    );
  }
  if (status === "cancelled") {
    return (
      <p className="rounded-2xl border border-[#E5EAF0] bg-white p-4 text-sm leading-6 text-slate-500">
        Сделка отменена. Вы можете создать новую заявку, исполнитель будет назначен автоматически.
      </p>
    );
  }
  if (status === "expired") {
    return (
      <p className="rounded-2xl border border-[#E5EAF0] bg-white p-4 text-sm leading-6 text-slate-500">
        Время заявки истекло. Создайте новый обмен, чтобы получить актуальный курс Rivant.
      </p>
    );
  }
  if (status === "completed") {
    return (
      <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-700">
        Получение RUB подтверждено. Сделка закрыта, история действий сохранена в event log и чате.
      </p>
    );
  }
  return (
    <p className="rounded-2xl border border-sky-200 bg-white p-4 text-sm leading-6 text-sky-700">
      Переведите USDT в сети TRC20 на указанный адрес. После перевода нажмите «Я отправил USDT».
    </p>
  );
}

function actionTitle(status: string) {
  if (status === "dispatching_executor") return "Rivant назначает исполнителя";
  if (status === "executor_assigned" || status === "executor_accepted" || status === "waiting_for_usdt")
    return "Переведите USDT";
  if (status === "usdt_received" || status === "rub_payout_in_progress") return "Ожидайте RUB-выплату";
  if (status === "rub_sent" || status === "waiting_client_confirmation") return "Проверьте поступление RUB";
  if (status === "completed") return "Сделка завершена";
  if (status === "dispute_opened") return "Спор в работе";
  if (status === "cancelled") return "Сделка отменена";
  if (status === "expired") return "Заявка истекла";
  return "Переведите USDT";
}

function DealFact({
  icon,
  label,
  value,
  tone = "default",
  dark = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: "default" | "amber";
  dark?: boolean;
}) {
  if (dark) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.07] p-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
          {icon}
          {label}
        </div>
        <div
          className={
            tone === "amber" ? "mt-1 truncate font-black text-[#F5A524]" : "mt-1 truncate font-black text-white"
          }
        >
          {value}
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        tone === "amber"
          ? "rounded-xl border border-amber-200 bg-amber-50 p-3"
          : "rounded-xl border border-[#E5EAF0] bg-white p-3"
      }
    >
      <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
        {icon}
        {label}
      </div>
      <div className="mt-1 truncate font-black text-slate-950">{value}</div>
    </div>
  );
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.07] px-4 py-3">
      <div className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">{label}</div>
      <div className="text-xl font-black text-white">{value}</div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
      <div className="text-xs font-bold text-slate-500">{label}</div>
      <div className="mt-1 font-black text-slate-950">{value}</div>
    </div>
  );
}

function Avatar({ label }: { label: string }) {
  return (
    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-sky-100 bg-sky-50 text-base font-black text-sky-700">
      {label}
    </div>
  );
}
