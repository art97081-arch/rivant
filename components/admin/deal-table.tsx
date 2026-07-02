"use client";

import type { Deal, DealStatus } from "@/lib/types";
import { formatDate, formatRub, formatUsdt, getTrader, statusLabels } from "@/lib/utils";
import { getStatusOptionsForActor } from "@/lib/deal-status";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/deals/status-chip";

export function DealTable({
  deals,
  onStatusChange,
  onSetStatus,
}: {
  deals: Deal[];
  onStatusChange: (id: string, status: DealStatus) => void;
  onSetStatus: (id: string, status: DealStatus) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-panel/80">
      <table className="min-w-[980px] w-full text-left text-sm">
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
            <th className="px-4 py-3">Дата</th>
            <th className="px-4 py-3">Действия</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {deals.map((deal) => {
            const allowedAdminStatuses = getStatusOptionsForActor(deal.status, "admin");

            return (
            <tr key={deal.id}>
              <td className="px-4 py-4 font-black text-white">{deal.id}</td>
              <td className="px-4 py-4 text-slate-200">{deal.clientName}</td>
              <td className="px-4 py-4 text-slate-200">{getTrader(deal.traderId).name}</td>
              <td className="px-4 py-4 text-slate-200">{formatUsdt(deal.usdtAmount)}</td>
              <td className="px-4 py-4 text-slate-200">{formatRub(deal.rubAmount)}</td>
              <td className="px-4 py-4 text-slate-200">{deal.rate.toFixed(2)}</td>
              <td className="px-4 py-4">
                <StatusChip status={deal.status} />
              </td>
              <td className="px-4 py-4 text-slate-200">{deal.riskFlags.length || "clean"}</td>
              <td className="px-4 py-4 text-slate-200">{formatDate(deal.createdAt)}</td>
              <td className="space-y-2 px-4 py-4">
                <select
                  className="w-full rounded-xl border border-line bg-[#08111f] px-3 py-2 text-sm font-bold text-white"
                  value={deal.status}
                  onChange={(event) => onStatusChange(deal.id, event.target.value as DealStatus)}
                >
                  {allowedAdminStatuses.map((status) => (
                    <option key={status} value={status}>
                      {statusLabels[status]}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="success" onClick={() => onSetStatus(deal.id, "completed")}>
                    Завершить
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => onSetStatus(deal.id, "cancelled")}>
                    Отменить
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => onSetStatus(deal.id, "dispute_opened")}>
                    В спор
                  </Button>
                </div>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
