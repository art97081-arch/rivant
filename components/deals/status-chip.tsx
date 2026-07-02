import { cn, statusLabels } from "@/lib/utils";
import type { DealStatus } from "@/lib/types";

const statusClasses: Record<DealStatus, string> = {
  rate_locked: "border-sky-200 bg-sky-50 text-sky-700",
  waiting_for_usdt: "border-cyan-200 bg-cyan-50 text-cyan-700",
  usdt_received: "border-indigo-200 bg-indigo-50 text-indigo-700",
  dispatching_executor: "border-blue-200 bg-blue-50 text-blue-700",
  executor_assigned: "border-sky-200 bg-sky-50 text-sky-700",
  executor_accepted: "border-cyan-200 bg-cyan-50 text-cyan-700",
  rub_payout_in_progress: "border-amber-200 bg-amber-50 text-amber-700",
  rub_sent: "border-teal-200 bg-teal-50 text-teal-700",
  waiting_client_confirmation: "border-teal-200 bg-teal-50 text-teal-700",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  dispute_opened: "border-red-200 bg-red-50 text-red-700",
  support_review: "border-orange-200 bg-orange-50 text-orange-700",
  cancelled: "border-zinc-200 bg-zinc-50 text-zinc-600",
  expired: "border-zinc-200 bg-zinc-50 text-zinc-600",
};

export function StatusChip({ status, className }: { status: DealStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-black",
        statusClasses[status],
        className,
      )}
    >
      {statusLabels[status]}
    </span>
  );
}
