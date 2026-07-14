"use client";

import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Copy, Headphones, MessageCircle, ShieldAlert, X } from "lucide-react";
import { mockAssignedExecutors, mockWalletAddress, paymentMethods } from "@/lib/mock-data";
import { isExecutorVisible } from "@/lib/mock-deals";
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
const USE_BACKEND = process.env.NEXT_PUBLIC_APP_MODE === "backend";

type ApiDealEvent = {
  id: string;
  dealId: string;
  actor: DealEvent["actor"];
  eventType: string;
  payload?: { title?: unknown; description?: unknown };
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

type ApiDealResponse = { deal?: ApiDeal; error?: string };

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

  return {
    id: event.id,
    dealId: event.dealId,
    type,
    title: typeof event.payload?.title === "string" ? event.payload.title : event.eventType,
    description:
      typeof event.payload?.description === "string"
        ? event.payload.description
        : "Событие сохранено в истории сделки.",
    actor: event.actor,
    createdAt: event.createdAt,
  };
}

function mapApiDealToDisplayDeal(apiDeal: ApiDeal): Deal {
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
    createdAt: apiDeal.createdAt,
    updatedAt: apiDeal.updatedAt,
    expiresAt: apiDeal.expiresAt ?? new Date(new Date(apiDeal.createdAt).getTime() + 3 * 60 * 60 * 1000).toISOString(),
    events: (apiDeal.events ?? []).map(mapApiEvent),
    riskFlags: [],
    adminNotes: [],
  };
}

async function readBackendDeal(dealId: string) {
  const response = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
    headers: { "x-rivant-client-id": BETA_CLIENT_ID },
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
    headers: { "x-rivant-client-id": BETA_CLIENT_ID },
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
  const [backendReadPending, setBackendReadPending] = useState(USE_BACKEND);
  const [backendReadFailed, setBackendReadFailed] = useState(false);
  const [backendActionPending, setBackendActionPending] = useState(false);
  const [backendActionError, setBackendActionError] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const mockDeal = deals.find((item) => item.id === params.id);
  const deal = backendDeal ?? mockDeal;

  useEffect(() => {
    if (!USE_BACKEND) {
      setBackendDeal(null);
      setBackendReadPending(false);
      setBackendReadFailed(false);
      return;
    }

    let cancelled = false;
    setBackendReadPending(true);
    setBackendReadFailed(false);
    void readBackendDeal(params.id)
      .then((nextDeal) => {
        if (!cancelled) setBackendDeal(nextDeal);
      })
      .catch((caughtError) => {
        console.warn("[Rivant beta] backend deal read unavailable", caughtError);
        if (!cancelled) {
          setBackendDeal(null);
          setBackendReadFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setBackendReadPending(false);
      });

    return () => {
      cancelled = true;
    };
  }, [params.id]);

  const shouldShowMissingDeal = useMemo(() => {
    if (deal || backendReadPending) return false;
    return USE_BACKEND ? backendReadFailed : true;
  }, [backendReadFailed, backendReadPending, deal]);

  const confirmRubReceived = async () => {
    setBackendActionError("");
    if (!deal) return;
    if (!USE_BACKEND || !backendDeal) {
      completeDeal(deal.id, "client");
      return;
    }

    setBackendActionPending(true);
    try {
      setBackendDeal(await confirmBackendDeal(backendDeal.id));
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
      <Card className="border-slate-200 bg-white p-8 shadow-sm">
        <h2 className="text-2xl font-black text-slate-950">Загружаем сделку</h2>
        <p className="mt-2 text-slate-500">Проверяем данные заявки.</p>
      </Card>
    );
  }

  if (shouldShowMissingDeal) {
    return (
      <Card className="border-slate-200 bg-white p-8 shadow-sm">
        <h2 className="text-2xl font-black text-slate-950">Сделка не найдена</h2>
        <p className="mt-2 text-slate-500">Создайте новую заявку или откройте последнюю сделку.</p>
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
  const executorIsVisible = isExecutorVisible(deal.status);

  return (
    <div className="mx-auto max-w-[760px] space-y-5 pb-24">
      <header className="flex items-start justify-between gap-4 px-1">
        <div>
          <p className="text-sm font-bold text-slate-500">Ваша сделка</p>
          <h1 className="mt-1 text-2xl font-black tracking-[-0.03em] text-slate-950 sm:text-3xl">
            {formatUsdt(deal.usdtAmount)} → {formatRub(deal.rubAmount)}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {deal.id} · {formatDate(deal.createdAt)}
          </p>
        </div>
        <StatusChip status={deal.status} />
      </header>

      <Card className="rounded-[28px] border-slate-200 bg-white p-5 shadow-[0_18px_55px_rgba(15,23,42,0.08)] sm:p-7">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div>
            <div className="text-xs font-bold text-slate-400">Вы отправляете</div>
            <div className="mt-1 text-xl font-black text-slate-950 sm:text-2xl">{formatUsdt(deal.usdtAmount)}</div>
          </div>
          <ArrowRight size={20} className="text-slate-300" />
          <div className="text-right">
            <div className="text-xs font-bold text-slate-400">Вы получаете</div>
            <div className="mt-1 text-xl font-black text-slate-950 sm:text-2xl">{formatRub(deal.rubAmount)}</div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-500">
          <span>
            Курс <strong className="text-slate-900">{deal.rate.toFixed(2)} ₽</strong>
          </span>
          <span>
            Сеть <strong className="text-slate-900">{deal.network}</strong>
          </span>
          <span>
            Выплата <strong className="text-slate-900">{deal.paymentMethod.name}</strong>
          </span>
        </div>
      </Card>

      {slaOverdue ? (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-700">
          <div className="flex items-center gap-2 font-black">
            <AlertTriangle size={18} /> Время сделки истекло
          </div>
          <div className="mt-1 text-sm">Если следующий шаг не выполнен, обратитесь в поддержку.</div>
        </div>
      ) : null}

      {deal.status === "dispute_opened" ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
          <div className="flex items-center gap-2 font-black">
            <ShieldAlert size={18} /> Спор открыт
          </div>
          <div className="mt-1 text-sm">Поддержка Rivant уже проверяет историю сделки.</div>
        </div>
      ) : null}

      <Card className="rounded-[28px] border-[#15BDEB]/25 bg-white p-5 shadow-[0_18px_55px_rgba(21,189,235,0.10)] sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#159BD1]">Что сейчас</p>
        <h2 className="mt-2 text-3xl font-black tracking-[-0.035em] text-slate-950">{actionTitle(deal.status)}</h2>
        <div className="mt-3">
          <ActionState status={deal.status} />
        </div>

        {canTransfer ? (
          <div className="mt-5 rounded-2xl bg-[#F4F7FA] p-4">
            <div className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">Адрес {deal.network}</div>
            <div className="mt-2 flex items-center gap-2 break-all font-mono text-sm font-bold text-slate-800">
              {mockWalletAddress}
              <Copy size={15} className="shrink-0 text-[#159BD1]" />
            </div>
            <div className="mt-3 text-sm text-slate-500">
              Отправьте ровно <strong className="text-slate-900">{formatUsdt(deal.usdtAmount)}</strong>.
            </div>
          </div>
        ) : null}

        <div className="mt-5 grid gap-2">
          {canTransfer ? (
            <>
              <Button onClick={() => advanceClientSentUsdt(deal.id)}>Я отправил USDT</Button>
              <Button variant="secondary" onClick={() => cancelDeal(deal.id, "client")}>
                Отменить заявку
              </Button>
            </>
          ) : null}
          {deal.status === "rub_sent" || deal.status === "waiting_client_confirmation" ? (
            <Button variant="success" onClick={() => void confirmRubReceived()} disabled={backendActionPending}>
              Я получил RUB
            </Button>
          ) : null}
          {deal.status === "completed" ? <Button variant="secondary">Оставить отзыв</Button> : null}
        </div>
        {backendActionError ? <div className="mt-3 text-sm font-bold text-red-600">{backendActionError}</div> : null}
      </Card>

      <Card className="rounded-[28px] border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-black text-slate-950">Прогресс</h2>
          <span className={slaOverdue ? "text-sm font-bold text-orange-600" : "text-sm font-bold text-slate-400"}>
            {formatSla(deal.expiresAt)}
          </span>
        </div>
        <div className="mt-5">
          <DealStatusStepper status={deal.status} />
        </div>
      </Card>

      {executorIsVisible ? (
        <div className="flex items-center justify-between gap-4 rounded-[24px] border border-emerald-100 bg-emerald-50/70 px-5 py-4">
          <div>
            <div className="font-black text-slate-950">Исполнитель назначен</div>
            <div className="mt-1 text-sm text-slate-500">Ваш перевод обрабатывается под контролем Rivant.</div>
          </div>
          <div className="shrink-0 text-right text-sm">
            <div className="font-black text-emerald-700">На линии</div>
            <div className="mt-1 text-slate-500">≈ {deal.assignedExecutor.avgSpeedMinutes} мин</div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 font-black text-slate-800 shadow-sm transition hover:border-[#15BDEB]/40 hover:text-[#159BD1]"
        >
          <MessageCircle size={19} /> Чат с поддержкой
        </button>
        <details className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-center gap-2 px-4 font-black text-slate-800">
            <Headphones size={19} /> Нужна помощь?
          </summary>
          <div className="border-t border-slate-100 p-4 text-sm text-slate-500">
            Если перевод задерживается или данные не совпадают, откройте спор — история сделки сохранена.
            {deal.status !== "completed" && deal.status !== "cancelled" && deal.status !== "dispute_opened" ? (
              <Button className="mt-3 w-full" variant="danger" onClick={() => openDispute(deal.id, "client")}>
                Открыть спор
              </Button>
            ) : null}
          </div>
        </details>
      </div>

      <details className="rounded-2xl border border-slate-200 bg-white">
        <summary className="cursor-pointer list-none px-5 py-4 text-sm font-black text-slate-700">
          Детали и история сделки
        </summary>
        <div className="border-t border-slate-100 p-4">
          <EventLog events={deal.events} />
        </div>
      </details>

      {chatOpen ? (
        <div className="fixed inset-0 z-[90] flex justify-end bg-slate-950/35 backdrop-blur-sm" role="presentation">
          <button className="absolute inset-0" aria-label="Закрыть чат" onClick={() => setChatOpen(false)} />
          <aside
            className="client-chat-drawer relative z-10 flex h-full w-full max-w-[440px] flex-col bg-white p-3 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Чат с поддержкой"
          >
            <div className="flex items-center justify-between px-2 pb-3 pt-1">
              <div>
                <div className="font-black text-slate-950">Чат с поддержкой</div>
                <div className="text-xs text-slate-500">Rivant видит историю сделки</div>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-600"
                aria-label="Закрыть чат"
              >
                <X size={19} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden rounded-[24px]">
              <DealChat deal={deal} compact />
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function ActionState({ status }: { status: string }) {
  if (status === "usdt_received" || status === "rub_payout_in_progress") {
    return <p className="text-sm leading-6 text-slate-500">USDT получен. Rivant готовит RUB-выплату.</p>;
  }
  if (status === "rub_sent" || status === "waiting_client_confirmation") {
    return <p className="text-sm leading-6 text-slate-500">Проверьте поступление RUB и подтвердите получение.</p>;
  }
  if (status === "dispute_opened") {
    return (
      <p className="text-sm leading-6 text-red-600">
        Поддержка проверяет сделку. Новых действий от вас пока не требуется.
      </p>
    );
  }
  if (status === "cancelled") {
    return <p className="text-sm leading-6 text-slate-500">Заявка отменена. Вы можете создать новый обмен.</p>;
  }
  if (status === "expired") {
    return <p className="text-sm leading-6 text-slate-500">Создайте новую заявку, чтобы получить актуальный курс.</p>;
  }
  if (status === "completed") {
    return <p className="text-sm leading-6 text-emerald-700">RUB получены, сделка закрыта.</p>;
  }
  return <p className="text-sm leading-6 text-slate-500">Переведите USDT на адрес Rivant и подтвердите отправку.</p>;
}

function actionTitle(status: string) {
  if (status === "dispatching_executor") return "Назначаем исполнителя";
  if (status === "executor_assigned" || status === "executor_accepted" || status === "waiting_for_usdt") {
    return "Отправьте USDT";
  }
  if (status === "usdt_received" || status === "rub_payout_in_progress") return "Готовим выплату";
  if (status === "rub_sent" || status === "waiting_client_confirmation") return "RUB отправлены";
  if (status === "completed") return "Сделка завершена";
  if (status === "dispute_opened") return "Спор в работе";
  if (status === "cancelled") return "Заявка отменена";
  if (status === "expired") return "Время заявки истекло";
  return "Отправьте USDT";
}
