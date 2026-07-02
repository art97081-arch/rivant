import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "success";
  size?: "sm" | "md";
};

export function Button({ className, variant = "primary", size = "md", ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl font-bold transition disabled:cursor-not-allowed disabled:opacity-45",
        size === "md" && "min-h-11 px-4 py-2.5 text-sm",
        size === "sm" && "min-h-9 px-3 py-2 text-xs",
        variant === "primary" &&
          "bg-[#15BDEB] text-[#06111D] shadow-[0_14px_30px_rgba(21,189,235,0.28)] hover:bg-[#42d5f6]",
        variant === "secondary" && "border border-[#dbe3ec] bg-white text-slate-700 shadow-sm hover:bg-slate-50",
        variant === "danger" && "bg-red-500 text-white hover:bg-red-400",
        variant === "success" && "bg-emerald-400 text-[#04111f] hover:bg-emerald-300",
        variant === "ghost" && "text-slate-500 hover:bg-sky-50 hover:text-sky-700",
        className,
      )}
      {...props}
    />
  );
}
