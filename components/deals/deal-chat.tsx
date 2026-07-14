"use client";

import { useMemo, useState } from "react";
import { SendHorizontal } from "lucide-react";
import type { Deal } from "@/lib/types";
import { useMockStore } from "@/lib/mock-store";
import { cn, formatTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";
import { isExecutorVisible } from "@/lib/mock-deals";

type DealChatProps = {
  deal: Deal;
  compact?: boolean;
  surface?: "default" | "merchant";
};

export function DealChat({ deal, compact = false, surface = "default" }: DealChatProps) {
  const { chatMessages, sendDealChatMessage } = useMockStore();
  const { theme } = useTheme();
  const [text, setText] = useState("");
  const merchantDark = surface === "merchant" && theme === "dark";
  const executorIsVisible = surface === "merchant" || isExecutorVisible(deal.status);
  const messages = useMemo(
    () =>
      chatMessages
        .filter((message) => message.dealId === deal.id)
        .filter((message) => executorIsVisible || message.role !== "trader")
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [chatMessages, deal.id, executorIsVisible],
  );

  const submit = () => {
    if (!text.trim()) return;
    sendDealChatMessage(deal.id, surface === "merchant" ? executorName : "Клиент", text);
    setText("");
  };
  const executorName = `Исполнитель ${deal.assignedExecutor.code}`;

  return (
    <section
      className={cn(
        "flex min-h-0 flex-col border border-[#E3E7EE] bg-white shadow-[0_12px_34px_rgba(15,23,42,0.05)]",
        compact ? "h-full rounded-none border-0 shadow-none" : "h-[620px] rounded-[26px]",
      )}
    >
      <header className="border-b border-[#E5EAF0] p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#15BDEB]/30 bg-[#EAF9FE] text-sm font-black text-[#1797D8]">
            {executorIsVisible ? deal.assignedExecutor.code.slice(0, 1) : "R"}
          </div>
          <div className="min-w-0">
            <div className="truncate font-black text-slate-950">Чат сделки</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
              {executorIsVisible ? (
                <>
                  <span className={deal.assignedExecutor.isOnline ? "text-emerald-600" : "text-slate-400"}>
                    {deal.assignedExecutor.isOnline ? "на линии" : "не на линии"}
                  </span>
                  <span>{executorName}</span>
                </>
              ) : (
                <span className="text-sky-600">Системный канал Rivant</span>
              )}
              <span>Сделка {deal.id}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#F7F9FC] p-4">
        {messages.map((message) => (
          <div
            key={message.id}
            className={cn(
              "flex",
              message.role === "client" && "justify-end",
              message.role === "trader" && "justify-start",
              message.role === "system" && "justify-center",
            )}
          >
            <div
              className={cn(
                "max-w-[84%] break-words rounded-2xl px-3 py-2 text-sm shadow-sm",
                message.role === "client" && "bg-[#15BDEB] text-[#06111D]",
                message.role === "trader" && "border border-[#E5EAF0] bg-white text-slate-700",
                message.role === "system" &&
                  "max-w-full rounded-full border border-[#E5EAF0] bg-white px-3 py-1 text-xs font-bold text-slate-500 shadow-none",
              )}
            >
              {message.role !== "system" ? (
                <div
                  className={cn(
                    "mb-1 text-[11px] font-black",
                    message.role === "client" ? "text-sky-100" : "text-slate-500",
                  )}
                >
                  {message.role === "trader" ? executorName : message.authorName} · {formatTime(message.createdAt)}
                </div>
              ) : null}
              <div className="leading-5">{message.role === "system" ? `Система: ${message.text}` : message.text}</div>
            </div>
          </div>
        ))}
        {messages.length === 0 ? (
          <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 text-sm text-slate-500">
            Сообщений по сделке пока нет.
          </div>
        ) : null}
      </div>

      <footer className="border-t border-[#E5EAF0] p-3">
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submit();
            }}
            placeholder="Введите сообщение..."
            className="min-h-10 min-w-0 flex-1 rounded-xl border border-[#DDE5EE] bg-white px-3 text-sm font-bold text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-sky-300 focus:ring-4 focus:ring-sky-100"
            style={
              merchantDark
                ? {
                    borderColor: "rgba(148, 163, 184, 0.24)",
                    backgroundColor: "#081525",
                    color: "#eef6ff",
                  }
                : undefined
            }
          />
          <Button size="sm" onClick={submit} disabled={!text.trim()}>
            <SendHorizontal size={15} />
            Отправить
          </Button>
        </div>
      </footer>
    </section>
  );
}
