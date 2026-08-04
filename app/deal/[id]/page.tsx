"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Headphones,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";

import { AuthGate } from "@/components/auth/auth-gate";
import { DealStatusStepper } from "@/components/deals/deal-status-stepper";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  ClientApiError,
  clientErrorMessage,
  mutateClientDeal,
  openClientSupportCase,
  readClientDeal,
  type ClientApiDeal,
} from "@/lib/client-ui-api";
import { mockWalletAddress } from "@/lib/mock-data";
import { useMockStore } from "@/lib/mock-store";
import type { Deal, DealLifecycleStatus, DealSupportReason, UsdtNetwork } from "@/lib/types";
import { cn, formatDate, formatRub, formatUsdt } from "@/lib/utils";

const USE_BACKEND = process.env.NEXT_PUBLIC_APP_MODE !== "mock";
const POLLING_INTERVAL_MS = 8_000;
const terminalStatuses = new Set<DealLifecycleStatus>(["completed", "cancelled", "expired"]);
const backendDepositAddresses: Partial<Record<UsdtNetwork, string>> = {
  TRC20: process.env.NEXT_PUBLIC_RIVANT_USDT_TRC20_ADDRESS,
  ERC20: process.env.NEXT_PUBLIC_RIVANT_USDT_ERC20_ADDRESS,
  BEP20: process.env.NEXT_PUBLIC_RIVANT_USDT_BEP20_ADDRESS,
};

const supportReasons: Array<{ value: DealSupportReason; label: string }> = [
  { value: "payment_delayed", label: "Платёж задерживается" },
  { value: "partial_payment", label: "Пришла не вся сумма" },
  { value: "payment_not_found", label: "Платёж не найден" },
  { value: "wrong_amount", label: "Сумма не совпадает" },
  { value: "other", label: "Другая проблема" },
];

const statusMeta: Record<DealLifecycleStatus, { label: string; className: string }> = {
  waiting_for_usdt: { label: "Ожидается USDT", className: "border-cyan-200 bg-cyan-50 text-cyan-700" },
  client_reported_usdt_sent: {
    label: "USDT отправлены",
    className: "border-blue-200 bg-blue-50 text-blue-700",
  },
  usdt_received: { label: "USDT получены", className: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  executor_assigned: { label: "Исполнитель назначен", className: "border-sky-200 bg-sky-50 text-sky-700" },
  executor_accepted: { label: "Заявка принята", className: "border-cyan-200 bg-cyan-50 text-cyan-700" },
  rub_payout_in_progress: { label: "Выплата RUB", className: "border-amber-200 bg-amber-50 text-amber-700" },
  rub_sent: { label: "RUB отправлены", className: "border-teal-200 bg-teal-50 text-teal-700" },
  usdt_release_pending: { label: "Выдача USDT", className: "border-violet-200 bg-violet-50 text-violet-700" },
  support_review: { label: "Проверка поддержки", className: "border-orange-200 bg-orange-50 text-orange-700" },
  completed: { label: "Завершена", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Отменена", className: "border-zinc-200 bg-zinc-50 text-zinc-600" },
  expired: { label: "Истекла", className: "border-zinc-200 bg-zinc-50 text-zinc-600" },
  rate_locked: { label: "Курс зафиксирован", className: "border-sky-200 bg-sky-50 text-sky-700" },
  dispatching_executor: { label: "Назначаем исполнителя", className: "border-blue-200 bg-blue-50 text-blue-700" },
  waiting_client_confirmation: { label: "RUB отправлены", className: "border-teal-200 bg-teal-50 text-teal-700" },
  dispute_opened: { label: "Проверка поддержки", className: "border-orange-200 bg-orange-50 text-orange-700" },
};

function mapMockDeal(deal: Deal): ClientApiDeal {
  return {
    id: deal.id,
    clientId: deal.clientId,
    status: deal.status,
    usdtAmount: deal.usdtAmount,
    rubAmount: deal.rubAmount,
    rate: deal.rate,
    network: deal.network,
    createdAt: deal.createdAt,
    updatedAt: deal.updatedAt,
    expiresAt: deal.expiresAt,
    payoutDueAt: deal.expiresAt,
    merchantAssignedAt: null,
    merchantAcceptedAt: null,
    completedAt: deal.status === "completed" ? deal.updatedAt : null,
    paymentDetails: {
      methodType: deal.paymentMethod.type,
      bankName: deal.paymentMethod.name,
      maskedRecipient: deal.paymentMethod.name,
    },
    payoutParts: [],
    events: deal.events.map((event) => ({
      id: event.id,
      actor: event.actor,
      eventType: event.type,
      previousStatus: null,
      newStatus: null,
      payload: { title: event.title, description: event.description },
      createdAt: event.createdAt,
    })),
    supportCases: [],
  };
}

function StatusChip({ status }: { status: DealLifecycleStatus }) {
  const meta = statusMeta[status];
  return (
    <span className={cn("inline-flex w-fit whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-black", meta.className)}>
      {meta.label}
    </span>
  );
}

function actionCopy(status: DealLifecycleStatus) {
  if (status === "waiting_for_usdt" || status === "rate_locked") {
    return { title: "Отправьте USDT", text: "Отправьте USDT по указанным реквизитам и подтвердите перевод." };
  }
  if (status === "client_reported_usdt_sent") {
    return { title: "Проверяем USDT", text: "Проверяем поступление USDT. Повторное подтверждение не требуется." };
  }
  if (status === "usdt_received" || status === "dispatching_executor") {
    return { title: "Подбираем исполнителя", text: "USDT получены Rivant. Назначаем исполнителя для выплаты." };
  }
  if (status === "executor_assigned") {
    return { title: "Исполнитель назначен", text: "Исполнитель назначен обезличенно и готовится принять заявку." };
  }
  if (status === "executor_accepted") {
    return { title: "Заявка принята", text: "Исполнитель принял заявку и готовит выплату RUB." };
  }
  if (status === "rub_payout_in_progress") {
    return { title: "RUB переводятся", text: "Исполнитель переводит RUB. Статус обновится после отправки частей выплаты." };
  }
  if (status === "rub_sent" || status === "waiting_client_confirmation") {
    return { title: "Проверьте RUB", text: "Исполнитель сообщил, что RUB переведены. Проверьте поступление всей суммы." };
  }
  if (status === "usdt_release_pending") {
    return { title: "Готовим выдачу USDT", text: "RUB подтверждены. Rivant готовит выдачу USDT исполнителю." };
  }
  if (status === "support_review" || status === "dispute_opened") {
    return { title: "Обращение принято", text: "USDT остаются в резерве Rivant до решения поддержки." };
  }
  if (status === "completed") {
    return { title: "Сделка завершена", text: "RUB получены, а USDT выданы исполнителю администратором Rivant." };
  }
  if (status === "cancelled") return { title: "Заявка отменена", text: "Создайте новую заявку для продолжения обмена." };
  return { title: "Время заявки истекло", text: "Создайте новую заявку, чтобы получить актуальные условия." };
}

function ErrorState({ error, onRetry }: { error: ClientApiError; onRetry: () => void }) {
  const title = error.status === 401 ? "Сессия закрытой beta истекла" : error.status === 403 ? "Нет доступа" : error.status === 404 ? "Сделка не найдена" : "Не удалось загрузить сделку";
  return (
    <Card className="mx-auto max-w-[760px] border-slate-200 bg-white p-8 shadow-sm">
      <h1 className="text-2xl font-black text-slate-950">{title}</h1>
      <p className="mt-2 text-slate-500">{clientErrorMessage(error, "Проверьте соединение и попробуйте снова.")}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {error.status === 401 ? <Link href="/beta-access" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#15BDEB] px-4 py-2.5 text-sm font-bold text-[#06111D] shadow-[0_14px_30px_rgba(21,189,235,0.28)]">Войти в beta</Link> : null}
        {error.status !== 403 && error.status !== 404 ? <Button onClick={onRetry}>Повторить</Button> : null}
        <Link href="/" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#dbe3ec] bg-white px-4 py-2.5 text-sm font-bold text-slate-700 shadow-sm">На главную</Link>
      </div>
    </Card>
  );
}

function LoadingState() {
  return (
    <div className="mx-auto max-w-[760px] animate-pulse space-y-4" aria-label="Загружаем сделку">
      <div className="h-24 rounded-[24px] bg-white" />
      <div className="h-64 rounded-[28px] bg-white" />
      <div className="h-48 rounded-[28px] bg-white" />
    </div>
  );
}

export default function DealPage() {
  const params = useParams<{ id: string }>();
  const { deals, advanceClientSentUsdt, openDispute, completeDeal, authState } = useMockStore();
  const mockDeal = deals.find((item) => item.id === params.id);
  const [backendDeal, setBackendDeal] = useState<ClientApiDeal | null>(null);
  const [readPending, setReadPending] = useState(USE_BACKEND);
  const [readError, setReadError] = useState<ClientApiError | null>(null);
  const [refreshPending, setRefreshPending] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionPending, setActionPending] = useState<"report" | "confirm" | "support" | null>(null);
  const [actionError, setActionError] = useState("");
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportReason, setSupportReason] = useState<DealSupportReason>("payment_delayed");
  const [supportComment, setSupportComment] = useState("");
  const [copyStatus, setCopyStatus] = useState<"idle" | "success" | "error">("idle");
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdsRef = useRef(new Map<string, string>());
  const deal = USE_BACKEND ? backendDeal : mockDeal ? mapMockDeal(mockDeal) : null;

  const refreshDeal = useCallback(async (showLoading = false) => {
    if (!USE_BACKEND || inFlightRef.current) return;
    inFlightRef.current = true;
    setRefreshPending(true);
    if (showLoading) setReadPending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const nextDeal = await readClientDeal(params.id, controller.signal);
      setBackendDeal(nextDeal);
      setReadError(null);
      setNowMs(Date.now());
    } catch (error) {
      if (controller.signal.aborted) return;
      const apiError = error instanceof ClientApiError ? error : new ClientApiError(0, "Deal request failed.");
      setReadError(apiError);
      if ([401, 403, 404].includes(apiError.status)) setBackendDeal(null);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      inFlightRef.current = false;
      setRefreshPending(false);
      setReadPending(false);
    }
  }, [params.id, setBackendDeal, setNowMs, setReadError, setReadPending, setRefreshPending]);

  useEffect(() => {
    if (!USE_BACKEND) return;
    void refreshDeal(true);
    return () => abortRef.current?.abort();
  }, [refreshDeal]);

  useEffect(() => {
    if (!USE_BACKEND || !backendDeal || terminalStatuses.has(backendDeal.status)) return;
    let timer: number | undefined;
    let cancelled = false;
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (!cancelled && document.visibilityState === "visible") await refreshDeal(false);
        if (!cancelled) schedule();
      }, POLLING_INTERVAL_MS);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [backendDeal, refreshDeal]);

  useEffect(() => {
    if (copyStatus === "idle") return;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  const runMutation = async (action: "report-usdt-sent" | "confirm") => {
    if (!deal || actionPending) return;
    const actionKey = `${deal.id}:${action}`;
    const requestId = requestIdsRef.current.get(actionKey) ?? crypto.randomUUID();
    requestIdsRef.current.set(actionKey, requestId);
    setActionPending(action === "confirm" ? "confirm" : "report");
    setActionError("");
    try {
      if (!USE_BACKEND) {
        if (action === "report-usdt-sent") advanceClientSentUsdt(deal.id);
        else completeDeal(deal.id, "client");
        requestIdsRef.current.delete(actionKey);
        return;
      }
      setBackendDeal(await mutateClientDeal(deal.id, action, requestId));
      requestIdsRef.current.delete(actionKey);
      await refreshDeal(false);
    } catch (error) {
      setActionError(clientErrorMessage(error, "Не удалось выполнить действие. Попробуйте ещё раз."));
      if (error instanceof ClientApiError && [401, 403, 404].includes(error.status)) {
        setReadError(error);
        setBackendDeal(null);
      }
      if (error instanceof ClientApiError && error.status === 409) await refreshDeal(false);
    } finally {
      setActionPending(null);
    }
  };

  const submitSupport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deal || actionPending) return;
    const actionKey = `${deal.id}:support:${supportReason}:${supportComment}`;
    const requestId = requestIdsRef.current.get(actionKey) ?? crypto.randomUUID();
    requestIdsRef.current.set(actionKey, requestId);
    setActionPending("support");
    setActionError("");
    try {
      if (!USE_BACKEND) {
        openDispute(deal.id, "client");
      } else {
        setBackendDeal(await openClientSupportCase(deal.id, requestId, { reason: supportReason, comment: supportComment }));
        await refreshDeal(false);
      }
      requestIdsRef.current.delete(actionKey);
      setSupportOpen(false);
    } catch (error) {
      setActionError(clientErrorMessage(error, "Не удалось отправить обращение."));
      if (error instanceof ClientApiError && [401, 403, 404].includes(error.status)) {
        setReadError(error);
        setBackendDeal(null);
      }
    } finally {
      setActionPending(null);
    }
  };

  const copyWalletAddress = async (walletAddress: string) => {
    try {
      await navigator.clipboard.writeText(walletAddress);
      setCopyStatus("success");
    } catch {
      setCopyStatus("error");
    }
  };

  if (!USE_BACKEND && authState.user?.role !== "client") {
    return <AuthGate message="Для просмотра клиентской части включите режим “Клиент”." previewRole="client" />;
  }
  if (USE_BACKEND && readPending && !deal) return <LoadingState />;
  if (USE_BACKEND && readError && !deal) return <ErrorState error={readError} onRetry={() => void refreshDeal(true)} />;
  if (!deal) {
    return <ErrorState error={new ClientApiError(404, "Deal not found.")} onRetry={() => void refreshDeal(true)} />;
  }

  const copy = actionCopy(deal.status);
  const canReport = deal.status === "waiting_for_usdt" || deal.status === "rate_locked";
  const canConfirm = deal.status === "rub_sent" || deal.status === "waiting_client_confirmation";
  const executorVisible = [
    "executor_assigned",
    "executor_accepted",
    "rub_payout_in_progress",
    "rub_sent",
    "usdt_release_pending",
    "support_review",
    "completed",
  ].includes(deal.status);
  const payoutParts = (deal.payoutParts ?? []).filter((part) => part.sentAt);
  const payoutDueAt = deal.payoutDueAt ? new Date(deal.payoutDueAt).getTime() : null;
  const payoutOverdue = deal.status === "rub_payout_in_progress" && payoutDueAt !== null && payoutDueAt < nowMs;
  const paymentName = deal.paymentDetails?.bankName ?? deal.paymentDetails?.maskedRecipient ?? "Банк получателя";
  const canOpenSupport = !["completed", "support_review", "dispute_opened"].includes(deal.status);
  const depositAddress = USE_BACKEND ? backendDepositAddresses[deal.network]?.trim() : mockWalletAddress;

  const currentAction = (
    <>
      <p className="text-xs font-black uppercase tracking-[0.16em] text-[#159BD1]">Что делать сейчас</p>
      <h2 className="mt-2 text-3xl font-black tracking-[-0.035em] text-slate-950">{copy.title}</h2>
      <p className="mt-3 text-sm leading-6 text-slate-500">{copy.text}</p>

      {canReport ? (
        <div className="mt-5 rounded-2xl bg-[#F4F7FA] p-4">
          {depositAddress ? (
            <>
              <div className="flex items-center justify-between gap-3 text-xs font-bold uppercase tracking-[0.12em] text-slate-400">
                <span>Адрес {deal.network}</span>
                <button type="button" onClick={() => void copyWalletAddress(depositAddress)} className="grid h-9 w-9 place-items-center rounded-lg text-[#159BD1]" aria-label="Скопировать адрес">
                  <Copy size={15} />
                </button>
              </div>
              <div className="mt-2 break-all font-mono text-sm font-bold text-slate-800">{depositAddress}</div>
              {copyStatus !== "idle" ? <div className={cn("mt-2 text-xs font-bold", copyStatus === "success" ? "text-emerald-700" : "text-red-600")} role="status">{copyStatus === "success" ? "Адрес скопирован" : "Не удалось скопировать"}</div> : null}
              <div className="mt-3 text-sm text-slate-500">Отправьте ровно <strong className="text-slate-900">{formatUsdt(deal.usdtAmount)}</strong>.</div>
            </>
          ) : (
            <div className="flex gap-3 text-sm leading-6 text-amber-800" role="alert">
              <AlertTriangle className="mt-0.5 shrink-0" size={18} />
              <span>Адрес для сети {deal.network} не настроен. Не переводите USDT и обратитесь в поддержку.</span>
            </div>
          )}
        </div>
      ) : null}

      <div className="mt-5 grid gap-2">
        {canReport ? <Button onClick={() => void runMutation("report-usdt-sent")} disabled={actionPending !== null || !depositAddress}>{actionPending === "report" ? "Отправляем…" : "Я отправил USDT"}</Button> : null}
        {canConfirm ? <Button variant="success" onClick={() => void runMutation("confirm")} disabled={actionPending !== null}>{actionPending === "confirm" ? "Подтверждаем…" : "RUB получены"}</Button> : null}
        {canConfirm ? <Button variant="secondary" onClick={() => setSupportOpen(true)} disabled={actionPending !== null}>Обратиться в поддержку</Button> : null}
      </div>
      {actionError ? <p className="mt-3 text-sm font-bold text-red-600" role="alert">{actionError}</p> : null}
    </>
  );

  const payoutPartsView = payoutParts.length ? (
    <Card className="rounded-[24px] border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-black text-slate-950">Переводы RUB</h2>
      <div className="mt-4 grid gap-2">
        {payoutParts.map((part) => (
          <div key={part.id} className="flex items-center justify-between gap-4 rounded-2xl bg-[#F4F7FA] px-4 py-3">
            <div>
              <div className="text-sm font-black text-slate-900">Перевод {part.sequenceNo} из {deal.payoutParts?.length ?? payoutParts.length}</div>
              <div className="mt-1 text-xs text-slate-500">{part.bankName ?? part.methodType} · {part.sentAt ? formatDate(part.sentAt) : ""}</div>
            </div>
            <div className="text-right">
              <div className="font-black text-slate-950">{formatRub(part.amountRub)}</div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 size={13} /> Отправлен</div>
            </div>
          </div>
        ))}
      </div>
    </Card>
  ) : null;

  const progressView = (
    <Card className="rounded-[28px] border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-950">Прогресс</h2>
        <button type="button" onClick={() => void refreshDeal(false)} disabled={refreshPending || !USE_BACKEND} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold text-[#1768B5] disabled:text-slate-400">
          <RefreshCw size={15} className={cn(refreshPending && "animate-spin")} /> Обновить
        </button>
      </div>
      <div className="mt-5"><DealStatusStepper status={deal.status} events={deal.events} /></div>
    </Card>
  );

  return (
    <>
      <div className="client-deal-mobile-app space-y-2.5 pb-28">
        <section className="rounded-[24px] border border-white/80 bg-white px-4 py-4 shadow-[0_14px_38px_rgba(15,23,42,0.08)]">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-400">Ваша сделка</p><h1 className="mt-1.5 text-[30px] font-black leading-none tracking-[-0.045em] text-[#071427]">{formatUsdt(deal.usdtAmount)}</h1><p className="mt-2 text-sm font-bold text-slate-500">К получению <strong className="text-[#1768B5]">{formatRub(deal.rubAmount)}</strong></p></div>
            <StatusChip status={deal.status} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[10px] text-slate-400"><span>Курс <strong className="mt-0.5 block text-xs text-slate-800">{deal.rate.toFixed(2)} ₽</strong></span><span>Сеть <strong className="mt-0.5 block text-xs text-slate-800">{deal.network}</strong></span><span>Выплата <strong className="mt-0.5 block truncate text-xs text-slate-800">{paymentName}</strong></span></div>
        </section>
        {payoutOverdue ? <div className="flex items-center gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-xs font-bold text-orange-700"><AlertTriangle size={16} /> Выплата задерживается — поддержка доступна.</div> : null}
        {(deal.status === "support_review" || deal.status === "dispute_opened") ? <div className="flex items-center gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-xs font-bold text-orange-700"><ShieldAlert size={16} /> Обращение принято. USDT остаются в резерве Rivant.</div> : null}
        <section className="rounded-[24px] border border-[#CDEAF6] bg-white px-4 py-4 shadow-[0_16px_42px_rgba(21,145,190,0.10)]">{currentAction}</section>
        {executorVisible ? <div className="flex items-center justify-between gap-3 rounded-[18px] bg-emerald-50 px-3.5 py-3"><div><div className="text-xs font-black text-slate-900">Исполнитель назначен</div><div className="mt-0.5 text-[11px] text-slate-500">Перевод под контролем Rivant</div></div><div className="text-right text-[11px] font-bold text-emerald-700">Обезличенно</div></div> : null}
        {payoutPartsView}
        {progressView}
        {canOpenSupport ? <button type="button" onClick={() => setSupportOpen(true)} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[16px] border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 shadow-sm"><Headphones size={17} /> Обратиться в поддержку</button> : null}
      </div>

      <div className="client-deal-desktop-app mx-auto max-w-[760px] space-y-5 pb-24">
        <header className="flex items-start justify-between gap-4 px-1"><div><p className="text-sm font-bold text-slate-500">Ваша сделка</p><h1 className="mt-1 text-2xl font-black tracking-[-0.03em] text-slate-950 sm:text-3xl">{formatUsdt(deal.usdtAmount)} <ArrowRight size={20} className="mx-1 inline text-slate-300" /> {formatRub(deal.rubAmount)}</h1><p className="mt-1 text-xs text-slate-400">{deal.id} · {formatDate(deal.createdAt)}</p></div><StatusChip status={deal.status} /></header>
        <Card className="rounded-[28px] border-slate-200 bg-white p-5 shadow-[0_18px_55px_rgba(15,23,42,0.08)] sm:p-7"><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3"><div><div className="text-xs font-bold text-slate-400">Вы отправляете</div><div className="mt-1 text-xl font-black text-slate-950 sm:text-2xl">{formatUsdt(deal.usdtAmount)}</div></div><ArrowRight size={20} className="text-slate-300" /><div className="text-right"><div className="text-xs font-bold text-slate-400">Вы получаете</div><div className="mt-1 text-xl font-black text-slate-950 sm:text-2xl">{formatRub(deal.rubAmount)}</div></div></div><div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-500"><span>Курс <strong className="text-slate-900">{deal.rate.toFixed(2)} ₽</strong></span><span>Сеть <strong className="text-slate-900">{deal.network}</strong></span><span>Выплата <strong className="text-slate-900">{paymentName}</strong></span></div></Card>
        {payoutOverdue ? <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-700"><div className="flex items-center gap-2 font-black"><AlertTriangle size={18} /> Выплата задерживается</div><div className="mt-1 text-sm">Исполнитель превысил ожидаемое время. Поддержка доступна.</div></div> : null}
        {(deal.status === "support_review" || deal.status === "dispute_opened") ? <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-700"><div className="flex items-center gap-2 font-black"><ShieldAlert size={18} /> Обращение принято</div><div className="mt-1 text-sm">USDT остаются в резерве Rivant до решения поддержки.</div></div> : null}
        <Card className="rounded-[28px] border-[#15BDEB]/25 bg-white p-5 shadow-[0_18px_55px_rgba(21,189,235,0.10)] sm:p-7">{currentAction}</Card>
        {payoutPartsView}
        {executorVisible ? <div className="flex items-center justify-between gap-4 rounded-[24px] border border-emerald-100 bg-emerald-50/70 px-5 py-4"><div><div className="font-black text-slate-950">Исполнитель назначен</div><div className="mt-1 text-sm text-slate-500">Ваш перевод обрабатывается под контролем Rivant.</div></div><div className="shrink-0 text-right text-sm font-black text-emerald-700">Обезличенно</div></div> : null}
        {progressView}
        {canOpenSupport ? <button type="button" onClick={() => setSupportOpen(true)} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 font-black text-slate-800 shadow-sm transition hover:border-[#15BDEB]/40 hover:text-[#159BD1]"><Headphones size={19} /> Обратиться в поддержку</button> : null}
      </div>

      {supportOpen ? (
        <div className="fixed inset-0 z-[90] flex justify-end bg-slate-950/35 backdrop-blur-sm" role="presentation">
          <button className="absolute inset-0" aria-label="Закрыть поддержку" onClick={() => setSupportOpen(false)} />
          <aside className="relative z-10 flex h-full w-full max-w-[440px] flex-col bg-white p-5 shadow-2xl" role="dialog" aria-modal="true" aria-label="Обращение в поддержку">
            <div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black text-slate-950">Обратиться в поддержку</h2><p className="mt-1 text-xs text-slate-500">История сделки уже доступна Rivant</p></div><button type="button" onClick={() => setSupportOpen(false)} className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-600" aria-label="Закрыть"><X size={19} /></button></div>
            <form className="mt-6 grid gap-4" onSubmit={submitSupport}>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Причина<select value={supportReason} onChange={(event) => setSupportReason(event.target.value as DealSupportReason)} className="min-h-12 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#15BDEB]">{supportReasons.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}</select></label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Комментарий<textarea value={supportComment} onChange={(event) => setSupportComment(event.target.value)} maxLength={2000} rows={5} className="resize-none rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-[#15BDEB]" placeholder="Опишите, что произошло" /></label>
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500"><strong className="block text-slate-700">Подтверждающие материалы</strong><span className="mt-1 block">Загрузка файлов появится позже. Сейчас никакой фиктивный файл или URL не отправляется.</span></div>
              {actionError ? <p className="text-sm font-bold text-red-600" role="alert">{actionError}</p> : null}
              <Button type="submit" disabled={actionPending !== null}>{actionPending === "support" ? "Отправляем…" : "Отправить обращение"}</Button>
            </form>
          </aside>
        </div>
      ) : null}
    </>
  );
}
