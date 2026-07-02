"use client";

import { useState } from "react";
import { CheckCircle2, Search, ShieldCheck, WalletCards } from "lucide-react";
import { amlPreviewResult, amlPromo } from "@/lib/mock-data";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type Mode = "wallet" | "transaction";

const categories = [
  { label: "Санкционные списки", value: amlPreviewResult.sanctions },
  { label: "Миксеры", value: amlPreviewResult.mixer },
  { label: "Мошеннические адреса", value: amlPreviewResult.scamFraud },
];

const amlValueLabels = {
  found: "найдено",
  "not found": "не найдено",
} as const;

const riskLevelLabels = {
  "Low risk": "Низкий риск",
  "Medium risk": "Средний риск",
  "High risk": "Высокий риск",
} as const;

export default function AmlPage() {
  const [mode, setMode] = useState<Mode>("wallet");

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <section className="relative overflow-hidden rounded-[30px] border border-white/10 bg-[#0B111A] p-5 text-white shadow-[0_26px_80px_rgba(11,17,26,0.24)] lg:p-7">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#15BDEB]/20 blur-3xl" />
          <div className="absolute bottom-0 left-14 h-24 w-80 rounded-full bg-[#B6FF3B]/12 blur-3xl" />
        </div>
        <div className="relative grid gap-6 lg:grid-cols-[0.85fr_1fr] lg:items-start">
          <div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#15BDEB] text-[#06111D]">
              <ShieldCheck size={24} />
            </div>
            <h1 className="mt-5 text-4xl font-black leading-tight">{amlPromo.title}</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">{amlPromo.text}</p>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">
              Проверка помогает оценить риск до перевода USDT в сделку Rivant.
            </p>
          </div>

          <div className="rounded-[26px] border border-white/10 bg-white/[0.07] p-4">
            <div className="grid grid-cols-2 gap-2 rounded-full border border-white/10 bg-[#101722] p-1">
              <ModeButton active={mode === "wallet"} onClick={() => setMode("wallet")}>
                <WalletCards size={15} />
                Проверка кошелька
              </ModeButton>
              <ModeButton active={mode === "transaction"} onClick={() => setMode("transaction")}>
                <Search size={15} />
                Проверка транзакции
              </ModeButton>
            </div>

            <label className="mt-4 block rounded-2xl border border-white/10 bg-[#101722] p-3">
              <span className="text-xs font-black uppercase tracking-[0.12em] text-slate-400">
                {mode === "wallet" ? "Адрес кошелька" : "Хеш транзакции"}
              </span>
              <input
                defaultValue={
                  mode === "wallet" ? "TQ8nRivantTRC20xK7p4Yz92Lp6A" : "0x8f2b7c4a91d6e3f05a2b7c9d1e8f4a6b3c2d9e0f"
                }
                aria-label={mode === "wallet" ? "Адрес кошелька" : "Хеш транзакции"}
                className="mt-3 h-12 w-full bg-transparent text-sm font-bold text-white outline-none placeholder:text-slate-500"
              />
            </label>

            <Button className="mt-3 w-full">{mode === "wallet" ? amlPromo.walletCta : amlPromo.transactionCta}</Button>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[0.8fr_1fr]">
        <div className="rounded-[26px] border border-[#E3E7EE] bg-white p-5 shadow-[0_14px_38px_rgba(15,23,42,0.06)]">
          <div className="text-xs font-black uppercase tracking-[0.14em] text-[#667085]">Предварительный результат</div>
          <div className="mt-3 flex items-end gap-3">
            <div className="text-5xl font-black text-[#111827]">{amlPreviewResult.riskScore}</div>
            <div className="pb-1 text-lg font-black text-[#667085]">/100</div>
            <span className="mb-1 rounded-full border border-[#B6FF3B]/50 bg-[#B6FF3B]/20 px-3 py-1 text-xs font-black text-[#476A00]">
              {riskLevelLabels[amlPreviewResult.riskLevel]}
            </span>
          </div>
          <p className="mt-4 text-sm leading-6 text-[#667085]">Рекомендация: {amlPreviewResult.recommendation}</p>
        </div>

        <div className="rounded-[26px] border border-[#E3E7EE] bg-white p-5 shadow-[0_14px_38px_rgba(15,23,42,0.06)]">
          <h2 className="text-xl font-black text-[#111827]">Категории риска</h2>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {categories.map((item) => (
              <div key={item.label} className="min-h-[112px] rounded-2xl border border-[#E3E7EE] bg-[#F3F5F8] p-3">
                <CheckCircle2 size={18} className="text-emerald-600" />
                <div className="mt-3 text-sm font-black text-[#111827]">{item.label}</div>
                <div className="mt-1 text-sm font-bold text-[#667085]">{amlValueLabels[item.value]}</div>
              </div>
            ))}
          </div>
          <p className="mt-4 rounded-2xl border border-[#E3E7EE] bg-[#F3F5F8] p-3 text-xs leading-5 text-[#667085]">
            AML Check не является юридическим заключением. Результат носит информационный характер.
          </p>
        </div>
      </section>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-3 text-sm font-black transition",
        active ? "bg-[#15BDEB] text-[#06111D]" : "text-slate-300 hover:bg-white/[0.08] hover:text-white",
      )}
    >
      {children}
    </button>
  );
}
