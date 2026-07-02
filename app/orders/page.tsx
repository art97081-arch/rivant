"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, TimerReset, X } from "lucide-react";
import type { Deal, DealStatus } from "@/lib/types";
import { useMockStore } from "@/lib/mock-store";
import { cn, formatDate, formatRub, formatSla, formatUsdt, isActiveStatus, statusLabels } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/deals/status-chip";
import { AuthGate } from "@/components/auth/auth-gate";
import { DealChat } from "@/components/deals/deal-chat";

type Tab = "active" | "history" | "disputes" | "cancelled";

const tabs: { id: Tab; label: string }[] = [
  { id: "active", label: "Активные" },
  { id: "history", label: "История" },
  { id: "disputes", label: "Споры" },
  { id: "cancelled", label: "Отмененные" },
];

export default function OrdersPage() {
  const router = useRouter();
  const { deals, authState } = useMockStore();
  const [tab, setTab] = useState<Tab>("active");
  const [chatDealId, setChatDealId] = useState<string | null>(null);
  const activeDeal = deals.find((deal) => isActiveStatus(deal.status));
  const chatDeal = deals.find((deal) => deal.id === chatDealId) ?? null;

  const filtered = useMemo(() => {
    if (tab === "active") return deals.filter((deal) => isActiveStatus(deal.status));
    if (tab === "disputes")
      return deals.filter((deal) => deal.status === "dispute_opened" || deal.status === "support_review");
    if (tab === "cancelled") return deals.filter((deal) => deal.status === "cancelled");
    return deals.filter((deal) => !isActiveStatus(deal.status));
  }, [deals, tab]);

  if (authState.user?.role !== "client") {
    return <AuthGate message="Для просмотра клиентской части включите режим “Клиент”." previewRole="client" />;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {activeDeal ? (
        <ActiveDeal
          deal={activeDeal}
          onOpen={() => router.push(`/deal/${activeDeal.id}`)}
          onChat={() => setChatDealId(activeDeal.id)}
        />
      ) : (
        <section className="rounded-[24px] border border-[#E5EAF0] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <h2 className="text-2xl font-black text-slate-950">У вас нет активных сделок</h2>
          <p className="mt-2 text-sm text-slate-500">Можно начать новый обмен или посмотреть историю ниже.</p>
          <Button className="mt-4" onClick={() => router.push("/")}>
            Начать обмен
          </Button>
        </section>
      )}

      <section className="overflow-hidden rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div className="flex flex-col gap-3 border-b border-[#E5EAF0] p-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h1 className="text-2xl font-black text-slate-950">Мои сделки</h1>
            <p className="mt-1 text-sm text-slate-500">
              {activeDeal
                ? "Активная сделка сверху, ниже история и спорные сделки."
                : "Активных сделок нет. Ниже вся история обменов."}
            </p>
          </div>
          <div className="flex overflow-x-auto rounded-full border border-[#E5EAF0] bg-[#F7F9FC] p-1">
            {tabs.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  "min-w-max rounded-full px-4 py-2 text-sm font-black transition",
                  tab === item.id
                    ? "bg-sky-100 text-sky-700 shadow-sm"
                    : "text-slate-500 hover:bg-white hover:text-slate-900",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="hidden grid-cols-[1fr_0.75fr_1fr_0.7fr_0.8fr_0.65fr_0.8fr_auto] gap-4 border-b border-[#E5EAF0] bg-[#F7F9FC] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-slate-500 xl:grid">
          <div>ID</div>
          <div>Дата</div>
          <div>Исполнитель</div>
          <div>USDT</div>
          <div>RUB</div>
          <div>Курс</div>
          <div>Статус</div>
          <div></div>
        </div>
        <div className="divide-y divide-[#E5EAF0]">
          {filtered.map((deal) => (
            <div
              key={deal.id}
              className="grid gap-3 px-4 py-3 transition hover:bg-sky-50/45 xl:grid-cols-[1fr_0.75fr_1fr_0.7fr_0.8fr_0.65fr_0.8fr_auto] xl:items-center"
            >
              <div className="font-black text-slate-950">{deal.id}</div>
              <div className="text-sm text-slate-500">{formatDate(deal.createdAt)}</div>
              <div className="text-sm font-black text-slate-800">Исполнитель {deal.assignedExecutor.code}</div>
              <div className="text-sm font-black text-slate-950">{formatUsdt(deal.usdtAmount)}</div>
              <div className="text-sm font-black text-slate-950">{formatRub(deal.rubAmount)}</div>
              <div className="text-sm text-slate-600">{deal.rate.toFixed(2)}</div>
              <StatusChip status={deal.status} />
              <Button size="sm" variant="secondary" onClick={() => router.push(`/deal/${deal.id}`)}>
                Открыть
              </Button>
            </div>
          ))}
          {filtered.length === 0 ? <div className="p-6 text-sm text-slate-500">В этом разделе сделок нет.</div> : null}
        </div>
      </section>

      {chatDeal ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/20 backdrop-blur-[2px]">
          <button
            type="button"
            aria-label="Закрыть чат сделки"
            className="absolute inset-0 cursor-default"
            onClick={() => setChatDealId(null)}
          />
          <aside className="relative h-full w-full max-w-[440px] border-l border-[#E5EAF0] bg-white shadow-[-20px_0_50px_rgba(15,23,42,0.16)]">
            <div className="flex h-14 items-center justify-between border-b border-[#E5EAF0] px-4">
              <div className="text-sm font-black text-slate-950">Чат сделки</div>
              <button
                onClick={() => setChatDealId(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X size={18} />
              </button>
            </div>
            <div className="h-[calc(100%-56px)]">
              <DealChat deal={chatDeal} compact />
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function ActiveDeal({ deal, onOpen, onChat }: { deal: Deal; onOpen: () => void; onChat: () => void }) {
  return (
    <section className="rounded-[20px] border border-sky-100 bg-white p-4 shadow-[0_18px_50px_rgba(14,165,233,0.10)]">
      <div className="grid gap-4 xl:grid-cols-[1fr_auto] xl:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-black text-slate-950">Активная сделка {deal.id}</h2>
            <StatusChip status={deal.status} />
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-6">
            <Info label="Исполнитель" value={`Исполнитель ${deal.assignedExecutor.code}`} />
            <Info label="USDT → RUB" value={`${formatUsdt(deal.usdtAmount)} → ${formatRub(deal.rubAmount)}`} />
            <Info label="Курс" value={deal.rate.toFixed(2)} />
            <Info label="Статус" value={statusLabels[deal.status]} />
            <Info label="Следующий шаг" value={nextStep(deal.status)} />
            <Info label="SLA" value={formatSla(deal.expiresAt)} icon={<TimerReset size={14} />} />
          </div>
        </div>
        <div className="flex gap-2 xl:justify-end">
          <Button variant="secondary" onClick={onChat}>
            <MessageCircle size={16} />
            Чат
          </Button>
          <Button onClick={onOpen}>Открыть сделку</Button>
        </div>
      </div>
    </section>
  );
}

function Info({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
      <div className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-500">{label}</div>
      <div className="mt-1 flex items-center gap-2 truncate font-black text-slate-950">
        {icon}
        {value}
      </div>
    </div>
  );
}

function nextStep(status: DealStatus) {
  if (
    ["rate_locked", "waiting_for_usdt", "dispatching_executor", "executor_assigned", "executor_accepted"].includes(
      status,
    )
  ) {
    return "Перевести USDT";
  }
  if (status === "usdt_received" || status === "rub_payout_in_progress") return "Ожидать выплату";
  if (status === "rub_sent" || status === "waiting_client_confirmation") return "Проверить RUB";
  return statusLabels[status];
}
