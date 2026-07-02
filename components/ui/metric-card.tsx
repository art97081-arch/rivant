import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function MetricCard({
  label,
  value,
  hint,
  icon,
  tone = "cyan",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  tone?: "cyan" | "green" | "amber" | "red" | "blue";
}) {
  const toneClass = {
    cyan: "text-brand-300 bg-brand-400/10",
    green: "text-emerald-300 bg-emerald-400/10",
    amber: "text-amber-300 bg-amber-400/10",
    red: "text-red-300 bg-red-400/10",
    blue: "text-blue-300 bg-blue-400/10",
  }[tone];

  return (
    <Card className="h-full p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-muted">{label}</div>
          <div className="mt-2 break-words text-2xl font-black text-white">{value}</div>
          {hint ? <div className="mt-1 text-xs font-semibold text-muted">{hint}</div> : null}
        </div>
        {icon ? (
          <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl", toneClass)}>{icon}</div>
        ) : null}
      </div>
    </Card>
  );
}
