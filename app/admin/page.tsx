"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Banknote, FileText, ShieldAlert, WalletCards } from "lucide-react";
import type { Deal, DealStatus } from "@/lib/types";
import { useMockStore } from "@/lib/mock-store";
import { formatDate, formatRub, formatUsdt, getTrader, isActiveStatus, riskLabels, statusLabels } from "@/lib/utils";
import { getStatusOptionsForActor } from "@/lib/deal-status";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetricCard } from "@/components/ui/metric-card";
import { StatusChip } from "@/components/deals/status-chip";
import { EventLog } from "@/components/deals/event-log";

type Filter = "all" | "active" | "completed" | "disputes" | "cancelled" | "support_review";

const filters: { key: Filter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "active", label: "Активные" },
  { key: "completed", label: "Завершенные" },
  { key: "disputes", label: "Споры" },
  { key: "cancelled", label: "Отмененные" },
  { key: "support_review", label: "Проверка поддержки" },
];

export default function AdminPage() {
  const { deals, traders, updateDealStatus, openDispute, completeDeal, cancelDeal, addAdminNote, markSupportReview } =
    useMockStore();
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState(deals[0]?.id ?? "");
  const [note, setNote] = useState("");

  const selectedDeal = deals.find((deal) => deal.id === selectedId) ?? deals[0];
  const riskDeals = deals.filter(
    (deal) => deal.riskFlags.length > 0 || deal.status === "dispute_opened" || deal.status === "support_review",
  );

  const stats = useMemo(
    () => ({
      total: deals.length,
      active: deals.filter((deal) => isActiveStatus(deal.status)).length,
      completed: deals.filter((deal) => deal.status === "completed").length,
      disputes: deals.filter((deal) => deal.status === "dispute_opened").length,
      usdt: deals.reduce((sum, deal) => sum + deal.usdtAmount, 0),
      rub: deals.reduce((sum, deal) => sum + deal.rubAmount, 0),
    }),
    [deals],
  );

  const filteredDeals = deals.filter((deal) => {
    if (filter === "active") return isActiveStatus(deal.status);
    if (filter === "completed") return deal.status === "completed";
    if (filter === "disputes") return deal.status === "dispute_opened";
    if (filter === "cancelled") return deal.status === "cancelled";
    if (filter === "support_review") return deal.status === "support_review";
    return true;
  });

  const submitNote = () => {
    if (!selectedDeal || !note.trim()) return;
    addAdminNote(selectedDeal.id, note);
    setNote("");
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-6">
        <MetricCard label="Всего сделок" value={stats.total} icon={<WalletCards size={18} />} />
        <MetricCard label="Активные" value={stats.active} icon={<AlertTriangle size={18} />} tone="amber" />
        <MetricCard label="Завершенные" value={stats.completed} icon={<Banknote size={18} />} tone="green" />
        <MetricCard label="Споры" value={stats.disputes} icon={<ShieldAlert size={18} />} tone="red" />
        <MetricCard label="Объем USDT" value={formatUsdt(stats.usdt)} icon={<FileText size={18} />} tone="blue" />
        <MetricCard label="Объем RUB" value={formatRub(stats.rub)} icon={<Banknote size={18} />} tone="cyan" />
      </div>

      <Card className="p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-black text-white">Очередь риска</h2>
            <p className="mt-1 text-sm text-muted">
              Споры, просроченный SLA, крупные суммы, задержки и ручная проверка.
            </p>
          </div>
          <span className="rounded-full border border-red-400/20 bg-red-400/10 px-3 py-1 text-xs font-black text-red-100">
            {riskDeals.length} записей
          </span>
        </div>
        <div className="mt-4 grid gap-3 xl:grid-cols-3">
          {riskDeals.slice(0, 6).map((deal) => (
            <button
              key={deal.id}
              className="rounded-2xl border border-line bg-white/[0.035] p-4 text-left transition hover:border-brand-400/35"
              onClick={() => setSelectedId(deal.id)}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-black text-white">{deal.id}</span>
                <StatusChip status={deal.status} />
              </div>
              <div className="mt-2 text-sm text-muted">
                {formatUsdt(deal.usdtAmount)} · {formatRub(deal.rubAmount)}
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {deal.riskFlags.map((flag) => (
                  <span key={flag} className="rounded-full bg-red-400/10 px-2 py-1 text-[11px] font-black text-red-100">
                    {riskLabels[flag]}
                  </span>
                ))}
              </div>
            </button>
          ))}
          {riskDeals.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white/[0.035] p-4 text-sm text-muted">
              Очередь риска пуста.
            </div>
          ) : null}
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        {filters.map((item) => (
          <Button
            key={item.key}
            size="sm"
            variant={filter === item.key ? "primary" : "secondary"}
            onClick={() => setFilter(item.key)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-[960px] w-full text-left text-sm">
              <thead className="bg-white/[0.04] text-xs uppercase tracking-[0.12em] text-muted">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Клиент</th>
                  <th className="px-4 py-3">Трейдер</th>
                  <th className="px-4 py-3">USDT</th>
                  <th className="px-4 py-3">RUB</th>
                  <th className="px-4 py-3">Курс</th>
                  <th className="px-4 py-3">Статус</th>
                  <th className="px-4 py-3">Риск</th>
                  <th className="px-4 py-3">Создана</th>
                  <th className="px-4 py-3">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredDeals.map((deal) => (
                  <tr key={deal.id} className={selectedDeal?.id === deal.id ? "bg-brand-400/5" : ""}>
                    <td className="px-4 py-4 font-black text-white">{deal.id}</td>
                    <td className="px-4 py-4 text-slate-200">{deal.clientName}</td>
                    <td className="px-4 py-4 text-slate-200">{getTrader(deal.traderId, traders).name}</td>
                    <td className="px-4 py-4 text-slate-200">{formatUsdt(deal.usdtAmount)}</td>
                    <td className="px-4 py-4 text-slate-200">{formatRub(deal.rubAmount)}</td>
                    <td className="px-4 py-4 text-slate-200">{deal.rate.toFixed(2)}</td>
                    <td className="px-4 py-4">
                      <StatusChip status={deal.status} />
                    </td>
                    <td className="px-4 py-4 text-slate-200">
                      {deal.riskFlags.length ? `${deal.riskFlags.length} флаг` : "чисто"}
                    </td>
                    <td className="px-4 py-4 text-slate-200">{formatDate(deal.createdAt)}</td>
                    <td className="px-4 py-4">
                      <Button size="sm" variant="secondary" onClick={() => setSelectedId(deal.id)}>
                        Открыть
                      </Button>
                    </td>
                  </tr>
                ))}
                {filteredDeals.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-sm text-muted">
                      Сделок по выбранному фильтру нет.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>

        {selectedDeal ? (
          <DetailPanel
            deal={selectedDeal}
            traderName={getTrader(selectedDeal.traderId, traders).name}
            note={note}
            setNote={setNote}
            submitNote={submitNote}
            updateDealStatus={updateDealStatus}
            openDispute={openDispute}
            completeDeal={completeDeal}
            cancelDeal={cancelDeal}
            markSupportReview={markSupportReview}
          />
        ) : null}
      </div>
    </div>
  );
}

function DetailPanel({
  deal,
  traderName,
  note,
  setNote,
  submitNote,
  updateDealStatus,
  openDispute,
  completeDeal,
  cancelDeal,
  markSupportReview,
}: {
  deal: Deal;
  traderName: string;
  note: string;
  setNote: (note: string) => void;
  submitNote: () => void;
  updateDealStatus: (
    id: string,
    status: DealStatus,
    actor?: "client" | "trader" | "admin" | "system",
    description?: string,
  ) => void;
  openDispute: (id: string, actor?: "client" | "trader" | "admin" | "system") => void;
  completeDeal: (id: string, actor?: "client" | "trader" | "admin" | "system") => void;
  cancelDeal: (id: string, actor?: "client" | "trader" | "admin" | "system") => void;
  markSupportReview: (id: string) => void;
}) {
  const allowedAdminStatuses = getStatusOptionsForActor(deal.status, "admin");

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white">Детали сделки</h2>
          <p className="mt-1 text-sm text-muted">{deal.id}</p>
        </div>
        <StatusChip status={deal.status} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Mini label="Клиент" value={deal.clientName} />
        <Mini label="Трейдер" value={traderName} />
        <Mini label="USDT" value={formatUsdt(deal.usdtAmount)} />
        <Mini label="RUB" value={formatRub(deal.rubAmount)} />
      </div>

      <label className="mt-4 block">
        <span className="text-xs font-black uppercase tracking-[0.14em] text-muted">Ручной статус</span>
        <select
          value={deal.status}
          onChange={(event) =>
            updateDealStatus(
              deal.id,
              event.target.value as DealStatus,
              "admin",
              "Admin manual override: статус изменен в mock admin console.",
            )
          }
          className="mt-2 h-11 w-full rounded-xl border border-line bg-[#08111f] px-3 text-sm font-bold text-white"
        >
          {allowedAdminStatuses.map((status) => (
            <option key={status} value={status}>
              {statusLabels[status]}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="danger" onClick={() => openDispute(deal.id, "admin")}>
          Открыть спор
        </Button>
        <Button size="sm" variant="success" onClick={() => completeDeal(deal.id, "admin")}>
          Завершить
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cancelDeal(deal.id, "admin")}>
          Отменить
        </Button>
        <Button size="sm" variant="secondary" onClick={() => markSupportReview(deal.id)}>
          На проверку
        </Button>
      </div>

      <div className="mt-5">
        <div className="text-sm font-black text-white">Флаги риска</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {deal.riskFlags.length ? (
            deal.riskFlags.map((flag) => (
              <span
                key={flag}
                className="rounded-full border border-orange-400/20 bg-orange-400/10 px-2.5 py-1 text-xs font-black text-orange-100"
              >
                {riskLabels[flag]}
              </span>
            ))
          ) : (
            <span className="text-sm text-muted">Активных флагов риска нет.</span>
          )}
        </div>
      </div>

      <div className="mt-5">
        <div className="text-sm font-black text-white">Заметки администратора</div>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Добавить заметку администратора..."
          className="mt-2 min-h-24 w-full rounded-xl border border-line bg-[#08111f] p-3 text-sm text-white outline-none focus:border-brand-400"
        />
        <Button className="mt-2 w-full" onClick={submitNote}>
          Добавить заметку
        </Button>
        <div className="mt-3 space-y-2">
          {deal.adminNotes.map((item) => (
            <div key={item.id} className="rounded-xl border border-line bg-white/[0.035] p-3 text-sm">
              <div className="font-black text-white">{item.author}</div>
              <div className="mt-1 text-muted">{item.text}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-5">
        <div className="mb-3 text-sm font-black text-white">История событий</div>
        <EventLog events={deal.events.slice(0, 5)} />
      </div>
    </Card>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-white/[0.035] p-3">
      <div className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="mt-1 text-sm font-black text-white">{value}</div>
    </div>
  );
}
