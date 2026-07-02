import { Check, TriangleAlert } from "lucide-react";
import type { DealStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const steps: { label: string; status: DealStatus }[] = [
  { label: "Курс зафиксирован", status: "rate_locked" },
  { label: "Исполнитель назначается", status: "dispatching_executor" },
  { label: "Исполнитель назначен", status: "executor_assigned" },
  { label: "USDT получены", status: "usdt_received" },
  { label: "RUB в выплате", status: "rub_payout_in_progress" },
  { label: "RUB отправлены", status: "rub_sent" },
  { label: "Сделка завершена", status: "completed" },
];

const order: DealStatus[] = [
  "rate_locked",
  "waiting_for_usdt",
  "dispatching_executor",
  "executor_assigned",
  "executor_accepted",
  "usdt_received",
  "rub_payout_in_progress",
  "rub_sent",
  "waiting_client_confirmation",
  "completed",
];

const stepIndexByStatus: Partial<Record<DealStatus, number>> = {
  rate_locked: 0,
  waiting_for_usdt: 0,
  dispatching_executor: 1,
  executor_assigned: 2,
  executor_accepted: 2,
  usdt_received: 3,
  rub_payout_in_progress: 4,
  rub_sent: 5,
  waiting_client_confirmation: 5,
  completed: 6,
};

export function DealStatusStepper({ status }: { status: DealStatus }) {
  const warning =
    status === "dispute_opened" || status === "cancelled" || status === "support_review" || status === "expired";
  const current = stepIndexByStatus[status] ?? Math.max(0, order.indexOf(status));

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
    <div className="grid gap-2 md:grid-cols-7">
      {steps.map((step, index) => {
        const done = current >= index;
        return (
          <div
            key={step.status}
            className={cn(
              "rounded-xl border p-2.5",
              done ? "border-[#B6FF3B]/35 bg-[#B6FF3B]/12" : "border-[#E5EAF0] bg-[#F3F5F8]",
            )}
          >
            <div
              className={cn(
                "mb-2 flex h-7 w-7 items-center justify-center rounded-full text-xs font-black",
                done ? "bg-[#B6FF3B] text-[#0B111A]" : "bg-white text-slate-500",
              )}
            >
              {done ? <Check size={16} /> : index + 1}
            </div>
            <div className="text-xs font-black leading-snug text-slate-800">{step.label}</div>
          </div>
        );
      })}
    </div>
  );
}
