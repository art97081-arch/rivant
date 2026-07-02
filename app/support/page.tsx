"use client";

import { useState } from "react";
import { Headphones, Plus } from "lucide-react";
import { useMockStore } from "@/lib/mock-store";
import { Button } from "@/components/ui/button";
import { AuthGate } from "@/components/auth/auth-gate";

export default function SupportPage() {
  const { deals, authState } = useMockStore();
  const [tickets, setTickets] = useState([
    {
      id: "sup_104",
      dealId: "deal_active_101",
      topic: "Проверка выплаты RUB",
      status: "Открыто",
      updatedAt: "28.05, 18:20",
    },
  ]);

  if (authState.user?.role !== "client") {
    return <AuthGate message="Для просмотра клиентской части включите режим “Клиент”." previewRole="client" />;
  }

  const createTicket = () => {
    setTickets((current) => [
      {
        id: `sup_${Date.now()}`,
        dealId: deals[0]?.id ?? "Без сделки",
        topic: "Новое обращение",
        status: "Открыто",
        updatedAt: "28.05, 19:00",
      },
      ...current,
    ]);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <section className="rounded-[24px] border border-[#E5EAF0] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.16em] text-sky-700">
              <Headphones size={15} />
              Помощь
            </div>
            <h1 className="mt-2 text-3xl font-black text-slate-950">Поддержка</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Обращения по сделкам и базовые ответы по обмену Rivant.
            </p>
          </div>
          <Button onClick={createTicket}>
            <Plus size={16} />
            Создать обращение
          </Button>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1fr_0.85fr]">
        <div className="overflow-hidden rounded-[24px] border border-[#E5EAF0] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <div className="border-b border-[#E5EAF0] p-4">
            <h2 className="text-xl font-black text-slate-950">Активные обращения</h2>
          </div>
          <div className="divide-y divide-[#E5EAF0]">
            {tickets.map((ticket) => (
              <div
                key={ticket.id}
                className="grid gap-3 px-4 py-3 transition hover:bg-sky-50/45 md:grid-cols-[1fr_1fr_0.7fr_0.7fr] md:items-center"
              >
                <div>
                  <div className="font-black text-slate-950">{ticket.topic}</div>
                  <div className="mt-1 text-xs font-bold text-slate-500">{ticket.id}</div>
                </div>
                <div className="text-sm font-bold text-slate-600">Сделка: {ticket.dealId}</div>
                <div className="text-sm font-black text-sky-700">{ticket.status}</div>
                <div className="text-sm text-slate-500">{ticket.updatedAt}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[24px] border border-[#E5EAF0] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <h2 className="text-xl font-black text-slate-950">Частые вопросы</h2>
          <div className="mt-4 space-y-3">
            {[
              [
                "Когда открывать спор?",
                "Если USDT отправлены, но RUB не поступили в срок, либо следующий шаг задерживается.",
              ],
              ["Что указать в обращении?", "ID сделки, сумму, способ оплаты и краткое описание проблемы."],
              [
                "Как привязать обращение к сделке?",
                "Создайте обращение из этого раздела или откройте поддержку со страницы сделки.",
              ],
            ].map(([question, answer]) => (
              <div key={question} className="rounded-2xl border border-[#E5EAF0] bg-[#F7F9FC] p-4">
                <div className="font-black text-slate-950">{question}</div>
                <p className="mt-2 text-sm leading-6 text-slate-500">{answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
