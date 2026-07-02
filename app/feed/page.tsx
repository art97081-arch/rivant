"use client";

import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock3, RadioTower, ShieldCheck } from "lucide-react";
import { anonymousDealFeed, serviceStatus } from "@/lib/mock-data";
import { formatRub } from "@/lib/utils";

const feedStats = [
  { label: "Выплаты", value: serviceStatus.payouts === "active" ? "активны" : "ограничены" },
  { label: "Среднее время", value: `${serviceStatus.averagePayoutMinutes} минут` },
  { label: "Сделок сегодня", value: `${serviceStatus.dealsToday}` },
  { label: "Успешность", value: `${serviceStatus.successRate}%` },
];

export default function DealFeedPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link
        href="/"
        className="inline-flex items-center gap-2 rounded-xl border border-[#E5EAF0] bg-white px-3 py-2 text-sm font-black text-slate-600 transition hover:bg-slate-50 hover:text-slate-950"
      >
        <ArrowLeft size={16} />
        Назад к обмену
      </Link>

      <section className="rounded-[24px] border border-[#D8DFEA] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-3xl font-black text-[#101522]">Лента сделок</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#647084]">
              Публичная лента показывает только ход заявок Rivant. Персональные данные клиента и исполнителя не
              раскрываются.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-black text-emerald-700">
            <RadioTower size={16} />
            Обновляется в реальном времени
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {feedStats.map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
              <div className="text-[11px] font-black uppercase tracking-[0.12em] text-[#647084]">{stat.label}</div>
              <div className="mt-2 text-xl font-black text-[#101522]">{stat.value}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="overflow-hidden rounded-[24px] border border-[#D8DFEA] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-[1fr_auto] gap-3 border-b border-[#E5EAF0] bg-[#F7F9FC] px-5 py-3 text-xs font-black uppercase tracking-[0.12em] text-[#647084]">
          <div>Заявка</div>
          <div>Сумма RUB</div>
        </div>
        <div className="divide-y divide-[#E5EAF0]">
          {anonymousDealFeed.map((item) => (
            <article
              key={item.id}
              className="grid gap-3 px-5 py-4 transition hover:bg-[#F7F9FC] md:grid-cols-[1fr_auto] md:items-center"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EAF9FE] text-[#0D6E9E]">
                  {item.status === "completed" ? <CheckCircle2 size={20} /> : <Clock3 size={20} />}
                </span>
                <div>
                  <h2 className="font-black text-[#101522]">Заявка #{item.id}</h2>
                  <p className="mt-1 text-sm text-[#647084]">{feedDescription(item.status, item.minutes)}</p>
                  <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-[#DDE5EE] bg-white px-2.5 py-1 text-xs font-black text-[#647084]">
                    <ShieldCheck size={14} />
                    Без персональных данных
                  </div>
                </div>
              </div>
              <div className="text-xl font-black text-[#101522]">{formatRub(item.rubAmount)}</div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function feedDescription(status: "completed" | "payout" | "executor_assigned", minutes?: number) {
  if (status === "completed") return `Завершена за ${minutes ?? 9} минут`;
  if (status === "executor_assigned") return "Исполнитель назначен";
  return "RUB-выплата в процессе";
}
