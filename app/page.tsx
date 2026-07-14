"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check, Clock3, Headphones, ShieldCheck } from "lucide-react";
import { expectedPayoutTime, paymentMethods, rivantRate } from "@/lib/mock-data";
import { formatRub } from "@/lib/utils";

const trustItems = [
  "Курс фиксируется для заявки",
  "Исполнитель назначается автоматически",
  "Сделка проходит под контролем Rivant",
  "Поддержка поможет в спорной ситуации",
];

const steps = ["Введите сумму", "Отправьте USDT", "Мы назначим исполнителя", "Получите RUB"];

export default function HomePage() {
  const [amount, setAmount] = useState("1000");
  const [network, setNetwork] = useState("TRC20");
  const [methodId, setMethodId] = useState("sbp");
  const numericAmount = Number(amount) || 0;
  const rubAmount = Math.round(numericAmount * rivantRate);
  const startExchangeHref = `/start-exchange?amount=${encodeURIComponent(String(numericAmount))}&network=${encodeURIComponent(
    network,
  )}&method=${encodeURIComponent(methodId)}`;

  return (
    <div className="client-home-simple min-h-[calc(100svh-72px)] bg-[#F5F7FA] text-[#0B1220]">
      <section className="relative overflow-hidden px-4 pb-16 pt-6 sm:px-6 sm:pt-12 lg:px-8 lg:pb-24">
        <div className="pointer-events-none absolute left-1/2 top-[-260px] h-[560px] w-[760px] -translate-x-1/2 rounded-full bg-[#15BDEB]/10 blur-3xl" />
        <div className="client-simplified-enter relative mx-auto max-w-[760px] text-center">
          <p className="text-sm font-black uppercase tracking-[0.22em] text-[#159BD1]">USDT → RUB</p>
          <h1 className="mt-4 text-4xl font-black tracking-[-0.045em] text-[#0B1220] sm:text-6xl">
            Продайте USDT.
            <br />
            Получите RUB.
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-base leading-6 text-slate-500 sm:mt-4 sm:text-lg sm:leading-7">
            Укажите сумму — Rivant зафиксирует курс и проконтролирует выплату.
          </p>
        </div>

        <div className="client-exchange-card relative mx-auto mt-6 max-w-[680px] rounded-[32px] border border-slate-200/80 bg-white p-4 shadow-[0_24px_80px_rgba(15,23,42,0.10)] sm:mt-8 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-slate-500">Вы отдаёте</div>
              <label className="mt-2 flex items-end gap-3" aria-label="Сумма USDT">
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  type="number"
                  inputMode="decimal"
                  min="1"
                  className="min-w-0 flex-1 bg-transparent text-4xl font-black tracking-[-0.04em] text-slate-950 outline-none sm:text-5xl"
                />
                <span className="pb-1 text-xl font-black text-slate-950">USDT</span>
              </label>
            </div>
          </div>

          <div className="my-4 flex items-center gap-3 sm:my-5" aria-hidden="true">
            <span className="h-px flex-1 bg-slate-200" />
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#E9F8FD] text-[#159BD1]">
              <ArrowDown size={19} />
            </span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <div>
            <div className="text-sm font-bold text-slate-500">Вы получаете</div>
            <div className="mt-2 flex items-end justify-between gap-3">
              <div className="text-4xl font-black tracking-[-0.04em] text-slate-950 sm:text-5xl">
                {formatRub(rubAmount)}
              </div>
              <span className="pb-1 text-xl font-black text-slate-950">RUB</span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:mt-6">
            <label className="rounded-2xl bg-[#F4F6F8] px-4 py-3">
              <span className="block text-xs font-bold text-slate-500">Сеть</span>
              <select
                value={network}
                onChange={(event) => setNetwork(event.target.value)}
                className="mt-1 w-full cursor-pointer appearance-none bg-transparent text-base font-black text-slate-950 outline-none"
              >
                <option value="TRC20">TRC20</option>
                <option value="ERC20">ERC20</option>
              </select>
            </label>
            <label className="rounded-2xl bg-[#F4F6F8] px-4 py-3">
              <span className="block text-xs font-bold text-slate-500">Выплата</span>
              <select
                value={methodId}
                onChange={(event) => setMethodId(event.target.value)}
                className="mt-1 w-full cursor-pointer appearance-none bg-transparent text-base font-black text-slate-950 outline-none"
              >
                {paymentMethods.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-sm sm:mt-5 sm:pt-5">
            <span className="text-slate-500">
              Курс Rivant <strong className="text-slate-950">{rivantRate.toFixed(2)} ₽</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-500">
              <Clock3 size={15} /> ≈ {expectedPayoutTime}
            </span>
          </div>

          {numericAmount > 0 ? (
            <a
              href={startExchangeHref}
              className="group mt-4 inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#16B9E6] px-5 text-base font-black text-[#07111C] shadow-[0_16px_34px_rgba(22,185,230,0.24)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#33C7ED] sm:mt-6"
            >
              Начать обмен
              <ArrowRight size={19} className="transition-transform duration-200 group-hover:translate-x-1" />
            </a>
          ) : (
            <span className="mt-4 inline-flex h-14 w-full cursor-not-allowed items-center justify-center rounded-2xl bg-slate-200 px-5 font-black text-slate-400 sm:mt-6">
              Введите сумму
            </span>
          )}
        </div>
      </section>

      <section className="border-y border-slate-200/80 bg-white px-4 py-10 sm:px-6">
        <div className="mx-auto grid max-w-[980px] gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {trustItems.map((item, index) => (
            <div key={item} className="flex items-start gap-3 px-1 py-2">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#E7F8FD] text-[#159BD1]">
                {index === 2 ? <ShieldCheck size={14} /> : index === 3 ? <Headphones size={14} /> : <Check size={14} />}
              </span>
              <span className="text-sm font-bold leading-5 text-slate-700">{item}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="px-4 py-14 sm:px-6 lg:py-20">
        <div className="mx-auto max-w-[980px]">
          <h2 className="text-center text-2xl font-black tracking-[-0.03em] text-slate-950 sm:text-3xl">
            Как проходит обмен
          </h2>
          <div className="mt-9 grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <div key={step} className="relative text-center">
                <div className="mx-auto grid h-11 w-11 place-items-center rounded-full border border-slate-200 bg-white text-sm font-black text-[#159BD1] shadow-sm">
                  {index + 1}
                </div>
                <div className="mt-3 text-sm font-black text-slate-900">{step}</div>
              </div>
            ))}
          </div>
          <div className="mt-12 text-center">
            <Link
              href="/aml"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#159BD1] hover:underline"
            >
              Проверить кошелёк перед переводом
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
