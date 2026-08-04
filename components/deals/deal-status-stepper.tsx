import { Check, TriangleAlert } from "lucide-react";

import type { DealLifecycleStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const clientTimeline = [
  "Заявка создана",
  "USDT отправлены клиентом",
  "USDT получены Rivant",
  "Исполнитель назначен",
  "Исполнитель принял заявку",
  "Выплата RUB выполняется",
  "RUB отправлены",
  "RUB подтверждены клиентом",
  "Сделка завершена",
] as const;

const stepIndexByStatus: Partial<Record<DealLifecycleStatus, number>> = {
  rate_locked: 0,
  waiting_for_usdt: 0,
  client_reported_usdt_sent: 1,
  dispatching_executor: 2,
  usdt_received: 2,
  executor_assigned: 3,
  executor_accepted: 4,
  rub_payout_in_progress: 5,
  waiting_client_confirmation: 6,
  rub_sent: 6,
  usdt_release_pending: 7,
  completed: 8,
};

function timelineIndex(value: string | null | undefined) {
  return stepIndexByStatus[value as DealLifecycleStatus] ?? -1;
}

export function DealStatusStepper({
  status,
  events = [],
}: {
  status: DealLifecycleStatus;
  events?: Array<{ newStatus?: string | null }>;
}) {
  const support = status === "dispute_opened" || status === "support_review";
  const terminalWarning = status === "cancelled" || status === "expired";
  const eventProgress = events.reduce((maximum, event) => Math.max(maximum, timelineIndex(event.newStatus)), -1);
  const current = Math.max(0, timelineIndex(status), eventProgress);

  return (
    <div>
      {support || terminalWarning ? (
        <div className="mb-4 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-700">
          <div className="flex items-center gap-2 text-sm font-black">
            <TriangleAlert size={18} />
            {support ? "Обращение рассматривает поддержка" : "Стандартный сценарий завершён"}
          </div>
          <div className="mt-1 text-sm text-orange-700/75">
            {support
              ? "Это отдельное состояние и не считается успешно завершённым шагом."
              : status === "expired"
                ? "Время заявки истекло."
                : "Заявка отменена."}
          </div>
        </div>
      ) : null}

      <ol>
        {clientTimeline.map((label, index) => {
          const done = current > index || (status === "completed" && current === index);
          const active = current === index && status !== "completed";
          return (
            <li key={label} className="relative flex min-h-12 items-start gap-3 pb-4 last:min-h-0 last:pb-0">
              {index < clientTimeline.length - 1 ? (
                <span
                  className={cn("absolute bottom-0 left-[11px] top-6 w-px", done ? "bg-[#15BDEB]" : "bg-slate-200")}
                />
              ) : null}
              <div
                className={cn(
                  "relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-black",
                  done || active
                    ? "border-[#15BDEB] bg-[#15BDEB] text-white"
                    : "border-slate-200 bg-white text-slate-400",
                )}
              >
                {done ? <Check size={14} /> : index + 1}
              </div>
              <div
                className={cn(
                  "pt-0.5 text-sm",
                  active ? "font-black text-slate-950" : done ? "font-bold text-slate-700" : "font-bold text-slate-400",
                )}
              >
                {label}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
