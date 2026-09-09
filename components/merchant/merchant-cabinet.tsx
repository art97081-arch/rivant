"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileCheck2,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  MerchantUiApiError,
  createMerchantUiPayoutPlan,
  listMerchantUiDeals,
  markMerchantUiPartSent,
  merchantUiErrorMessage,
  mutateMerchantUiDeal,
  readMerchantUiDeal,
  type MerchantApiDeal,
  type MerchantPayoutPart,
} from "@/lib/merchant-ui-api";
import type { DealLifecycleStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const POLLING_INTERVAL_MS = 8_000;
const terminalStatuses = new Set<DealLifecycleStatus>(["completed", "cancelled", "expired"]);

const statusLabels: Record<DealLifecycleStatus, string> = {
  waiting_for_usdt: "Ожидается USDT",
  client_reported_usdt_sent: "USDT отправлены клиентом",
  usdt_received: "USDT получены Rivant",
  executor_assigned: "Новая заявка",
  executor_accepted: "Заявка принята",
  rub_payout_in_progress: "Выплата RUB",
  rub_sent: "RUB отправлены",
  usdt_release_pending: "Ожидается выдача USDT",
  support_review: "Проверка поддержки",
  completed: "Завершена",
  cancelled: "Отменена",
  expired: "Истекла",
  rate_locked: "Курс зафиксирован",
  dispatching_executor: "Назначение исполнителя",
  waiting_client_confirmation: "Ожидается клиент",
  dispute_opened: "Проверка поддержки",
};

const progressByStatus: Record<DealLifecycleStatus, number> = {
  waiting_for_usdt: 5,
  rate_locked: 5,
  client_reported_usdt_sent: 10,
  usdt_received: 20,
  dispatching_executor: 25,
  executor_assigned: 30,
  executor_accepted: 45,
  rub_payout_in_progress: 65,
  rub_sent: 80,
  waiting_client_confirmation: 80,
  usdt_release_pending: 92,
  support_review: 65,
  dispute_opened: 65,
  completed: 100,
  cancelled: 100,
  expired: 100,
};

const timelineSteps = [
  { status: "executor_assigned", label: "Заявка назначена" },
  { status: "executor_accepted", label: "Заявка принята" },
  { status: "rub_payout_in_progress", label: "Выплата начата" },
  { status: "rub_sent", label: "Фиат переведён" },
  { status: "usdt_release_pending", label: "Клиент подтвердил RUB" },
  { status: "completed", label: "USDT выданы" },
] as const;

const timelineIndex: Partial<Record<DealLifecycleStatus, number>> = {
  executor_assigned: 0,
  executor_accepted: 1,
  rub_payout_in_progress: 2,
  rub_sent: 3,
  waiting_client_confirmation: 3,
  usdt_release_pending: 4,
  completed: 5,
};

type PlanDraftPart = {
  sequenceNo: number;
  amountRub: string;
  methodType: "bank" | "sbp" | "card";
  bankName: string;
  proofReference: string;
};

function formatRub(value: string | number) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${amount.toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₽`;
}

function formatUsdt(value: string | null) {
  if (!value) return "Недоступно";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${amount.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 8 })} USDT`;
}

function merchantPayoutAmount(deal: MerchantApiDeal) {
  return deal.merchantUsdtPayoutAmount ?? deal.release.amount;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function formatRelativeDate(value: string | null) {
  if (!value) return "—";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return formatDate(value);
}

function splitRubAmount(total: string, count: number): PlanDraftPart[] {
  const cents = Math.round(Number(total) * 100);
  const base = Math.floor(cents / count);
  return Array.from({ length: count }, (_, index) => {
    const partCents = index === count - 1 ? cents - base * (count - 1) : base;
    return {
      sequenceNo: index + 1,
      amountRub: (partCents / 100).toFixed(2),
      methodType: "sbp" as const,
      bankName: "",
      proofReference: "",
    };
  });
}

function statusTone(status: DealLifecycleStatus) {
  if (status === "completed") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (["support_review", "dispute_opened", "cancelled", "expired"].includes(status)) {
    return "border-red-200 bg-red-50 text-red-700";
  }
  if (["rub_sent", "waiting_client_confirmation", "usdt_release_pending"].includes(status)) {
    return "border-violet-200 bg-violet-50 text-violet-700";
  }
  if (status === "rub_payout_in_progress") return "border-amber-200 bg-amber-50 text-amber-700";
  return "border-blue-200 bg-blue-50 text-blue-700";
}

function StatusBadge({ status }: { status: DealLifecycleStatus }) {
  return (
    <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-[11px] font-black", statusTone(status))}>
      {statusLabels[status]}
    </span>
  );
}

function Countdown({ seconds, overdue, large = false }: { seconds: number | null; overdue: boolean; large?: boolean }) {
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    setRemaining(seconds);
    if (seconds === null || seconds <= 0) return;
    const timer = window.setInterval(() => setRemaining((current) => (current === null ? null : Math.max(0, current - 1))), 1_000);
    return () => window.clearInterval(timer);
  }, [seconds]);

  if (remaining === null) return <span className="text-slate-400">После принятия</span>;
  const minutes = Math.floor(remaining / 60);
  const rest = remaining % 60;
  const danger = overdue || remaining === 0 || remaining <= 5 * 60;
  const warning = !danger && remaining <= 10 * 60;
  return (
    <span className={cn("font-black tabular-nums", large ? "text-4xl tracking-[-0.05em]" : "text-sm", danger && "text-red-600", warning && "text-amber-600", !danger && !warning && "text-slate-950")}>
      {remaining === 0 ? "00:00" : `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`}
    </span>
  );
}

function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  const status = error instanceof MerchantUiApiError ? error.status : 500;
  return (
    <section className="mx-auto grid min-h-[55vh] max-w-xl place-items-center px-4 text-center">
      <div className="w-full rounded-[28px] border border-slate-200 bg-white p-8 shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
        <AlertTriangle className="mx-auto text-amber-500" size={34} />
        <h1 className="mt-4 text-2xl font-black text-slate-950">{status === 401 ? "Сессия закрытой beta истекла" : status === 403 ? "Нет доступа" : status === 404 ? "Заявка не найдена" : "Merchant API недоступен"}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">{merchantUiErrorMessage(error, "Не удалось загрузить данные исполнителя.")}</p>
        <div className="mt-5 flex justify-center gap-2">
          {status === 401 ? <Link href="/beta-access" className="inline-flex min-h-11 items-center rounded-xl bg-[#1C63E7] px-5 text-sm font-black text-white">Войти снова</Link> : <Button onClick={retry}>Повторить</Button>}
        </div>
      </div>
    </section>
  );
}

function LoadingCards() {
  return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((item) => <div key={item} className="h-56 animate-pulse rounded-[24px] bg-slate-100" />)}</div>;
}

function useMerchantQueue() {
  const [deals, setDeals] = useState<MerchantApiDeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (initial = false) => {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    if (initial) setLoading(true);
    else setRefreshing(true);
    try {
      const summary = await listMerchantUiDeals(controller.signal);
      const detailed = await Promise.all(
        summary.map(async (deal) => {
          try {
            return await readMerchantUiDeal(deal.id, controller.signal);
          } catch {
            return deal;
          }
        }),
      );
      if (controller.signal.aborted) return;
      setDeals(detailed);
      setError(null);
    } catch (caughtError) {
      if (!controller.signal.aborted) setError(caughtError);
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(true);
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [load]);

  useEffect(() => {
    if (!deals.some((deal) => !terminalStatuses.has(deal.status))) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, POLLING_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [deals, load]);

  const replaceDeal = useCallback((deal: MerchantApiDeal) => {
    setDeals((current) => current.map((item) => (item.id === deal.id ? deal : item)));
  }, []);

  return { deals, loading, refreshing, error, load, replaceDeal };
}

function QueueHeading({ title, count, description }: { title: string; count: number; description: string }) {
  return <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><div className="flex items-center gap-2"><h2 className="text-[15px] font-black tracking-[-0.015em] text-slate-950">{title}</h2><span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#EDF3FF] px-1.5 text-[10px] font-black text-[#1C63E7]">{count}</span></div><p className="mt-1 text-[11px] font-medium text-slate-400">{description}</p></div></div>;
}

function EmptyQueue({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-slate-200 bg-white/55 px-4 py-8 text-center text-xs font-bold text-slate-400">{children}</div>;
}

function NewDealCard({ deal, onAccept, busy }: { deal: MerchantApiDeal; onAccept: (deal: MerchantApiDeal) => void; busy: boolean }) {
  return <article className="group flex min-h-[208px] flex-col rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_5px_18px_rgba(15,23,42,0.035)] transition duration-200 hover:-translate-y-0.5 hover:border-[#BFD4FA] hover:shadow-[0_12px_28px_rgba(28,99,231,0.08)]"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400">RUB к выплате</p><h3 className="mt-1 text-[25px] font-black tracking-[-0.04em] text-slate-950">{formatRub(deal.rubAmount)}</h3><p className="mt-1 text-[12px] font-black text-emerald-600">≈ {formatUsdt(merchantPayoutAmount(deal))}</p></div><StatusBadge status={deal.status} /></div><div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-slate-100 pt-3 text-[11px]"><Detail label="Банк / метод" value="После принятия" /><Detail label="Сеть" value={deal.network} /><Detail label="Назначена" value={formatRelativeDate(deal.merchantAssignedAt ?? deal.createdAt)} /><Detail label="Реквизиты" value="Скрыты" /></div><Button className="mt-auto min-h-10 w-full rounded-[10px] text-xs" onClick={() => onAccept(deal)} disabled={busy}>Принять заявку</Button></article>;
}

function ActiveDealRow({ deal }: { deal: MerchantApiDeal }) {
  const progress = progressByStatus[deal.status];
  return <Link href={`/merchant/deals/${deal.id}`} className="group grid gap-3 border-b border-slate-100 px-3 py-3.5 transition last:border-b-0 hover:bg-[#F7FAFF] sm:grid-cols-[minmax(150px,1.15fr)_minmax(150px,1fr)_minmax(120px,0.9fr)_72px_18px] sm:items-center"><div className="flex min-w-0 items-center gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-[#EEF4FF] text-[#1C63E7]"><FileCheck2 size={15} /></span><div className="min-w-0"><strong className="block text-[15px] font-black text-slate-950">{formatRub(deal.rubAmount)}</strong><span className="block truncate text-[10px] font-bold text-emerald-600">≈ {formatUsdt(merchantPayoutAmount(deal))}</span></div></div><div><div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-400"><span>{statusLabels[deal.status]}</span><span>{progress}%</span></div><div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${progress}%` }} /></div></div><div className="flex items-center justify-between gap-2 sm:block"><span className="text-[10px] font-bold text-slate-400 sm:hidden">Осталось</span><Countdown seconds={deal.remainingSeconds} overdue={deal.isPayoutOverdue} /></div><span className="text-[10px] font-black text-slate-500">{deal.network}</span><ChevronRight className="hidden text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500 sm:block" size={16} /></Link>;
}

function AttentionDealRow({ deal }: { deal: MerchantApiDeal }) {
  const hasPartialPayout = Boolean(deal.payoutPlan?.parts.some((part) => part.sentAt) && deal.payoutPlan.parts.some((part) => !part.sentAt));
  const label = deal.isPayoutOverdue ? "Просрочено" : deal.status === "completed" && !deal.merchantConfirmedUsdtAt ? "Подтвердите USDT" : ["rub_sent", "waiting_client_confirmation"].includes(deal.status) ? "Ждём клиента" : hasPartialPayout ? "Выплата не завершена" : statusLabels[deal.status];
  return <Link href={`/merchant/deals/${deal.id}`} className="group flex items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-b-0"><div><strong className="block text-[15px] font-black text-slate-950">{formatRub(deal.rubAmount)}</strong><span className="mt-1 block text-[10px] font-bold text-slate-400">{deal.network} · {formatRelativeDate(deal.updatedAt)}</span></div><div className="text-right"><span className={cn("inline-flex rounded-full px-2 py-1 text-[9px] font-black", deal.isPayoutOverdue ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600")}>{label}</span>{deal.isPayoutOverdue ? <div className="mt-1 text-[10px] font-black text-red-600"><Countdown seconds={deal.remainingSeconds} overdue /></div> : null}</div></Link>;
}

function DashboardFocusPanel({ deal, onAccept, busy }: { deal: MerchantApiDeal | null; onAccept: (deal: MerchantApiDeal) => void; busy: boolean }) {
  if (!deal) return <aside className="rounded-[18px] border border-[#E5EAF2] bg-white p-4"><h2 className="text-sm font-black text-slate-950">Следующее действие</h2><p className="mt-3 text-xs leading-5 text-slate-400">Нет сделок, требующих действия.</p></aside>;
  const isAssigned = deal.status === "executor_assigned";
  return <aside className="rounded-[18px] border border-[#DDE7F7] bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.045)]"><p className="text-[10px] font-black uppercase tracking-[0.15em] text-[#1C63E7]">Следующее действие</p><div className="mt-3 flex items-start justify-between gap-3"><div><strong className="block text-2xl font-black tracking-[-0.04em] text-slate-950">{formatRub(deal.rubAmount)}</strong><span className="mt-1 block text-xs font-black text-emerald-600">≈ {formatUsdt(merchantPayoutAmount(deal))}</span></div><StatusBadge status={deal.status} /></div><div className="mt-4 rounded-xl bg-[#F5F8FD] p-3"><span className="text-[10px] font-black uppercase tracking-[0.1em] text-slate-400">До завершения выплаты</span><div className="mt-1"><Countdown seconds={deal.remainingSeconds} overdue={deal.isPayoutOverdue} large /></div></div><div className="mt-3 grid grid-cols-2 gap-2 text-[11px]"><Detail label="Сеть" value={deal.network} /><Detail label="Этап" value={statusLabels[deal.status]} /></div>{isAssigned ? <Button className="mt-4 min-h-11 w-full rounded-[10px] text-xs" onClick={() => onAccept(deal)} disabled={busy}>Принять заявку</Button> : <Link href={`/merchant/deals/${deal.id}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-[10px] bg-[#1C63E7] px-4 text-xs font-black text-white transition hover:bg-[#1658D2]">Открыть сделку <ChevronRight size={15} /></Link>}</aside>;
}

export function MerchantCabinetDashboard() {
  const { deals, loading, refreshing, error, load, replaceDeal } = useMerchantQueue();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  const accept = async (deal: MerchantApiDeal) => {
    setBusyId(deal.id);
    setActionError("");
    try {
      replaceDeal(await mutateMerchantUiDeal(deal.id, "accept", crypto.randomUUID()));
    } catch (caughtError) {
      setActionError(merchantUiErrorMessage(caughtError, "Не удалось принять заявку."));
      if (caughtError instanceof MerchantUiApiError && caughtError.status === 409) await load(false);
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <div className="space-y-8"><LoadingCards /><LoadingCards /></div>;
  if (error && !deals.length) return <ErrorView error={error} retry={() => void load(true)} />;

  const newDeals = deals.filter((deal) => deal.status === "executor_assigned");
  const activeDeals = deals.filter((deal) => ["executor_accepted", "rub_payout_in_progress", "rub_sent", "waiting_client_confirmation", "usdt_release_pending"].includes(deal.status));
  const attentionDeals = deals.filter((deal) => {
    const hasPartialPayout = Boolean(deal.payoutPlan?.parts.some((part) => part.sentAt) && deal.payoutPlan.parts.some((part) => !part.sentAt));
    return ["support_review", "dispute_opened", "rub_sent", "waiting_client_confirmation"].includes(deal.status) || deal.isPayoutOverdue || hasPartialPayout || (deal.status === "completed" && !deal.merchantConfirmedUsdtAt);
  });

  const focusDeal = attentionDeals[0] ?? activeDeals[0] ?? newDeals[0] ?? null;
  return <div className="mx-auto max-w-[1440px] pb-24 lg:pb-6"><header className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#1C63E7]">Merchant workspace</p><h1 className="mt-1 text-[28px] font-black tracking-[-0.045em] text-slate-950">Панель мерчанта</h1><p className="mt-1 text-xs text-slate-400">Заявки, выплаты и операции, требующие вашего действия.</p></div><Button variant="secondary" className="min-h-10 rounded-[10px] text-xs" onClick={() => void load(false)} disabled={refreshing}><RefreshCw className={cn(refreshing && "animate-spin")} size={14} /> Обновить</Button></header>{actionError ? <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700">{actionError}</p> : null}<div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]"><div className="space-y-4"><section className="rounded-[18px] border border-[#E5EAF2] bg-[#FBFCFE] p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)]"><QueueHeading title="Новые заявки" count={newDeals.length} description="Реквизиты откроются только после принятия." />{newDeals.length ? <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{newDeals.map((deal) => <NewDealCard key={deal.id} deal={deal} onAccept={(item) => void accept(item)} busy={busyId !== null} />)}</div> : <EmptyQueue>Новых назначений нет</EmptyQueue>}</section><section className="rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)]"><QueueHeading title="Активные сделки" count={activeDeals.length} description="Текущий этап, прогресс и оставшееся время." />{activeDeals.length ? <div className="overflow-hidden rounded-xl border border-slate-100">{activeDeals.map((deal) => <ActiveDealRow key={deal.id} deal={deal} />)}</div> : <EmptyQueue>Активных выплат нет</EmptyQueue>}</section></div><div className="space-y-4 xl:sticky xl:top-20"><section className="rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)]"><QueueHeading title="Требуют внимания" count={attentionDeals.length} description="SLA и обращения поддержки." />{attentionDeals.length ? <div>{attentionDeals.map((deal) => <AttentionDealRow key={deal.id} deal={deal} />)}</div> : <EmptyQueue>Срочных сделок нет</EmptyQueue>}</section><DashboardFocusPanel deal={focusDeal} onAccept={(item) => void accept(item)} busy={busyId !== null} /></div></div></div>;
}

function DealTimeline({ status }: { status: DealLifecycleStatus }) {
  const current = timelineIndex[status] ?? (status === "support_review" || status === "dispute_opened" ? 2 : 0);
  return (
    <section className="order-3 rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)] lg:order-1">
      <div className="flex items-center justify-between"><h2 className="text-[15px] font-black text-slate-950">Timeline сделки</h2>{status === "support_review" || status === "dispute_opened" ? <span className="rounded-full bg-red-50 px-2 py-1 text-[9px] font-black text-red-600">Пауза поддержки</span> : null}</div>
      <div className="mt-4 grid gap-0 sm:grid-cols-6 sm:gap-1">
        {timelineSteps.map((step, index) => {
          const done = index <= current;
          return <div key={step.status} className="relative flex gap-3 pb-3 sm:block sm:pb-0 sm:text-center"><span className={cn("relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border text-[10px] font-black sm:mx-auto", done ? "border-[#1C63E7] bg-[#1C63E7] text-white" : "border-slate-200 bg-white text-slate-400")}>{done ? <Check size={12} /> : index + 1}</span>{index < timelineSteps.length - 1 ? <span className={cn("absolute left-[13px] top-7 h-[calc(100%-28px)] w-px sm:left-[calc(50%+14px)] sm:top-[13px] sm:h-px sm:w-[calc(100%-18px)]", done && index < current ? "bg-[#1C63E7]" : "bg-slate-200")} /> : null}<span className={cn("pt-1 text-[11px] font-bold sm:mt-2 sm:block sm:px-1 sm:text-[9px] sm:leading-3.5", done ? "text-slate-800" : "text-slate-400")}>{step.label}</span></div>;
        })}
      </div>
    </section>
  );
}

function PaymentDetailsCard({ deal }: { deal: MerchantApiDeal }) {
  const details = deal.paymentDetails;
  return (
    <section className="order-1 rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)] lg:order-2">
      <div className="flex items-center justify-between"><div><p className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-400">Получатель RUB</p><h2 className="mt-1 text-[17px] font-black text-slate-950">Реквизиты</h2></div>{details ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-black text-emerald-600"><ShieldCheck size={12} /> Доступны</span> : <LockKeyhole className="text-slate-400" size={18} />}</div>
      {details ? <div className="mt-4 grid gap-4 sm:grid-cols-2"><Detail label="Банк" value={details.bankName ?? "Не указан"} /><Detail label="Получатель" value={details.recipientName ?? details.maskedRecipient} /><Detail label="Номер / счёт" value={details.recipientAccount ?? details.recipientPhone ?? details.maskedRecipient} mono /><Detail label="Комментарий" value="Без комментария" /></div> : <div className="mt-4 flex gap-3 rounded-xl bg-[#F6F8FB] p-3 text-xs leading-5 text-slate-500"><LockKeyhole className="mt-0.5 shrink-0" size={15} /><span>Реквизиты скрыты до принятия заявки. Доступны только сумма, сеть и SLA.</span></div>}
    </section>
  );
}

function Detail({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="min-w-0"><span className="text-[10px] font-bold text-slate-400">{label}</span><strong className={cn("mt-1 block break-words text-xs font-black text-slate-900", mono && "font-mono")}>{value}</strong></div>;
}

function PartCard({ part, total, editable, next, proofReference, onProofChange }: { part: MerchantPayoutPart; total: number; editable: boolean; next: boolean; proofReference: string; onProofChange: (value: string) => void }) {
  return <article className={cn("rounded-[14px] border bg-white p-3.5 transition", next ? "border-[#9DBCF5] shadow-[0_7px_20px_rgba(28,99,231,0.08)]" : "border-slate-200")}><div className="flex items-start justify-between gap-3"><div><p className="text-[9px] font-black uppercase tracking-[0.13em] text-slate-400">Часть {part.sequenceNo} из {total}</p><strong className="mt-1 block text-[18px] font-black text-slate-950">{formatRub(part.amountRub)}</strong></div><span className={cn("rounded-full px-2 py-1 text-[9px] font-black", part.sentAt ? "bg-emerald-50 text-emerald-600" : next ? "bg-blue-50 text-blue-600" : "bg-amber-50 text-amber-600")}>{part.sentAt ? "Отправлено" : next ? "Следующая" : "Ожидает"}</span></div><div className="mt-2 flex items-center gap-2 text-[10px] font-bold text-slate-500"><span>{part.bankName ?? "Банк не указан"}</span><span className="text-slate-300">·</span><span>{part.methodType.toUpperCase()}</span></div><label className="mt-3 block text-[10px] font-bold text-slate-500">Proof reference<input aria-label={`Proof reference — часть ${part.sequenceNo}`} value={part.proofReference ?? proofReference} onChange={(event) => onProofChange(event.target.value)} disabled={!editable || Boolean(part.sentAt)} maxLength={500} placeholder="Номер операции или ссылка на чек" className="mt-1.5 min-h-10 w-full rounded-[9px] border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900 outline-none focus:border-blue-400 disabled:bg-[#F6F8FB] disabled:text-slate-500" /></label>{part.sentAt ? <p className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-emerald-600"><CheckCircle2 size={12} /> {formatDate(part.sentAt)}</p> : next && editable ? <p className="mt-2 text-[10px] font-bold text-blue-600">Заполните proof и используйте главное действие.</p> : null}</article>;
}

function PayoutPlanCard({ deal, draftCount, setDraftCount, draftParts, setDraftParts, proofReferences, setProofReferences }: { deal: MerchantApiDeal; draftCount: number; setDraftCount: (count: number) => void; draftParts: PlanDraftPart[]; setDraftParts: React.Dispatch<React.SetStateAction<PlanDraftPart[]>>; proofReferences: Record<string, string>; setProofReferences: React.Dispatch<React.SetStateAction<Record<string, string>>> }) {
  const plan = deal.payoutPlan;
  const locked = Boolean(plan && plan.status !== "draft");
  const allocated = plan ? Number(plan.totalRubAmount) : draftParts.reduce((sum, part) => sum + Number(part.amountRub || 0), 0);
  const remaining = Math.max(0, Number(deal.rubAmount) - allocated);
  const nextPartId = plan?.parts.find((part) => !part.sentAt)?.id;
  if (deal.status === "executor_assigned") {
    return <section className="order-2 rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)] lg:order-3"><div className="flex items-start justify-between gap-3"><div><p className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-400">Схема выплаты</p><h2 className="mt-1 text-[17px] font-black text-slate-950">План выплаты</h2></div><LockKeyhole className="text-slate-400" size={17} /></div><p className="mt-4 rounded-xl bg-[#F6F8FB] p-3 text-xs leading-5 text-slate-500">Создание плана станет доступно после принятия заявки и открытия реквизитов.</p></section>;
  }
  return (
    <section className="order-2 rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)] lg:order-3">
      <div className="flex items-start justify-between gap-3"><div><p className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-400">Схема выплаты</p><h2 className="mt-1 text-[17px] font-black text-slate-950">План выплаты</h2></div>{locked ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-black text-emerald-600"><LockKeyhole size={11} /> План зафиксирован</span> : plan ? <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-black text-amber-600">Черновик</span> : null}</div>
      {!plan ? <><div className="mt-4 grid grid-cols-3 rounded-[11px] bg-[#F1F4F8] p-1" aria-label="Количество платежей">{[1, 2, 3].map((count) => <button key={count} type="button" aria-pressed={draftCount === count} onClick={() => setDraftCount(count)} className={cn("min-h-9 rounded-[8px] text-[11px] font-black transition", draftCount === count ? "bg-[#1C63E7] text-white shadow-sm" : "text-slate-500 hover:text-slate-800")}>{count} {count === 1 ? "платёж" : "платежа"}</button>)}</div><div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{draftParts.map((part, index) => <article key={part.sequenceNo} className="rounded-[14px] border border-slate-200 bg-[#FBFCFE] p-3.5"><div className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400">Часть {part.sequenceNo}</div><label className="mt-2 block text-[10px] font-bold text-slate-500">Сумма, RUB<input value={part.amountRub} onChange={(event) => setDraftParts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amountRub: event.target.value } : item))} inputMode="decimal" className="mt-1.5 min-h-10 w-full rounded-[9px] border border-slate-200 bg-white px-3 text-xs font-black outline-none focus:border-blue-400" /></label><label className="mt-2 block text-[10px] font-bold text-slate-500">Банк<input value={part.bankName} onChange={(event) => setDraftParts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, bankName: event.target.value } : item))} placeholder={deal.paymentDetails?.bankName ?? "Банк выплаты"} className="mt-1.5 min-h-10 w-full rounded-[9px] border border-slate-200 bg-white px-3 text-xs font-bold outline-none focus:border-blue-400" /></label></article>)}</div></> : <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{plan.parts.map((part) => <PartCard key={part.id} part={part} total={plan.partsCount} editable={deal.status === "rub_payout_in_progress"} next={part.id === nextPartId} proofReference={proofReferences[part.id] ?? ""} onProofChange={(value) => setProofReferences((current) => ({ ...current, [part.id]: value }))} />)}</div>}
      <div className="mt-3 grid grid-cols-3 divide-x divide-slate-200 rounded-xl bg-[#F6F8FB] px-2 py-3 text-center"><Detail label="Сумма сделки" value={formatRub(deal.rubAmount)} /><Detail label="Распределено" value={formatRub(allocated)} /><Detail label="Осталось" value={formatRub(remaining)} /></div>
    </section>
  );
}

function TransferHistory({ deal }: { deal: MerchantApiDeal }) {
  const sentParts = deal.payoutPlan?.parts.filter((part) => part.sentAt) ?? [];
  return <section className="order-4 rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)]"><h2 className="text-[15px] font-black text-slate-950">История переводов</h2>{sentParts.length ? <div className="mt-3 divide-y divide-slate-100">{sentParts.map((part) => <div key={part.id} className="flex items-center justify-between gap-4 py-2.5"><div className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-[9px] bg-emerald-50 text-emerald-600"><FileCheck2 size={14} /></span><div><strong className="block text-xs text-slate-900">Часть {part.sequenceNo}</strong><span className="text-[10px] text-slate-400">{formatDate(part.sentAt)} · {part.proofReference ?? "proof сохранён"}</span></div></div><strong className="text-xs text-slate-950">{formatRub(part.amountRub)}</strong></div>)}</div> : <p className="mt-3 text-xs text-slate-400">Отправленные части появятся после подтверждения операции.</p>}</section>;
}

function mainActionForDeal(deal: MerchantApiDeal) {
  if (deal.status === "executor_assigned") return { label: "Принять заявку", action: "accept" as const };
  if (deal.status === "executor_accepted" && deal.payoutPlan?.status === "draft") return { label: "Зафиксировать план", action: "lock-plan" as const };
  if (deal.status === "executor_accepted" && deal.payoutPlan?.status === "locked") return { label: "Начать выплату", action: "start-payout" as const };
  if (deal.status === "executor_accepted") return { label: "Создать план выплаты", action: "create-plan" as const };
  if (deal.status === "rub_payout_in_progress") {
    const unsent = deal.payoutPlan?.parts.find((part) => !part.sentAt);
    return unsent ? { label: "Перевод выполнен", action: "part" as const, part: unsent } : { label: "Фиат переведён", action: "mark-fiat-sent" as const };
  }
  if (deal.status === "rub_sent" || deal.status === "waiting_client_confirmation") return { label: "Ожидаем подтверждение клиента", action: null };
  if (deal.status === "usdt_release_pending") return { label: "Ожидаем выдачу USDT", action: null };
  if (deal.status === "completed" && !deal.merchantConfirmedUsdtAt) return { label: "Подтвердить получение USDT", action: "confirm-usdt" as const };
  return { label: statusLabels[deal.status], action: null };
}

function DealSummary({ deal, action, onAction, busy, mobile = false }: { deal: MerchantApiDeal; action: ReturnType<typeof mainActionForDeal>; onAction: () => void; busy: boolean; mobile?: boolean }) {
  const terminal = terminalStatuses.has(deal.status);
  return <aside className={cn("rounded-[18px] border border-[#DDE7F7] bg-white p-4 shadow-[0_10px_30px_rgba(15,23,42,0.055)]", mobile ? "lg:hidden" : "sticky top-20 hidden lg:block")}><div className="flex items-start justify-between gap-3"><div><p className="text-[9px] font-black uppercase tracking-[0.15em] text-slate-400">Сумма к выплате</p><strong className="mt-1 block text-[34px] font-black tracking-[-0.055em] text-slate-950">{formatRub(deal.rubAmount)}</strong></div><StatusBadge status={deal.status} /></div><div className="mt-3 grid grid-cols-[1fr_auto] gap-3 rounded-xl bg-[#F6F8FB] p-3"><div><span className="text-[10px] text-slate-400">USDT к получению</span><strong className="mt-1 block text-sm font-black text-emerald-600">≈ {formatUsdt(merchantPayoutAmount(deal))}</strong></div><div><span className="text-[10px] text-slate-400">Сеть</span><strong className="mt-1 block text-xs text-slate-900">{deal.network}</strong></div></div><div className={cn("mt-3 rounded-xl p-3", deal.isPayoutOverdue ? "bg-red-50" : terminal ? "bg-emerald-50" : "bg-[#EEF4FF]")}><div className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.13em] text-slate-500"><Clock3 size={13} /> {terminal ? "Статус SLA" : "До завершения выплаты"}</div><div className="mt-1">{terminal ? <strong className={cn("text-xl font-black", deal.status === "completed" ? "text-emerald-600" : "text-slate-500")}>{deal.status === "completed" ? "Завершено" : "Неактивно"}</strong> : <Countdown seconds={deal.remainingSeconds} overdue={deal.isPayoutOverdue} large />}</div>{deal.isPayoutOverdue && !terminal ? <p className="mt-1 text-[10px] font-bold text-red-600">SLA просрочен. Статус автоматически не меняется.</p> : null}</div><div className="mt-3 border-t border-slate-100 pt-3"><span className="text-[9px] font-black uppercase tracking-[0.13em] text-slate-400">Следующее действие</span><strong className="mt-1 block text-sm text-slate-950">{action.label}</strong></div>{deal.release.txHash ? <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3"><p className="text-[9px] font-black uppercase tracking-[0.12em] text-emerald-700">USDT отправлены</p><div className="mt-2 grid gap-2"><Detail label="TXID" value={deal.release.txHash} mono /><Detail label="Сеть" value={deal.release.network ?? deal.network} /><Detail label="Сумма" value={formatUsdt(deal.release.amount)} /></div></div> : null}{!mobile && action.action ? <Button className="mt-4 min-h-11 w-full rounded-[10px] text-xs" onClick={onAction} disabled={busy}>{busy ? <LoaderCircle className="animate-spin" size={15} /> : null}{action.label}</Button> : null}</aside>;
}

export function MerchantCabinetDealRoom({ id }: { id: string }) {
  const [deal, setDeal] = useState<MerchantApiDeal | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState("");
  const [draftCount, setDraftCountState] = useState(1);
  const [draftParts, setDraftParts] = useState<PlanDraftPart[]>([]);
  const [proofReferences, setProofReferences] = useState<Record<string, string>>({});
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (initial = false) => {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    if (initial) setLoading(true);
    else setRefreshing(true);
    try {
      const nextDeal = await readMerchantUiDeal(id, controller.signal);
      if (controller.signal.aborted) return;
      setDeal(nextDeal);
      setError(null);
    } catch (caughtError) {
      if (!controller.signal.aborted) setError(caughtError);
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [id]);

  useEffect(() => {
    void load(true);
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [load]);
  useEffect(() => {
    if (!deal || terminalStatuses.has(deal.status)) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(false); }, POLLING_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [deal, load]);
  const dealId = deal?.id;
  const dealRubAmount = deal?.rubAmount;
  const hasPayoutPlan = Boolean(deal?.payoutPlan);
  useEffect(() => {
    if (dealId && dealRubAmount && !hasPayoutPlan) setDraftParts(splitRubAmount(dealRubAmount, draftCount));
  }, [dealId, dealRubAmount, hasPayoutPlan, draftCount]);

  const setDraftCount = (count: number) => { setDraftCountState(count); if (deal) setDraftParts(splitRubAmount(deal.rubAmount, count)); };

  const run = async (operation: () => Promise<MerchantApiDeal>) => {
    setBusy(true);
    setActionError("");
    try { setDeal(await operation()); }
    catch (caughtError) { setActionError(merchantUiErrorMessage(caughtError, "Не удалось выполнить действие.")); if (caughtError instanceof MerchantUiApiError && caughtError.status === 409) await load(false); }
    finally { setBusy(false); }
  };

  const createPlan = async () => {
    if (!deal) return;
    const sum = Math.round(draftParts.reduce((total, part) => total + Number(part.amountRub || 0), 0) * 100);
    if (sum !== Math.round(Number(deal.rubAmount) * 100)) { setActionError("Сумма частей должна точно совпадать с суммой сделки."); return; }
    await run(() => createMerchantUiPayoutPlan(deal.id, crypto.randomUUID(), draftParts.map((part) => ({ sequenceNo: part.sequenceNo, amountRub: Number(part.amountRub).toFixed(2), methodType: part.methodType, ...(part.bankName.trim() ? { bankName: part.bankName.trim() } : {}) }))));
  };

  const markPart = async (part: MerchantPayoutPart) => {
    if (!deal) return;
    const proof = proofReferences[part.id]?.trim();
    if (!proof) { setActionError(`Добавьте proof reference для перевода ${part.sequenceNo}.`); return; }
    await run(() => markMerchantUiPartSent(deal.id, part.id, crypto.randomUUID(), proof));
  };

  if (loading && !deal) return <LoadingCards />;
  if (error && !deal) return <ErrorView error={error} retry={() => void load(true)} />;
  if (!deal) return null;

  const action = mainActionForDeal(deal);
  const performMainAction = () => {
    if (action.action === "accept") void run(() => mutateMerchantUiDeal(deal.id, "accept", crypto.randomUUID()));
    if (action.action === "create-plan") void createPlan();
    if (action.action === "lock-plan") void run(() => mutateMerchantUiDeal(deal.id, "payout-plan/lock", crypto.randomUUID()));
    if (action.action === "start-payout") void run(() => mutateMerchantUiDeal(deal.id, "start-payout", crypto.randomUUID()));
    if (action.action === "mark-fiat-sent") void run(() => mutateMerchantUiDeal(deal.id, "mark-fiat-sent", crypto.randomUUID()));
    if (action.action === "confirm-usdt") void run(() => mutateMerchantUiDeal(deal.id, "confirm-usdt", crypto.randomUUID()));
    if (action.action === "part" && action.part) void markPart(action.part);
  };

  return (
    <div className={cn("mx-auto max-w-[1440px] lg:pb-6", action.action ? "pb-36" : "pb-20")}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><Link href="/merchant" className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border border-slate-200 bg-white text-slate-600 transition hover:border-blue-200 hover:text-blue-600" aria-label="Назад"><ArrowLeft size={16} /></Link><div className="min-w-0"><p className="text-[10px] font-bold text-slate-400">Deal Room</p><h1 className="truncate text-[15px] font-black text-slate-950">{deal.id}</h1></div></div><Button variant="secondary" className="min-h-9 rounded-[10px] text-xs" onClick={() => void load(false)} disabled={refreshing}><RefreshCw className={cn(refreshing && "animate-spin")} size={14} /> Обновить</Button></header>
      <DealSummary deal={deal} action={action} onAction={performMainAction} busy={busy} mobile />
      {actionError ? <p role="alert" className="my-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700">{actionError}</p> : null}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(280px,0.72fr)]">
        <div className="flex min-w-0 flex-col gap-4"><DealTimeline status={deal.status} /><PaymentDetailsCard deal={deal} /><PayoutPlanCard deal={deal} draftCount={draftCount} setDraftCount={setDraftCount} draftParts={draftParts} setDraftParts={setDraftParts} proofReferences={proofReferences} setProofReferences={setProofReferences} /><TransferHistory deal={deal} />{deal.status === "support_review" || deal.status === "dispute_opened" ? <section className="order-5 rounded-[18px] border border-red-200 bg-white p-4"><div className="flex items-start gap-3"><AlertTriangle className="shrink-0 text-red-500" size={17} /><div><h2 className="text-sm font-black text-slate-950">Сделка на проверке поддержки</h2><p className="mt-1 text-xs leading-5 text-slate-500">Выплата и release остаются заблокированными до решения обращения.</p></div></div></section> : null}</div>
        <DealSummary deal={deal} action={action} onAction={performMainAction} busy={busy} />
      </div>
      {action.action ? <div className="fixed inset-x-3 bottom-4 z-50 max-sm:bottom-[94px] lg:hidden"><Button className="min-h-[52px] w-full rounded-[12px] text-sm shadow-[0_14px_30px_rgba(28,99,231,0.24)]" onClick={performMainAction} disabled={busy}>{busy ? <LoaderCircle className="animate-spin" size={16} /> : null}{action.label}</Button></div> : null}
    </div>
  );
}
