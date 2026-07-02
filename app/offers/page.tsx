"use client";

import { ArrowRight, RadioTower, ShieldCheck } from "lucide-react";
import Link from "next/link";

export default function OffersPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <section className="rounded-[24px] border border-[#E5EAF0] bg-white p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAF9FE] text-[#0D6E9E]">
          <RadioTower size={24} />
        </div>
        <h1 className="mt-5 text-3xl font-black text-slate-950">
          Исполнитель назначается автоматически после создания заявки.
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          В клиентском сценарии больше нет публичного стакана, ручного выбора исполнителя и сравнения персональных
          курсов. Клиент видит единый курс Rivant, создает заявку и продолжает работу в Deal Room.
        </p>
        <div className="mt-5 rounded-2xl border border-[#DDE5EE] bg-[#F7F9FC] p-4 text-sm leading-6 text-slate-600">
          <div className="flex items-center gap-2 font-black text-slate-950">
            <ShieldCheck size={18} />
            Как это работает
          </div>
          <p className="mt-2">
            Rivant фиксирует курс, запускает автоматическое распределение и показывает клиенту только обезличенного
            исполнителя.
          </p>
        </div>
        <Link
          href="/"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#0B1320] px-4 py-3 text-sm font-black text-white shadow-[0_12px_28px_rgba(11,19,32,0.16)] transition hover:bg-[#162235]"
        >
          Перейти к обмену
          <ArrowRight size={16} />
        </Link>
      </section>
    </div>
  );
}
