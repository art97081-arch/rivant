"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Headphones } from "lucide-react";

import { AuthGate } from "@/components/auth/auth-gate";
import { Button } from "@/components/ui/button";
import { ClientApiError, readClientDeals, type ClientDealListItem } from "@/lib/client-ui-api";
import { useMockStore } from "@/lib/mock-store";

const IS_EXPLICIT_MOCK_MODE = process.env.NEXT_PUBLIC_APP_MODE === "mock";

export default function SupportPage() {
  const router = useRouter();
  const { deals: mockDeals } = useMockStore();
  const mockItems = useMemo<ClientDealListItem[]>(
    () =>
      mockDeals.slice(0, 5).map((deal) => ({
        id: deal.id,
        publicId: deal.id,
        status: deal.status,
        rubAmount: deal.rubAmount,
        usdtAmount: deal.usdtAmount,
        network: deal.network,
        createdAt: deal.createdAt,
        paymentMethod: null,
      })),
    [mockDeals],
  );
  const [deals, setDeals] = useState<ClientDealListItem[]>(IS_EXPLICIT_MOCK_MODE ? mockItems : []);
  const [loading, setLoading] = useState(!IS_EXPLICIT_MOCK_MODE);
  const [accessDenied, setAccessDenied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (IS_EXPLICIT_MOCK_MODE) {
      setDeals(mockItems);
      return;
    }
    const controller = new AbortController();
    void readClientDeals(0, 5, controller.signal)
      .then((result) => setDeals(result.deals))
      .catch((loadError) => {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        if (loadError instanceof ClientApiError && (loadError.status === 401 || loadError.status === 403)) {
          setAccessDenied(true);
        } else {
          setError("Не удалось загрузить сделки для обращения.");
        }
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [mockItems]);

  if (accessDenied) {
    return <AuthGate message="Поддержка доступна после входа в клиентский аккаунт." previewRole="client" />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <section className="rounded-[26px] border border-[#E1E8F0] bg-white p-5 shadow-[0_18px_55px_rgba(15,23,42,0.07)] sm:p-7">
        <div className="flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#EAF4FD] text-[#1976D2]">
            <Headphones size={23} />
          </span>
          <div>
            <h1 className="text-3xl font-black tracking-[-0.035em] text-[#0B1728]">Поддержка</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
              Новое обращение создаётся из Deal Room — так оно сразу связывается с нужной сделкой и её событиями.
            </p>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-[26px] border border-[#E1E8F0] bg-white shadow-[0_14px_42px_rgba(15,23,42,0.055)]">
        <div className="border-b border-[#E8EDF3] px-5 py-4 sm:px-6">
          <h2 className="font-black text-[#0B1728]">Выберите сделку</h2>
        </div>
        {loading ? (
          <div className="p-6 text-sm font-bold text-slate-500">Загружаем сделки…</div>
        ) : error ? (
          <p className="p-6 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : deals.length === 0 ? (
          <div className="p-6 text-sm leading-6 text-slate-500">
            Сделок пока нет. После создания обмена поддержка будет доступна из его Deal Room.
          </div>
        ) : (
          <div className="divide-y divide-[#E8EDF3]">
            {deals.map((deal) => (
              <div
                key={deal.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div>
                  <div className="font-mono text-sm font-black text-[#0B1728]">{deal.publicId}</div>
                  <div className="mt-1 text-xs text-slate-500">Сеть {deal.network}</div>
                </div>
                <Button variant="secondary" onClick={() => router.push(`/deal/${deal.id}`)}>
                  Открыть Deal Room <ArrowRight size={16} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
