"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Banknote, FileText, ShieldAlert, WalletCards } from "lucide-react";
import type { Deal, DealStatus } from "@/lib/types";
import { mockAssignedExecutors, paymentMethods } from "@/lib/mock-data";
import { useMockStore } from "@/lib/mock-store";
import { formatDate, formatRub, formatUsdt, getTrader, isActiveStatus, riskLabels, statusLabels } from "@/lib/utils";
import { getStatusOptionsForActor } from "@/lib/deal-status";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetricCard } from "@/components/ui/metric-card";
import { StatusChip } from "@/components/deals/status-chip";
import { EventLog } from "@/components/deals/event-log";

type Filter = "all" | "active" | "completed" | "disputes" | "cancelled" | "support_review";
type DataSource = "db" | "mock";

const USE_BACKEND = process.env.NEXT_PUBLIC_APP_MODE === "backend";

type AdminApiDeal = {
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
};

const filters: { key: Filter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "active", label: "Активные" },
  { key: "completed", label: "Завершенные" },
  { key: "disputes", label: "Споры" },
  { key: "cancelled", label: "Отмененные" },
  { key: "support_review", label: "Проверка поддержки" },
];

function shortId(id: string | null) {
  if (!id) return "Не назначен";
  return id.length > 12 ? `${id.slice(0, 8)}...${id.slice(-4)}` : id;
}

function mapAdminApiDeal(apiDeal: AdminApiDeal): Deal {
  const paymentMethod =
    paymentMethods.find((item) => item.id === apiDeal.paymentMethodId) ??
    paymentMethods.find((item) => item.type === "sbp") ??
    paymentMethods[0]!;
  const createdAt = apiDeal.createdAt;

  return {
    id: apiDeal.id,
    clientId: apiDeal.clientId,
    clientName: shortId(apiDeal.clientId),
    traderId: apiDeal.merchantId ?? "backend_pending",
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
    events: [],
    riskFlags: [],
    adminNotes: [],
  };
}

export default function AdminPage() {
  const { deals, traders, updateDealStatus, addAdminNote, assignDemoExecutor } = useMockStore();
  const [dbDeals, setDbDeals] = useState<Deal[] | null>(null);
  const [dataSource, setDataSource] = useState<DataSource>("mock");
  const [backendLoading, setBackendLoading] = useState(true);
  const [backendBusy, setBackendBusy] = useState(false);
  const [backendMessage, setBackendMessage] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState(deals[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [merchantId, setMerchantId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");

  const loadDbDeals = useCallback(async () => {
    if (!USE_BACKEND) {
      setDbDeals(null);
      setDataSource("mock");
      setBackendMessage("");
      setBackendLoading(false);
      return;
    }

    setBackendLoading(true);
    try {
      const response = await fetch("/api/admin/deals");
      const payload = (await response.json().catch(() => ({}))) as { deals?: AdminApiDeal[]; error?: string };

      if (!response.ok || !payload.deals) {
        throw new Error(payload.error ?? `Admin deals API failed with status ${response.status}`);
      }

      const nextDeals = payload.deals.map(mapAdminApiDeal);
      setDbDeals(nextDeals);
      setDataSource("db");
      setBackendMessage("");
      setSelectedId((current) => (nextDeals.some((deal) => deal.id === current) ? current : (nextDeals[0]?.id ?? "")));
    } catch (caughtError) {
      console.warn("[Rivant admin] backend deals unavailable", caughtError);
      setDbDeals(null);
      setDataSource("mock");
      setBackendMessage("DB admin API недоступен.");
    } finally {
      setBackendLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDbDeals();
  }, [loadDbDeals]);

  const activeDeals = dataSource === "db" && dbDeals ? dbDeals : deals;

  useEffect(() => {
    if (activeDeals.length === 0) {
      setSelectedId("");
      return;
    }
    setSelectedId((current) => (activeDeals.some((deal) => deal.id === current) ? current : activeDeals[0]!.id));
  }, [activeDeals]);

  const selectedDeal = activeDeals.find((deal) => deal.id === selectedId) ?? activeDeals[0];
  const riskDeals = activeDeals.filter(
    (deal) => deal.riskFlags.length > 0 || deal.status === "dispute_opened" || deal.status === "support_review",
  );

  const stats = useMemo(
    () => ({
      total: activeDeals.length,
      active: activeDeals.filter((deal) => isActiveStatus(deal.status)).length,
      completed: activeDeals.filter((deal) => deal.status === "completed").length,
      disputes: activeDeals.filter((deal) => deal.status === "dispute_opened").length,
      usdt: activeDeals.reduce((sum, deal) => sum + deal.usdtAmount, 0),
      rub: activeDeals.reduce((sum, deal) => sum + deal.rubAmount, 0),
    }),
    [activeDeals],
  );

  const filteredDeals = activeDeals.filter((deal) => {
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

  const updateAdminStatus = async (dealId: string, status: DealStatus, description?: string) => {
    if (dataSource !== "db") {
      updateDealStatus(dealId, status, "admin", description);
      return;
    }

    setBackendBusy(true);
    try {
      const response = await fetch(`/api/admin/deals/${encodeURIComponent(dealId)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, note: description }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `Admin status API failed with status ${response.status}`);
      await loadDbDeals();
    } catch (caughtError) {
      console.error("[Rivant admin] failed to update DB deal status", caughtError);
      setBackendMessage(caughtError instanceof Error ? caughtError.message : "Не удалось изменить DB-статус.");
    } finally {
      setBackendBusy(false);
    }
  };

  const assignBackendMerchant = async (dealId: string) => {
    if (dataSource !== "db") return;

    setBackendBusy(true);
    try {
      const response = await fetch(`/api/admin/deals/${encodeURIComponent(dealId)}/assign`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          merchantId: merchantId.trim(),
          paymentMethodId: paymentMethodId.trim() || undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `Admin assign API failed with status ${response.status}`);
      setMerchantId("");
      setPaymentMethodId("");
      await loadDbDeals();
    } catch (caughtError) {
      console.error("[Rivant admin] failed to assign DB merchant", caughtError);
      setBackendMessage(caughtError instanceof Error ? caughtError.message : "Не удалось назначить merchant.");
    } finally {
      setBackendBusy(false);
    }
  };

  const traderNameForDeal = (deal: Deal) =>
    dataSource === "db"
      ? deal.traderId === "backend_pending"
        ? "Не назначен"
        : `Merchant ${shortId(deal.traderId)}`
      : getTrader(deal.traderId, traders).name;

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-black text-white">
              Источник сделок: {dataSource === "db" ? "Backend beta" : "локальный mock store"}
            </div>
            <div className="mt-1 text-sm text-muted">
              {USE_BACKEND
                ? backendLoading
                  ? "Проверяем admin API..."
                  : backendMessage || "Admin API доступен."
                : "Действия сохраняются только в браузере и не затрагивают backend."}
            </div>
          </div>
          {USE_BACKEND ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void loadDbDeals()}
              disabled={backendLoading || backendBusy}
            >
              Обновить
            </Button>
          ) : null}
        </div>
      </Card>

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
                    <td className="px-4 py-4 text-slate-200">{traderNameForDeal(deal)}</td>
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
            traderName={traderNameForDeal(selectedDeal)}
            note={note}
            setNote={setNote}
            submitNote={submitNote}
            updateDealStatus={updateAdminStatus}
            dataSource={dataSource}
            backendBusy={backendBusy}
            assignExecutor={() => assignDemoExecutor(selectedDeal.id)}
            merchantId={merchantId}
            setMerchantId={setMerchantId}
            paymentMethodId={paymentMethodId}
            setPaymentMethodId={setPaymentMethodId}
            assignBackendMerchant={() => void assignBackendMerchant(selectedDeal.id)}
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
  dataSource,
  backendBusy,
  assignExecutor,
  merchantId,
  setMerchantId,
  paymentMethodId,
  setPaymentMethodId,
  assignBackendMerchant,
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
  dataSource: DataSource;
  backendBusy: boolean;
  assignExecutor: () => void;
  merchantId: string;
  setMerchantId: (value: string) => void;
  paymentMethodId: string;
  setPaymentMethodId: (value: string) => void;
  assignBackendMerchant: () => void;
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
        <Button
          size="sm"
          variant="danger"
          onClick={() => updateDealStatus(deal.id, "dispute_opened", "admin", "Admin opened a dispute.")}
          disabled={backendBusy}
        >
          Открыть спор
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => updateDealStatus(deal.id, "usdt_received", "admin", "Admin confirmed USDT received.")}
          disabled={backendBusy}
        >
          Подтвердить USDT
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={assignExecutor}
          disabled={backendBusy || !["usdt_received", "dispatching_executor"].includes(deal.status)}
        >
          Назначить исполнителя
        </Button>
        <Button
          size="sm"
          variant="success"
          onClick={() => updateDealStatus(deal.id, "completed", "admin", "Admin completed the deal.")}
          disabled={backendBusy}
        >
          Завершить
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => updateDealStatus(deal.id, "cancelled", "admin", "Admin cancelled the deal.")}
          disabled={backendBusy}
        >
          Отменить
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => updateDealStatus(deal.id, "support_review", "admin", "Admin sent the deal to support review.")}
          disabled={backendBusy}
        >
          На проверку
        </Button>
      </div>

      {dataSource === "db" ? (
        <div className="mt-5 rounded-2xl border border-line bg-white/[0.035] p-4">
          <div className="text-sm font-black text-white">Назначить merchant в backend beta</div>
          <label className="mt-3 block">
            <span className="text-xs font-black uppercase tracking-[0.14em] text-muted">Merchant UUID</span>
            <input
              value={merchantId}
              onChange={(event) => setMerchantId(event.target.value)}
              placeholder="00000000-0000-0000-0000-000000000002"
              className="mt-2 h-11 w-full rounded-xl border border-line bg-[#08111f] px-3 text-sm font-bold text-white outline-none focus:border-brand-400"
            />
          </label>
          <label className="mt-3 block">
            <span className="text-xs font-black uppercase tracking-[0.14em] text-muted">Payment method UUID</span>
            <input
              value={paymentMethodId}
              onChange={(event) => setPaymentMethodId(event.target.value)}
              placeholder="optional"
              className="mt-2 h-11 w-full rounded-xl border border-line bg-[#08111f] px-3 text-sm font-bold text-white outline-none focus:border-brand-400"
            />
          </label>
          <Button className="mt-3 w-full" onClick={assignBackendMerchant} disabled={backendBusy || !merchantId.trim()}>
            Назначить merchant
          </Button>
        </div>
      ) : null}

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
