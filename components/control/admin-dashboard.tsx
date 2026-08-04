"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, ArrowRight, CheckCircle2, Headphones, Send, UserRoundCheck, WalletCards } from "lucide-react";

import {
  ControlEmpty,
  ControlError,
  ControlLoading,
  ControlPage,
  ControlStatus,
  ControlSurface,
  RefreshControl,
  SlaState,
  formatRub,
  formatUsdt,
  publicDealId,
} from "@/components/control/control-ui";
import { listAdminControlDeals, type AdminDealListItem } from "@/lib/control-center-api";
import { cn } from "@/lib/utils";

type DashboardView = "priority" | "all" | "overdue" | "support" | "release";

const terminalStatuses = new Set(["completed", "cancelled", "expired"]);

function nextAction(deal: AdminDealListItem) {
  if (deal.isPayoutOverdue) return "Проверить просрочку";
  if (deal.supportStatus || deal.status === "support_review") return "Разобрать обращение";
  if (deal.status === "client_reported_usdt_sent") return "Подтвердить USDT";
  if (deal.status === "usdt_received") return "Назначить исполнителя";
  if (["executor_assigned", "executor_accepted", "rub_payout_in_progress"].includes(deal.status))
    return "Проверить выплату";
  if (["rub_sent", "waiting_client_confirmation"].includes(deal.status)) return "Ждать клиента";
  if (deal.status === "usdt_release_pending") return "Проверить выдачу";
  return "Открыть сделку";
}

function DealQueueRow({ deal }: { deal: AdminDealListItem }) {
  return (
    <article className="grid gap-3 border-b border-slate-100 px-3 py-3.5 last:border-b-0 hover:bg-[#F7FAFF] md:grid-cols-[minmax(145px,1fr)_minmax(140px,0.85fr)_minmax(150px,0.9fr)_minmax(140px,0.9fr)_auto] md:items-center">
      <div>
        <Link
          href={`/admin/deals/${encodeURIComponent(deal.id)}`}
          className="text-[11px] font-black text-blue-700 hover:underline"
        >
          {publicDealId(deal.id)}
        </Link>
        <strong className="mt-1 block text-[15px] font-black text-slate-950">{formatRub(deal.rubAmount)}</strong>
        <span className="text-[10px] font-bold text-emerald-700">{formatUsdt(deal.usdtAmount)}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <ControlStatus status={deal.status} overdue={deal.isPayoutOverdue} />
        {deal.supportStatus ? (
          <span className="rounded-full bg-red-50 px-2 py-1 text-[9px] font-black text-red-600">
            Support: {deal.supportStatus}
          </span>
        ) : null}
      </div>
      <div>
        <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">Исполнитель</span>
        <strong className="mt-1 block text-[11px] font-black text-slate-700">
          {deal.merchant?.displayAlias || (deal.merchant ? "Merchant" : "Не назначен")}
        </strong>
        {deal.totalPartsCount ? (
          <span className="text-[9px] font-bold text-slate-400">
            Parts: {deal.sentPartsCount}/{deal.totalPartsCount}
          </span>
        ) : null}
      </div>
      <SlaState
        dueAt={deal.payoutDueAt}
        remainingSeconds={deal.remainingSeconds}
        overdueBySeconds={deal.overdueBySeconds}
        compact
      />
      <Link
        href={`/admin/deals/${encodeURIComponent(deal.id)}`}
        className="inline-flex min-h-9 items-center justify-center gap-1 rounded-[9px] border border-slate-200 px-3 text-[10px] font-black text-slate-700 transition hover:border-blue-200 hover:text-blue-700"
      >
        {nextAction(deal)} <ArrowRight size={12} />
      </Link>
    </article>
  );
}

function Queue({ title, description, deals }: { title: string; description: string; deals: AdminDealListItem[] }) {
  return (
    <ControlSurface title={title} description={`${deals.length} · ${description}`}>
      {deals.length ? (
        <div className="overflow-hidden rounded-xl border border-slate-100">
          {deals.slice(0, 8).map((deal) => (
            <DealQueueRow key={deal.id} deal={deal} />
          ))}
        </div>
      ) : (
        <ControlEmpty title="Очередь пуста" text="Сделок, требующих этого действия, сейчас нет." />
      )}
    </ControlSurface>
  );
}

function QueueMetric({
  icon,
  label,
  value,
  tone = "blue",
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone?: "blue" | "amber" | "red" | "green";
}) {
  return (
    <div className="flex min-h-20 items-center gap-3 rounded-2xl border border-[#E1E7F0] bg-white px-4 py-3">
      <span
        className={cn(
          "grid h-9 w-9 place-items-center rounded-[10px]",
          tone === "red"
            ? "bg-red-50 text-red-600"
            : tone === "amber"
              ? "bg-amber-50 text-amber-700"
              : tone === "green"
                ? "bg-emerald-50 text-emerald-700"
                : "bg-blue-50 text-blue-700",
        )}
      >
        {icon}
      </span>
      <div>
        <span className="text-[9px] font-bold text-slate-400">{label}</span>
        <strong className="block text-[22px] font-black text-slate-950">{value}</strong>
      </div>
    </div>
  );
}

export function AdminDashboard({ initialView = "priority" }: { initialView?: DashboardView }) {
  const [deals, setDeals] = useState<AdminDealListItem[]>([]);
  const [view, setView] = useState<DashboardView>(initialView);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (initial = false) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    if (initial) setLoading(true);
    else setRefreshing(true);
    try {
      const result = await listAdminControlDeals(controller.signal);
      setDeals(result.deals);
      setError(null);
    } catch (caughtError) {
      if (!(caughtError instanceof DOMException && caughtError.name === "AbortError")) setError(caughtError);
    } finally {
      requestRef.current = null;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    return () => requestRef.current?.abort();
  }, [load]);

  useEffect(() => {
    if (!deals.some((deal) => !terminalStatuses.has(deal.status))) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [deals, load]);

  const queues = useMemo(
    () => ({
      incoming: deals.filter((deal) => deal.status === "client_reported_usdt_sent"),
      assignment: deals.filter((deal) => deal.status === "usdt_received"),
      active: deals.filter((deal) =>
        ["executor_assigned", "executor_accepted", "rub_payout_in_progress"].includes(deal.status),
      ),
      client: deals.filter((deal) => ["rub_sent", "waiting_client_confirmation"].includes(deal.status)),
      release: deals.filter((deal) => deal.status === "usdt_release_pending"),
      overdue: deals.filter((deal) => deal.isPayoutOverdue),
      support: deals.filter((deal) => Boolean(deal.supportStatus) || deal.status === "support_review"),
    }),
    [deals],
  );

  const views: Array<{ id: DashboardView; label: string }> = [
    { id: "priority", label: "Приоритеты" },
    { id: "all", label: "Все сделки" },
    { id: "overdue", label: "Просроченные" },
    { id: "support", label: "Support" },
    { id: "release", label: "К выдаче" },
  ];

  const focused =
    view === "all" ? deals : view === "overdue" ? queues.overdue : view === "support" ? queues.support : queues.release;

  return (
    <ControlPage
      eyebrow="Rivant Control Center"
      title="Операционные очереди"
      description="Приоритет, состояние сделки и следующее допустимое действие — без ручного изменения статусов и mock fallback."
      action={<RefreshControl refreshing={refreshing} onClick={() => void load(false)} />}
    >
      {error && !deals.length ? (
        <ControlError error={error} retry={() => void load(true)} />
      ) : loading ? (
        <ControlLoading />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <QueueMetric
              icon={<WalletCards size={17} />}
              label="Активные"
              value={deals.filter((deal) => !terminalStatuses.has(deal.status)).length}
            />
            <QueueMetric
              icon={<CheckCircle2 size={17} />}
              label="Проверить USDT"
              value={queues.incoming.length}
              tone="amber"
            />
            <QueueMetric icon={<UserRoundCheck size={17} />} label="Назначить" value={queues.assignment.length} />
            <QueueMetric icon={<Send size={17} />} label="Готовы к выдаче" value={queues.release.length} tone="green" />
            <QueueMetric
              icon={<AlertOctagon size={17} />}
              label="Просрочено"
              value={queues.overdue.length}
              tone="red"
            />
            <QueueMetric
              icon={<Headphones size={17} />}
              label="Обращения"
              value={queues.support.length}
              tone="red"
            />
          </div>

          <div className="flex flex-wrap gap-1 rounded-xl bg-[#EEF2F7] p-1.5">
            {views.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={cn(
                  "min-h-9 rounded-lg px-4 text-[10px] font-black text-slate-500 transition",
                  view === item.id && "bg-white text-blue-700 shadow-sm",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {view === "priority" ? (
            <div className="grid gap-4">
              <Queue
                title="Ожидают подтверждения USDT"
                description="Клиент сообщил об отправке"
                deals={queues.incoming}
              />
              <Queue
                title="Требуют назначения исполнителя"
                description="USDT подтверждены Rivant"
                deals={queues.assignment}
              />
              <Queue title="Активные выплаты" description="Назначение, принятие и payout" deals={queues.active} />
              <Queue title="Ожидают подтверждения клиента" description="RUB отправлены" deals={queues.client} />
              <Queue
                title="Готовы к выдаче USDT"
                description="Readiness проверяется в Deal Room"
                deals={queues.release}
              />
              <div className="grid gap-4 xl:grid-cols-2">
                <Queue title="Просроченные" description="SLA вышел" deals={queues.overdue} />
                <Queue title="Обращения" description="Открытые или на рассмотрении" deals={queues.support} />
              </div>
            </div>
          ) : (
            <Queue
              title={views.find((item) => item.id === view)?.label ?? "Сделки"}
              description={`${focused.length} в выборке`}
              deals={focused}
            />
          )}
        </>
      )}
    </ControlPage>
  );
}
