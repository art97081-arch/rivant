"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  FileText,
  Headphones,
  LockKeyhole,
  RadioTower,
  Search,
  ShieldCheck,
  WalletCards,
  Zap,
} from "lucide-react";
import {
  amlPreviewResult,
  amlPromo,
  anonymousDealFeed,
  availableExecutorsCount,
  expectedPayoutTime,
  paymentMethods,
  rateLockTimer,
  rivantRate,
  serviceStatus,
} from "@/lib/mock-data";
import { formatRub } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const flowSteps = [
  { title: "Введите сумму", text: "Укажите сумму USDT и метод получения RUB.", icon: FileText },
  {
    title: "Отправьте USDT в Rivant",
    text: "Переведите USDT по адресу Rivant. Мы подтвердим поступление.",
    icon: ArrowRight,
  },
  {
    title: "Мы назначим исполнителя",
    text: "Rivant автоматически назначит доступного исполнителя.",
    icon: ShieldCheck,
  },
  {
    title: "Получите RUB и подтвердите",
    text: "Исполнитель отправит RUB. Подтвердите получение, и сделка завершится.",
    icon: CircleDollarSign,
  },
];

const protectedFlowText = "USDT удерживается Rivant до выполнения условий сделки.";

const feedStatusText = {
  completed: (minutes?: number) => `завершена за ${minutes ?? 9} минут`,
  payout: () => "выплата отправлена",
  executor_assigned: () => "исполнитель назначен",
};

export default function HomePage() {
  const router = useRouter();
  const [amount, setAmount] = useState("1000");
  const [methodId, setMethodId] = useState("sbp");
  const [network, setNetwork] = useState("TRC20");
  const [fixSecondsLeft, setFixSecondsLeft] = useState(rateLockTimer);
  const numericAmount = Number(amount) || 0;
  const rubAmount = Math.round(numericAmount * rivantRate);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setFixSecondsLeft((current) => (current <= 0 ? rateLockTimer : current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="mobile-home-page">
      <section className="overflow-hidden bg-white">
        <div className="relative bg-[#07101D]">
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute bottom-0 left-0 h-80 w-80 rounded-full border border-[#15BDEB]/45 shadow-xl" />
            <div className="absolute bottom-8 left-16 h-44 w-96 rounded-full bg-[#15BDEB]/15 blur-3xl" />
            <div className="absolute bottom-0 left-28 h-56 w-96 rounded-full bg-[#B6FF3B]/10 blur-3xl" />
            <div className="absolute left-0 top-0 h-full w-2/3 bg-[#15BDEB]/5" />
            <div className="absolute bottom-16 left-1/3 h-44 w-44 rounded-full bg-[#B6FF3B]/15 blur-3xl" />
          </div>

          <div className="relative grid min-h-[430px] gap-6 px-7 pb-24 pt-7 lg:grid-cols-2 lg:px-10 xl:px-11">
            <div className="flex min-w-0 flex-col justify-center">
              <div className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-white/12 bg-white/5 px-3 py-2 text-xs font-black text-slate-100">
                <Zap size={15} className="text-[#B6FF3B]" />
                USDT → RUB <span className="text-[#B6FF3B]">·</span> курс фиксируется
                <span className="text-[#B6FF3B]">·</span> выплата под контролем
              </div>

              <h1 className="mt-7 max-w-3xl text-3xl font-black leading-tight text-white sm:text-5xl xl:text-6xl">
                Продайте USDT.
                <br />
                Получите RUB под контролем <span className="text-[#15BDEB]">Rivant.</span>
              </h1>
              <p className="mt-5 max-w-[590px] text-base leading-7 text-slate-300">
                Rivant фиксирует курс, принимает USDT, назначает исполнителя и контролирует выплату до завершения
                сделки.
              </p>

              <HeroMetrics />
            </div>

            <ExchangePanel
              amount={amount}
              setAmount={setAmount}
              methodId={methodId}
              setMethodId={setMethodId}
              network={network}
              setNetwork={setNetwork}
              rubAmount={rubAmount}
              fixSecondsLeft={fixSecondsLeft}
              usdtAmount={numericAmount || 1000}
            />
          </div>
          <div className="rivant-hero-fade pointer-events-none absolute inset-x-0 bottom-0 h-56" />
        </div>

        <div className="rivant-workspace-fade relative -mt-28 px-7 pb-5 pt-28 lg:px-10 xl:px-11">
          <div className="grid gap-4 lg:grid-cols-3">
            <LiveActivityCard />
            <AmlPreviewCard onOpen={() => router.push("/aml")} />
            <HowItWorksCard />
          </div>

          <TrustStrip />
        </div>
      </section>

    </div>
  );
}

function HeroMetrics() {
  const metrics = [
    {
      label: "Выплаты",
      value: serviceStatus.payouts === "active" ? "сейчас" : "ограничены",
      sub: "активны",
      icon: Check,
    },
    { label: "Среднее время", value: `${serviceStatus.averagePayoutMinutes}`, sub: "мин по сделкам", icon: Clock3 },
    { label: "Сделок сегодня", value: `${serviceStatus.dealsToday}`, sub: "за 24 часа", icon: RadioTower },
    { label: "Успешность", value: `${serviceStatus.successRate}%`, sub: "без споров", icon: ShieldCheck },
  ];

  return (
    <div className="hero-metrics mt-8">
      <div className="grid max-w-[670px] gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="min-h-[116px] rounded-[18px] border border-white/14 bg-white/5 p-4 shadow-sm"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#B6FF3B]/45 bg-[#B6FF3B]/12 text-[#B6FF3B]">
                <metric.icon size={22} />
              </span>
              <span className="text-[11px] font-bold text-slate-300">{metric.label}</span>
            </div>
            <div className="mt-3 text-3xl font-black leading-none text-white">{metric.value}</div>
            <div className="mt-2 text-xs font-bold text-slate-400">{metric.sub}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/10 px-3 py-1.5 text-xs font-bold text-slate-300">
        <span className="h-2 w-2 rounded-full bg-[#B6FF3B]" />
        {availableExecutorsCount} исполнителей доступны
      </div>
    </div>
  );
}

function ExchangePanel({
  amount,
  setAmount,
  methodId,
  setMethodId,
  network,
  setNetwork,
  rubAmount,
  fixSecondsLeft,
  usdtAmount,
}: {
  amount: string;
  setAmount: (value: string) => void;
  methodId: string;
  setMethodId: (value: string) => void;
  network: string;
  setNetwork: (value: string) => void;
  rubAmount: number;
  fixSecondsLeft: number;
  usdtAmount: number;
}) {
  const startExchangeHref = `/start-exchange?amount=${encodeURIComponent(String(usdtAmount))}&network=${encodeURIComponent(
    network,
  )}&method=${encodeURIComponent(methodId)}`;

  return (
    <div className="relative z-10 min-w-0 self-end rounded-[26px] border border-white/14 bg-[#0B1626]/95 p-4 shadow-2xl ring-1 ring-[#15BDEB]/10 sm:p-5 lg:-mb-14">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-2xl font-black text-white">Сделайте обмен</h2>
        <div className="flex items-center gap-2 text-sm font-bold text-slate-400">
          Курс действует <span className="text-2xl font-black text-[#B6FF3B]">{formatTimer(fixSecondsLeft)}</span>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <ExchangeField label="Вы отдаете" hint={`≈ ${formatRub(Math.round((Number(amount) || 0) * rivantRate))}`}>
          <input
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            type="number"
            min="1"
            className="min-w-0 flex-1 bg-transparent text-2xl font-black text-white outline-none"
          />
          <CurrencyPill label="USDT" tone="usdt" />
        </ExchangeField>

        <DropdownField
          label="Сеть USDT"
          value={network}
          onChange={setNetwork}
          options={[
            { value: "TRC20", label: "TRC20", meta: "быстрая сеть" },
            { value: "ERC20", label: "ERC20", meta: "Ethereum" },
          ]}
        />

        <ExchangeField label="Вы получаете">
          <div className="min-w-0 flex-1 truncate text-2xl font-black text-white">{formatRub(rubAmount)}</div>
          <CurrencyPill label="RUB" tone="rub" />
        </ExchangeField>

        <DropdownField
          label="Метод выплаты"
          value={methodId}
          onChange={setMethodId}
          options={paymentMethods.map((item) => ({
            value: item.id,
            label: item.name,
            meta: item.type === "sbp" ? "по номеру телефона" : "на карту",
          }))}
        />
      </div>

      <div className="exchange-rate-summary mt-4 grid overflow-hidden rounded-xl border border-white/12 bg-white/5 md:grid-cols-2">
        <RateCell label="Курс Rivant" value={`${rivantRate.toFixed(2)} ₽`} note="за 1 USDT" />
        <RateCell label="Ожидаемое время" value={`~ ${expectedPayoutTime}`} note="среднее" />
      </div>

      <div className="exchange-route-preview mt-4 rounded-xl border border-white/12 bg-white/5 p-3">
        <div className="grid gap-2 text-sm font-black text-white sm:grid-cols-5 sm:items-center sm:gap-3">
          <RouteNode icon={<CircleDollarSign size={18} />} title="USDT" text="в Rivant" tone="green" />
          <ArrowRight size={18} className="hidden text-slate-300 sm:block" />
          <RouteNode icon={<ShieldCheck size={18} />} title="Исполнитель" text="назначаем автоматически" tone="lime" />
          <ArrowRight size={18} className="hidden text-slate-300 sm:block" />
          <RouteNode icon={<CircleDollarSign size={18} />} title="RUB" text="клиенту" tone="blue" />
        </div>
      </div>

      <div className="exchange-security-notes mt-4 grid overflow-hidden rounded-xl border border-white/12 bg-white/5 md:grid-cols-2">
        <InfoNote
          icon={<ShieldCheck size={24} />}
          text="Исполнитель будет назначен автоматически после получения USDT."
        />
        <InfoNote icon={<LockKeyhole size={23} />} text={protectedFlowText} />
      </div>

      {(Number(amount) || 0) > 0 ? (
        <a
          href={startExchangeHref}
          className="start-exchange-link relative mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#15BDEB] px-4 py-2.5 text-base font-bold text-[#06111D] shadow-[0_14px_30px_rgba(21,189,235,0.28)] transition hover:bg-[#42d5f6]"
        >
          <span>Начать обмен</span>
          <ArrowRight size={18} className="absolute right-4" />
        </a>
      ) : (
        <span className="start-exchange-link relative mt-4 inline-flex h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[#15BDEB] px-4 py-2.5 text-base font-bold text-[#06111D] opacity-45 shadow-[0_14px_30px_rgba(21,189,235,0.28)]">
          <span>Начать обмен</span>
          <ArrowRight size={18} className="absolute right-4" />
        </span>
      )}
    </div>
  );
}

function ExchangeField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block rounded-xl border border-white/14 bg-[#081323] p-3">
      <span className="text-xs font-bold text-slate-400">{label}</span>
      <div className="mt-2 flex min-h-10 items-center gap-3">{children}</div>
      {hint ? <div className="mt-1 text-xs font-bold text-slate-500">{hint}</div> : null}
    </label>
  );
}

function DropdownField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string; meta?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((item) => item.value === value) ?? options[0]!;

  return (
    <div className="relative rounded-xl border border-white/14 bg-[#081323] p-3 transition focus-within:border-[#15BDEB]/70 focus-within:ring-2 focus-within:ring-[#15BDEB]/12">
      <div className="text-xs font-bold text-slate-400">{label}</div>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="mt-2 flex h-10 w-full items-center justify-between gap-3 rounded-lg text-left text-sm font-black text-white outline-none"
      >
        <span className="min-w-0">
          <span className="block truncate">{selected.label}</span>
          {selected.meta ? (
            <span className="mt-0.5 block truncate text-[11px] font-bold text-slate-500">{selected.meta}</span>
          ) : null}
        </span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 transition">
          <ChevronDown size={16} className={open ? "rotate-180 transition" : "transition"} />
        </span>
      </button>

      {open ? (
        <div className="absolute left-3 right-3 top-[calc(100%-4px)] z-30 overflow-hidden rounded-xl border border-[#15BDEB]/30 bg-[#0B1626] p-1 shadow-[0_18px_42px_rgba(0,0,0,0.32)] ring-1 ring-white/8">
          {options.map((item) => {
            const active = item.value === value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => {
                  onChange(item.value);
                  setOpen(false);
                }}
                className={
                  active
                    ? "flex w-full items-center justify-between gap-3 rounded-lg bg-[#15BDEB]/16 px-3 py-2 text-left text-sm font-black text-white"
                    : "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-black text-slate-300 transition hover:bg-white/7 hover:text-white"
                }
              >
                <span className="min-w-0">
                  <span className="block truncate">{item.label}</span>
                  {item.meta ? (
                    <span className="mt-0.5 block truncate text-[11px] font-bold text-slate-500">{item.meta}</span>
                  ) : null}
                </span>
                {active ? <Check size={16} className="shrink-0 text-[#B6FF3B]" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function CurrencyPill({ label, tone }: { label: string; tone: "usdt" | "rub" }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/12 bg-white/10 px-2 py-1 text-sm font-black text-white">
      <CurrencyMark tone={tone} />
      {label}
    </span>
  );
}

function CurrencyMark({ tone }: { tone: "usdt" | "rub" }) {
  if (tone === "usdt") {
    return (
      <svg className="h-6 w-6 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#26A17B" />
        <path
          d="M6.7 6.2h10.6v2.4h-4v2.1c3.1.1 5.4.7 5.4 1.5s-2.3 1.4-5.4 1.5v4.1h-2.6v-4.1c-3.1-.1-5.4-.7-5.4-1.5s2.3-1.4 5.4-1.5V8.6h-4V6.2Zm4 5.6c-2.1.1-3.4.3-3.4.5s1.3.4 3.4.5v-1Zm2.6 1c2.1-.1 3.4-.3 3.4-.5s-1.3-.4-3.4-.5v1Z"
          fill="white"
        />
      </svg>
    );
  }

  return (
    <svg className="h-6 w-6 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#1797D8" />
      <path
        d="M9.1 5.8h4.6c1.3 0 2.4.4 3.1 1.1.7.7 1.1 1.6 1.1 2.8s-.4 2.1-1.1 2.8c-.8.7-1.8 1-3.1 1h-2.1v1.5h4.4v1.8h-4.4v2H9.1v-2H7.2v-1.8h1.9v-1.5H7.2v-2h1.9V5.8Zm2.5 2v3.8h1.9c.6 0 1.1-.2 1.4-.5.3-.3.5-.8.5-1.4s-.2-1.1-.5-1.4c-.3-.3-.8-.5-1.4-.5h-1.9Z"
        fill="white"
      />
    </svg>
  );
}

function RateCell({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="border-white/10 p-3 md:border-r md:last:border-r-0">
      <div className="text-xs font-bold text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-black text-white">{value}</div>
      <div className="text-xs text-slate-500">{note}</div>
    </div>
  );
}

function RouteNode({
  icon,
  title,
  text,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  tone: "green" | "lime" | "blue";
}) {
  const bg = tone === "green" ? "bg-emerald-500" : tone === "lime" ? "bg-[#B6FF3B] text-[#07101D]" : "bg-[#1797D8]";
  return (
    <div className="flex min-w-0 items-center gap-3 sm:justify-center">
      <span className={`flex h-10 w-10 items-center justify-center rounded-full ${bg}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block leading-none">{title}</span>
        <span className="mt-1 block text-[11px] font-bold text-slate-400">{text}</span>
      </span>
    </div>
  );
}

function InfoNote({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex gap-3 border-white/10 p-3 text-sm leading-5 text-slate-200 md:border-r md:last:border-r-0">
      <span className="text-white">{icon}</span>
      <span>{text}</span>
    </div>
  );
}

function LiveActivityCard() {
  return (
    <section className="rounded-[22px] border border-[#E3E7EE] bg-white p-4 shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-black text-[#111827]">Сейчас в Rivant</h2>
        <span className="inline-flex items-center gap-2 text-xs font-black text-[#476A00]">
          <span className="h-2 w-2 rounded-full bg-[#B6FF3B]" />
          LIVE
        </span>
      </div>
      <div className="mt-4 divide-y divide-[#E3E7EE] overflow-hidden rounded-2xl border border-[#E3E7EE]">
        {anonymousDealFeed.map((item, index) => (
          <div key={item.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 bg-white px-3 py-3">
            <span
              className={
                index % 2 === 0
                  ? "flex h-8 w-8 items-center justify-center rounded-full bg-[#B6FF3B] text-[#07101D]"
                  : "flex h-8 w-8 items-center justify-center rounded-full bg-[#15BDEB] text-white"
              }
            >
              {index === 1 ? <ArrowRight size={16} /> : <Check size={16} />}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-black text-[#111827]">#{item.id}</span>
              <span className="block truncate text-xs font-bold text-[#667085]">
                {feedStatusText[item.status](item.minutes)}
              </span>
            </span>
            <span className="text-sm font-black text-[#111827]">{formatRub(item.rubAmount)}</span>
          </div>
        ))}
      </div>
      <Link href="/feed" className="mt-4 inline-flex items-center gap-2 text-sm font-black text-[#1797D8]">
        Смотреть всю ленту
        <ArrowRight size={16} />
      </Link>
    </section>
  );
}

function AmlPreviewCard({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="rounded-[22px] border border-[#CDECF7] bg-[#EAF9FE] p-4 shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-black text-[#111827]">{amlPromo.title}</h2>
        <span className="rounded-full border border-[#B9E8F7] bg-white px-3 py-1 text-xs font-black text-[#1797D8]">
          Рекомендуем
        </span>
      </div>
      <p className="mt-2 max-w-sm text-sm leading-5 text-[#667085]">{amlPromo.text}</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Button size="sm" onClick={onOpen}>
          <WalletCards size={15} />
          {amlPromo.walletCta}
        </Button>
        <Button size="sm" variant="secondary" onClick={onOpen}>
          <Search size={15} />
          {amlPromo.transactionCta}
        </Button>
      </div>
      <div className="mt-3 rounded-2xl border border-[#CDECF7] bg-white/72 p-3">
        <div className="text-xs font-bold text-[#667085]">Предварительный результат</div>
        <div className="mt-2 grid grid-cols-[86px_1fr] gap-3">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border-[6px] border-[#B6FF3B] bg-white text-center">
            <span className="text-2xl font-black text-[#111827]">{amlPreviewResult.riskScore}</span>
            <span className="text-xs font-black text-[#667085]">/100</span>
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
              <ShieldCheck size={16} />
              {amlPreviewResult.riskLevel}
            </div>
            <AmlLine label="Sanctions" value={amlPreviewResult.sanctions} />
            <AmlLine label="Mixer" value={amlPreviewResult.mixer} />
            <AmlLine label="Scam/Fraud" value={amlPreviewResult.scamFraud} />
          </div>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-4 text-[#667085]">
        AML Check не является юридическим заключением. Результат носит информационный характер.
      </p>
    </section>
  );
}

function AmlLine({ label, value }: { label: string; value: string }) {
  const labels: Record<string, string> = {
    Sanctions: "Санкции",
    Mixer: "Миксеры",
    "Scam/Fraud": "Мошенничество",
  };
  const values: Record<string, string> = {
    found: "найдено",
    "not found": "не найдено",
  };

  return (
    <div className="flex items-center justify-between gap-2 text-[#667085]">
      <span>{labels[label] ?? label}</span>
      <span className="font-bold">{values[value] ?? value}</span>
    </div>
  );
}

function HowItWorksCard() {
  return (
    <section className="rounded-[22px] border border-[#E3E7EE] bg-white p-4 shadow-lg">
      <h2 className="text-xl font-black text-[#111827]">Как работает Rivant</h2>
      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        {flowSteps.map((step, index) => (
          <div key={step.title} className="relative text-center">
            {index < flowSteps.length - 1 ? (
              <div className="absolute left-2/3 top-8 hidden h-px w-2/3 bg-[#B6FF3B] sm:block" />
            ) : null}
            <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#111827]/20 bg-white text-[#111827] shadow-sm">
              <step.icon size={26} />
            </div>
            <div className="mt-4 text-sm font-black leading-5 text-[#111827]">{step.title}</div>
            <p className="mt-2 text-xs leading-5 text-[#667085]">{step.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function TrustStrip() {
  const items = [
    {
      title: "Управляемый процесс",
      text: "Сделка под контролем Rivant на каждом этапе.",
      icon: ShieldCheck,
      tone: "lime",
    },
    { title: "Безопасность средств", text: protectedFlowText, icon: LockKeyhole, tone: "blue" },
    { title: "Быстрые выплаты", text: `Среднее время выплаты около ${expectedPayoutTime}.`, icon: Zap, tone: "lime" },
    { title: "Поддержка 24/7", text: "Команда поддержки всегда на связи.", icon: Headphones, tone: "blue" },
  ];

  return (
    <div className="mt-4 grid gap-3 rounded-[18px] border border-[#E3E7EE] bg-white p-3 shadow-md lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.title} className="flex items-center gap-3 px-3 py-2">
          <span
            className={
              item.tone === "lime"
                ? "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#B6FF3B] text-[#07101D]"
                : "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#15BDEB] text-white"
            }
          >
            <item.icon size={22} />
          </span>
          <span>
            <span className="block text-sm font-black text-[#111827]">{item.title}</span>
            <span className="mt-1 block text-xs leading-4 text-[#667085]">{item.text}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function formatTimer(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${rest.toString().padStart(2, "0")}`;
}
