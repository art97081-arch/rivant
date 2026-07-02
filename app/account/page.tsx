"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Star, Trash2 } from "lucide-react";
import { useMockStore } from "@/lib/mock-store";
import { cn, formatDate, formatRub, formatUsdt, isActiveStatus } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/deals/status-chip";
import { AuthGate } from "@/components/auth/auth-gate";

type Tab = "overview" | "deals" | "reviews" | "methods";
type ClientMethod = { id: string; name: string; status: "Активен" | "Пауза"; primary: boolean; addedAt: string };

const tabs: { id: Tab; label: string }[] = [
  { id: "overview", label: "Обзор" },
  { id: "deals", label: "Сделки" },
  { id: "methods", label: "Платежные методы" },
  { id: "reviews", label: "Отзывы" },
];

const defaultMethods: ClientMethod[] = [
  { id: "pm_sbp", name: "СБП", status: "Активен", primary: true, addedAt: "18.05.2026" },
  { id: "pm_sber", name: "Сбербанк", status: "Активен", primary: false, addedAt: "18.05.2026" },
  { id: "pm_tbank", name: "Т-Банк", status: "Активен", primary: false, addedAt: "20.05.2026" },
  { id: "pm_alpha", name: "Альфа", status: "Пауза", primary: false, addedAt: "21.05.2026" },
];

const defaultReviews = [
  {
    id: "client_review_1",
    trader: "Исполнитель R-204",
    rating: 5,
    text: "Быстро закрыл сделку, RUB пришли за 9 минут.",
    date: "22.05",
  },
  {
    id: "client_review_2",
    trader: "Исполнитель R-118",
    rating: 5,
    text: "Курс совпал, перевод без лишних вопросов.",
    date: "18.05",
  },
  {
    id: "client_review_3",
    trader: "Исполнитель R-330",
    rating: 5,
    text: "Крупную сумму выплатили одной транзакцией.",
    date: "12.05",
  },
];

export default function AccountPage() {
  const router = useRouter();
  const { deals, authState } = useMockStore();
  const [tab, setTab] = useState<Tab>("overview");
  const [methods, setMethods] = useState<ClientMethod[]>(defaultMethods);
  const [reviews, setReviews] = useState(defaultReviews);

  useEffect(() => {
    const raw = window.localStorage.getItem("rivant_client_payment_methods_v1");
    if (raw) {
      setMethods(JSON.parse(raw) as ClientMethod[]);
    } else {
      window.localStorage.setItem("rivant_client_payment_methods_v1", JSON.stringify(defaultMethods));
    }
    const storedReviews = window.localStorage.getItem("rivant_client_reviews_v1");
    if (storedReviews) {
      setReviews(JSON.parse(storedReviews) as typeof defaultReviews);
    } else {
      window.localStorage.setItem("rivant_client_reviews_v1", JSON.stringify(defaultReviews));
    }
  }, []);

  const saveMethods = (next: ClientMethod[]) => {
    setMethods(next);
    window.localStorage.setItem("rivant_client_payment_methods_v1", JSON.stringify(next));
  };

  const stats = useMemo(
    () => ({
      soldUsdt: deals.reduce((sum, deal) => sum + deal.usdtAmount, 0),
      receivedRub: deals.reduce((sum, deal) => sum + deal.rubAmount, 0),
      activeUsdt: deals.filter((deal) => isActiveStatus(deal.status)).reduce((sum, deal) => sum + deal.usdtAmount, 0),
      total: deals.length,
      completed: deals.filter((deal) => deal.status === "completed").length,
      disputes: deals.filter((deal) => deal.status === "dispute_opened").length,
    }),
    [deals],
  );

  if (authState.user?.role !== "client") {
    return <AuthGate message="Для просмотра клиентской части включите режим “Клиент”." previewRole="client" />;
  }

  const addMethod = () => {
    const id = `pm_${Date.now()}`;
    saveMethods([{ id, name: "Новый метод", status: "Пауза", primary: false, addedAt: "28.05.2026" }, ...methods]);
  };

  const makePrimary = (id: string) => saveMethods(methods.map((method) => ({ ...method, primary: method.id === id })));
  const removeMethod = (id: string) => saveMethods(methods.filter((method) => method.id !== id));

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <section className="rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)] p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h1 className="text-3xl font-black text-slate-950">Кабинет</h1>
            <p className="mt-1 text-sm text-slate-500">Оборот, сделки, отзывы и платежные методы клиента.</p>
          </div>
          <Button onClick={() => router.push("/")}>Новый обмен</Button>
        </div>
        <div className="mt-4 flex overflow-x-auto rounded-full border border-[#E5EAF0] bg-[#F7F9FC] p-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                "min-w-max rounded-full px-4 py-2 text-sm font-black transition",
                tab === item.id
                  ? "bg-sky-100 text-sky-700 shadow-sm"
                  : "text-slate-500 hover:bg-white hover:text-slate-900",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {tab === "overview" ? (
        <section className="rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)] p-5">
          <h2 className="text-xl font-black text-slate-950">Оборот аккаунта</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Stat label="Продано USDT" value={formatUsdt(stats.soldUsdt)} />
            <Stat label="Получено RUB" value={formatRub(stats.receivedRub)} />
            <Stat label="В активных сделках" value={formatUsdt(stats.activeUsdt)} />
            <Stat label="Всего сделок" value={`${stats.total}`} />
            <Stat label="Завершено" value={`${stats.completed}`} />
            <Stat label="Споров" value={`${stats.disputes}`} />
            <Stat label="Среднее время сделки" value="14 мин" />
          </div>
        </section>
      ) : null}

      {tab === "deals" ? <DealsTable deals={deals} onOpen={(id) => router.push(`/deal/${id}`)} /> : null}

      {tab === "reviews" ? (
        <section className="rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)] p-5">
          <h2 className="text-xl font-black text-slate-950">Отзывы</h2>
          <div className="mt-4 grid gap-3 xl:grid-cols-3">
            {reviews.map((review) => (
              <div key={review.id} className="rounded-2xl border border-[#E5EAF0] bg-[#F7F9FC] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-black text-slate-950">{review.trader}</div>
                  <div className="flex items-center gap-1 text-sm font-black text-sky-700">
                    <Star size={15} />
                    {review.rating}/5
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-500">“{review.text}”</p>
                <div className="mt-3 text-xs font-bold text-slate-500">Дата сделки: {review.date}</div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "methods" ? (
        <section className="rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between gap-3 border-b border-[#E5EAF0] p-4">
            <h2 className="text-xl font-black text-slate-950">Платежные методы</h2>
            <Button size="sm" onClick={addMethod}>
              <Plus size={15} />
              Добавить метод
            </Button>
          </div>
          <div className="divide-y divide-[#E5EAF0]">
            {methods.map((method) => (
              <div
                key={method.id}
                className="grid gap-3 px-4 py-3 transition hover:bg-sky-50/45 md:grid-cols-[1fr_0.7fr_0.8fr_0.8fr_auto] md:items-center"
              >
                <div className="font-black text-slate-950">{method.name}</div>
                <div className="text-sm font-bold text-slate-500">{method.status}</div>
                <div className="text-sm font-bold text-slate-600">{method.primary ? "Основной" : "Не основной"}</div>
                <div className="text-sm text-slate-500">{method.addedAt}</div>
                <div className="flex gap-2 md:justify-end">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={method.primary}
                    onClick={() => makePrimary(method.id)}
                  >
                    Сделать основным
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => removeMethod(method.id)}>
                    <Trash2 size={14} />
                    Удалить
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function DealsTable({
  deals,
  onOpen,
}: {
  deals: ReturnType<typeof useMockStore>["deals"];
  onOpen: (id: string) => void;
}) {
  return (
    <section className="rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <div className="border-b border-[#E5EAF0] p-4">
        <h2 className="text-xl font-black text-slate-950">Сделки</h2>
      </div>
      <div className="divide-y divide-[#E5EAF0]">
        {deals.slice(0, 8).map((deal) => {
          return (
            <div
              key={deal.id}
              className="grid gap-3 px-4 py-3 transition hover:bg-sky-50/45 xl:grid-cols-[1fr_0.75fr_1fr_0.8fr_0.9fr_0.8fr_auto] xl:items-center"
            >
              <div className="font-black text-slate-950">{deal.id}</div>
              <div className="text-sm text-slate-500">{formatDate(deal.createdAt)}</div>
              <div className="text-sm font-black text-slate-800">Исполнитель {deal.assignedExecutor.code}</div>
              <div className="text-sm font-black text-slate-950">{formatUsdt(deal.usdtAmount)}</div>
              <div className="text-sm font-black text-slate-950">{formatRub(deal.rubAmount)}</div>
              <StatusChip status={deal.status} />
              <Button size="sm" variant="secondary" onClick={() => onOpen(deal.id)}>
                Открыть
              </Button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#E5EAF0] bg-[#F7F9FC] p-3">
      <div className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-500">{label}</div>
      <div className="mt-2 text-lg font-black text-slate-950">{value}</div>
    </div>
  );
}
