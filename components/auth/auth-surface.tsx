import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";

export function AuthSurface({
  eyebrow,
  title,
  description,
  children,
  footer,
  tone = "client",
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  tone?: "client" | "merchant" | "control";
}) {
  return (
    <main
      className={cn(
        "min-h-screen px-4 py-8 sm:px-6 sm:py-12",
        tone === "client" &&
          "bg-[radial-gradient(circle_at_15%_10%,rgba(77,208,225,0.18),transparent_28%),linear-gradient(145deg,#f8fcff,#eef5fb)]",
        tone === "merchant" && "bg-[radial-gradient(circle_at_85%_0%,rgba(37,99,235,0.12),transparent_30%),#f5f7fb]",
        tone === "control" && "bg-[radial-gradient(circle_at_80%_0%,rgba(15,23,42,0.32),transparent_34%),#07111f]",
      )}
    >
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-[1120px] items-center justify-center">
        <section
          className={cn(
            "grid w-full overflow-hidden rounded-[30px] border shadow-[0_28px_90px_rgba(15,23,42,0.14)] lg:grid-cols-[0.82fr_1.18fr]",
            tone === "control" ? "border-white/10 bg-[#0c1828]" : "border-white/80 bg-white",
          )}
        >
          <div
            className={cn(
              "flex flex-col justify-between p-7 sm:p-9",
              tone === "client" && "bg-gradient-to-br from-[#1768b5] to-[#0d8fba] text-white",
              tone === "merchant" && "bg-gradient-to-br from-[#0b1830] to-[#163e78] text-white",
              tone === "control" && "bg-gradient-to-br from-[#101f33] to-[#07111f] text-white",
            )}
          >
            <div>
              <Link href="/" className="text-lg font-black tracking-[0.24em] text-white">
                RIVANT
              </Link>
              <div className="mt-16 grid h-12 w-12 place-items-center rounded-2xl bg-white/12 text-white ring-1 ring-white/20">
                <ShieldCheck size={24} />
              </div>
              <p className="mt-5 max-w-sm text-sm leading-6 text-white/70">
                Идентичность проверяется на сервере. Роль и доступ не принимаются из формы, URL или браузерного
                хранилища.
              </p>
            </div>
            <p className="mt-10 text-xs font-bold uppercase tracking-[0.14em] text-white/45">
              Auth v1 · parallel staging
            </p>
          </div>

          <div className={cn("p-6 sm:p-10 lg:p-12", tone === "control" && "text-white [&_label]:text-slate-200")}>
            <div
              className={cn(
                "text-xs font-black uppercase tracking-[0.16em]",
                tone === "control" ? "text-sky-300" : "text-blue-700",
              )}
            >
              {eyebrow}
            </div>
            <h1
              className={cn(
                "mt-3 text-3xl font-black tracking-tight sm:text-4xl",
                tone === "control" ? "text-white" : "text-slate-950",
              )}
            >
              {title}
            </h1>
            <p
              className={cn(
                "mt-3 max-w-xl text-sm leading-6",
                tone === "control" ? "text-slate-300" : "text-slate-500",
              )}
            >
              {description}
            </p>
            <div className="mt-8">{children}</div>
            {footer ? (
              <div
                className={cn(
                  "mt-7 border-t pt-5 text-sm",
                  tone === "control" ? "border-white/10 text-slate-400" : "border-slate-100 text-slate-500",
                )}
              >
                {footer}
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}

export function AuthSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  const steps = ["Приглашение", "Аккаунт", "2FA", "Активация"];
  return (
    <ol className="mb-7 grid grid-cols-4 gap-2" aria-label="Этапы регистрации">
      {steps.map((label, index) => {
        const number = (index + 1) as 1 | 2 | 3 | 4;
        const active = number <= current;
        return (
          <li key={label} className="min-w-0">
            <div className={cn("h-1.5 rounded-full", active ? "bg-blue-600" : "bg-slate-200")} />
            <span
              className={cn("mt-2 block truncate text-[10px] font-black", active ? "text-blue-700" : "text-slate-400")}
            >
              {number}. {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function AuthField({
  label,
  hint,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="grid gap-2 text-sm font-black text-slate-800">
      {label}
      <input
        className="min-h-12 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-950 outline-none transition placeholder:text-slate-300 focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
        {...props}
      />
      {hint ? <span className="text-xs font-medium leading-5 text-slate-400">{hint}</span> : null}
    </label>
  );
}
