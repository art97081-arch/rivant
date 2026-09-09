"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock3, RefreshCw, WalletCards } from "lucide-react";

import { AuthGate } from "@/components/auth/auth-gate";
import { Button } from "@/components/ui/button";
import { ClientApiError, readClientDeals, type ClientDealListItem } from "@/lib/client-ui-api";
import { useMockStore } from "@/lib/mock-store";
import type { DealLifecycleStatus } from "@/lib/types";
import { cn, formatDate, formatRub, formatUsdt } from "@/lib/utils";

const IS_EXPLICIT_MOCK_MODE = process.env.NEXT_PUBLIC_APP_MODE === "mock";
const TERMINAL_STATUSES = new Set<DealLifecycleStatus>(["completed", "cancelled", "expired"]);

const statusText: Record<DealLifecycleStatus, string> = {
  rate_locked: "Курс зафиксирован",
  waiting_for_usdt: "Ожидаем USDT",
  client_reported_usdt_sent: "Проверяем USDT",
  usdt_received: "USDT получены",
  dispatching_executor: "Назначаем исполнителя",
  executor_assigned: "Исполнитель назначен",
  executor_accepted: "Исполнитель принял",
  rub_payout_in_progress: "RUB переводятся",
  rub_sent: "Проверьте RUB",
  waiting_client_confirmation: "Проверьте RUB",
  usdt_release_pending: "Готовим выдачу USDT",
  support_review: "Проверка поддержки",
  dispute_opened: "Открыт спор",
  completed: "Завершена",
  cancelled: "Отменена",
  expired: "Истекла",
};

function publicId(id: string) {
  return `RVN-${id.replaceAll("-", "").slice(-10).toUpperCase()}`;
}

export default function OrdersPage() {
  const { deals: mockDeals } = useMockStore();
  const mockItems = useMemo<ClientDealListItem[]>(
    () =>
      mockDeals.map((deal) => ({
        id: deal.id,
        publicId: publicId(deal.id),
        status: deal.status,
        rubAmount: deal.rubAmount,
        usdtAmount: deal.usdtAmount,
        network: deal.network,
        createdAt: deal.createdAt,
        paymentMethod: {
          methodType: deal.paymentMethod.type,
          bankName: deal.paymentMethod.name,
          maskedRecipient: "Демо",
        },
      })),
    [mockDeals],
  );

  if (IS_EXPLICIT_MOCK_MODE) {
    return <OrdersView deals={mockItems} loading={false} onLoadMore={null} />;
  }
  return <RealOrdersPage />;
}

function RealOrdersPage() {
  const [deals, setDeals] = useState<ClientDealListItem[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);

  const load = useCallback(async (offset: number, append: boolean, signal?: AbortSignal) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    try {
      const result = await readClientDeals(offset, 20, signal);
      setDeals((current) => (append ? [...current, ...result.deals] : result.deals));
      setNextOffset(result.nextOffset);
      setAccessDenied(false);
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") return;
      if (loadError instanceof ClientApiError && (loadError.status === 401 || loadError.status === 403)) {
        setAccessDenied(true);
      } else {
        setError("Не удалось загрузить сделки. Обновите страницу или попробуйте позже.");
      }
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(0, false, controller.signal);
    return () => controller.abort();
  }, [load]);

  if (accessDenied) {
    return <AuthGate message="История сделок доступна после входа в Client Auth v1." previewRole="client" />;
  }

  return (
    <OrdersView
      deals={deals}
      loading={loading}
      error={error}
      loadingMore={loadingMore}
      onRetry={() => void load(0, false)}
      onLoadMore={nextOffset === null ? null : () => void load(nextOffset, true)}
    />
  );
}

function OrdersView({
  deals,
  loading,
  error = "",
  loadingMore = false,
  onRetry,
  onLoadMore,
}: {
  deals: ClientDealListItem[];
  loading: boolean;
  error?: string;
  loadingMore?: boolean;
  onRetry?: () => void;
  onLoadMore: (() => void) | null;
}) {
  const router = useRouter();
  const activeCount = deals.filter((deal) => !TERMINAL_STATUSES.has(deal.status)).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5" data-testid="client-orders-read-model">
      <section className="overflow-hidden rounded-[26px] border border-[#E1E8F0] bg-white shadow-[0_18px_55px_rgba(15,23,42,0.07)]">
        <div className="flex flex-col gap-4 border-b border-[#E8EDF3] px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-7">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[#1976D2]">Client Cabinet</p>
            <h1 className="mt-2 text-3xl font-black tracking-[-0.035em] text-[#0B1728]">Мои сделки</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Только заявки, связанные с вашим защищённым аккаунтом.
            </p>
          </div>
          <div className="inline-flex w-fit items-center gap-2 rounded-full bg-[#EEF6FF] px-4 py-2 text-sm font-black text-[#1768B5]">
            <Clock3 size={16} /> Активных: {activeCount}
          </div>
        </div>

        {loading ? (
          <div className="grid min-h-64 place-items-center px-6 text-sm font-bold text-slate-500">
            Загружаем сделки…
          </div>
        ) : error ? (
          <div className="grid min-h-64 place-items-center px-6 text-center">
            <div>
              <p className="max-w-md text-sm leading-6 text-red-700" role="alert">
                {error}
              </p>
              {onRetry ? (
                <Button className="mt-4" variant="secondary" onClick={onRetry}>
                  <RefreshCw size={16} /> Повторить
                </Button>
              ) : null}
            </div>
          </div>
        ) : deals.length === 0 ? (
          <div className="grid min-h-72 place-items-center px-6 py-10 text-center">
            <div className="max-w-md">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#EEF6FF] text-[#1976D2]">
                <WalletCards size={25} />
              </span>
              <h2 className="mt-5 text-xl font-black text-[#0B1728]">Сделок пока нет</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                После первого обмена заявка и её статус появятся здесь.
              </p>
              <Button className="mt-5" onClick={() => router.push("/")}>
                Начать обмен
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#E8EDF3]">
            {deals.map((deal) => (
              <article
                key={deal.id}
                className="grid gap-4 px-5 py-5 transition hover:bg-[#F8FBFF] sm:px-7 lg:grid-cols-[1.15fr_0.9fr_0.9fr_0.8fr_auto] lg:items-center"
              >
                <div className="min-w-0">
                  <div className="font-mono text-sm font-black tracking-[0.04em] text-[#0B1728]">{deal.publicId}</div>
                  <div className="mt-1 text-xs text-slate-500">{formatDate(deal.createdAt)}</div>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">Сумма</div>
                  <div className="mt-1 font-black text-[#0B1728]">{formatRub(deal.rubAmount)}</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-500">{formatUsdt(deal.usdtAmount)}</div>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">Получение</div>
                  <div className="mt-1 text-sm font-black text-[#0B1728]">{paymentMethodLabel(deal)}</div>
                  <div className="mt-0.5 text-xs font-bold text-slate-500">Сеть {deal.network}</div>
                </div>
                <div>
                  <span
                    className={cn(
                      "inline-flex rounded-full px-3 py-1.5 text-xs font-black",
                      deal.status === "completed" && "bg-emerald-50 text-emerald-700",
                      (deal.status === "cancelled" || deal.status === "expired") && "bg-slate-100 text-slate-600",
                      (deal.status === "support_review" || deal.status === "dispute_opened") &&
                        "bg-amber-50 text-amber-700",
                      !TERMINAL_STATUSES.has(deal.status) &&
                        deal.status !== "support_review" &&
                        deal.status !== "dispute_opened" &&
                        "bg-[#EEF6FF] text-[#1768B5]",
                    )}
                  >
                    {statusText[deal.status]}
                  </span>
                </div>
                <Button variant="secondary" onClick={() => router.push(`/deal/${deal.id}`)}>
                  Открыть сделку <ArrowRight size={16} />
                </Button>
              </article>
            ))}
          </div>
        )}

        {!loading && onLoadMore ? (
          <div className="border-t border-[#E8EDF3] p-5 text-center">
            <Button variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
              {loadingMore ? "Загружаем…" : "Показать ещё"}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function paymentMethodLabel(deal: ClientDealListItem) {
  if (!deal.paymentMethod) return "Не указано";
  const type =
    deal.paymentMethod.methodType === "sbp" ? "СБП" : deal.paymentMethod.methodType === "card" ? "Карта" : "Банк";
  return deal.paymentMethod.bankName ? `${type} · ${deal.paymentMethod.bankName}` : type;
}
