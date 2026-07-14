import type { DealEvent } from "@/lib/types";
import { formatTime } from "@/lib/utils";

const actorLabels: Record<DealEvent["actor"], string> = {
  client: "Клиент",
  trader: "Исполнитель",
  admin: "Поддержка",
  system: "Rivant",
};

export function EventLog({ events }: { events: DealEvent[] }) {
  return (
    <div className="space-y-3">
      {events.length === 0 ? (
        <div className="rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-4 text-sm text-slate-500">
          Событий пока нет.
        </div>
      ) : (
        events.map((event) => (
          <div
            key={event.id}
            className="grid grid-cols-[72px_1fr] gap-3 rounded-xl border border-[#E5EAF0] bg-[#F7F9FC] p-3"
          >
            <div>
              <div className="text-xs font-black text-sky-700">{formatTime(event.createdAt)}</div>
              <div className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                {actorLabels[event.actor]}
              </div>
            </div>
            <div>
              <div className="text-sm font-black text-slate-950">{humanTitle(event)}</div>
              <div className="mt-1 text-sm leading-5 text-slate-600">{humanDescription(event)}</div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function humanTitle(event: DealEvent) {
  if (event.type === "deal_created") return "Заявка создана";
  if (event.type === "rate_locked") return "Курс Rivant зафиксирован";
  if (event.type === "dispatch_started") return "Запущено распределение";
  if (event.type === "executor_assigned") return "Исполнитель назначен";
  if (event.type === "executor_accepted") return "Исполнитель принял заявку";
  if (event.type === "usdt_received") return "USDT получены";
  if (event.type === "rub_payout_started") return "RUB в выплате";
  if (event.type === "rub_sent") return "Исполнитель отправил RUB";
  if (event.type === "client_confirmation_requested") return "Ожидается подтверждение клиента";
  if (event.type === "deal_completed") return "Сделка завершена";
  if (event.type === "dispute_opened") return "Открыт спор";
  if (event.type === "deal_cancelled") return "Сделка отменена";
  if (event.type === "client_marked_usdt_sent") return "Клиент отметил USDT";
  if (event.type === "client_confirmed_rub_received") return "Клиент подтвердил RUB";
  if (event.type === "merchant_accepted") return "Исполнитель принял заявку";
  if (event.type === "merchant_marked_rub_sent") return "Исполнитель отправил RUB";
  if (event.type === "merchant_uploaded_proof") return "Чек загружен";
  if (event.type === "admin_status_changed") return "Admin manual override";
  if (event.type === "support_review_started") return "Проверка поддержки";
  if (event.type === "status_transition_blocked") return "Переход заблокирован";
  if (event.type === "status_changed" && event.description.includes("получение RUB")) return "Сделка завершена";
  if (event.type === "status_changed" && event.description.includes("ожидает перевод USDT")) {
    return "Ожидается перевод USDT";
  }
  if (event.type === "status_changed" && event.description.includes("RUB")) return "Статус выплаты обновлен";
  if (event.type === "status_changed" && event.description.includes("USDT")) return "USDT получены";
  if (event.type === "status_changed") return "Статус обновлен";
  return event.title;
}

function humanDescription(event: DealEvent) {
  return event.description
    .replace("Мерчант", "Исполнитель")
    .replace("Трейдер", "Исполнитель")
    .replace("трейдер", "исполнитель")
    .replace("Администратор вручную изменил статус сделки.", "Поддержка обновила статус сделки.");
}
