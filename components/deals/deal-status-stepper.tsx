import { Check, TriangleAlert } from "lucide-react";
import { clientDealTimeline } from "@/lib/mock-deals";
import type { DealStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const stepIndexByStatus: Partial<Record<DealStatus, number>> = {
  rate_locked: 0,
  waiting_for_usdt: 0,
  usdt_received: 2,
  dispatching_executor: 1,
  executor_assigned: 2,
  executor_accepted: 2,
  rub_payout_in_progress: 2,
  rub_sent: 3,
  waiting_client_confirmation: 3,
  completed: 4,
};

export function DealStatusStepper({ status }: { status: DealStatus }) {
  const warning =
    status === "dispute_opened" || status === "cancelled" || status === "support_review" || status === "expired";
  const current = stepIndexByStatus[status] ?? 0;

  if (warning) {
    return (
      <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-700">
        <div className="flex items-center gap-2 text-sm font-black">
          <TriangleAlert size={18} />
          Сделка вышла из стандартного сценария
        </div>
        <div className="mt-1 text-sm text-orange-700/75">Текущий статус требует отдельного внимания поддержки.</div>
      </div>
    );
  }

  return (
    <ol>
      {clientDealTimeline.map((label, index) => {
        const done = current >= index;
        const active = current === index;
        return (
          <li key={label} className="relative flex min-h-12 items-start gap-3 pb-4 last:min-h-0 last:pb-0">
            {index < clientDealTimeline.length - 1 ? (
              <span
                className={cn("absolute bottom-0 left-[11px] top-6 w-px", done ? "bg-[#15BDEB]" : "bg-slate-200")}
              />
            ) : null}
            <div
              className={cn(
                "relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-black",
                done ? "border-[#15BDEB] bg-[#15BDEB] text-white" : "border-slate-200 bg-white text-slate-400",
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
  );
}
