"use client";

import { Plus } from "lucide-react";
import { useMockStore } from "@/lib/mock-store";
import { formatRub } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const merchantId = "trader_1";

export default function MerchantAdsPage() {
  const { merchantAds, updateMerchantAd, createMerchantAd } = useMockStore();
  const ads = merchantAds.filter((ad) => ad.merchantId === merchantId);

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-black text-white">Объявления</h2>
            <p className="mt-1 text-sm text-muted">Настраивайте курс, лимиты, резерв и видимость в выдаче.</p>
          </div>
          <Button onClick={createMerchantAd}>
            <Plus size={17} />
            Создать объявление
          </Button>
        </div>
      </Card>
      <div className="grid gap-4">
        {ads.map((ad) => (
          <Card key={ad.id} className="p-5">
            <div className="grid gap-4 xl:grid-cols-[1fr_1fr_auto] xl:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xl font-black text-white">USDT → RUB</h3>
                  <span
                    className={
                      ad.status === "active"
                        ? "rounded-full bg-emerald-400/10 px-2 py-1 text-xs font-black text-emerald-200"
                        : "rounded-full bg-zinc-400/10 px-2 py-1 text-xs font-black text-zinc-300"
                    }
                  >
                    {ad.status === "active" ? "активно" : "пауза"}
                  </span>
                </div>
                <div className="mt-2 text-sm text-muted">
                  Позиция #{ad.marketplacePosition} · {ad.requestsCount} заявок · конверсия {ad.conversionRate}%
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {ad.paymentMethods.map((method) => (
                    <span
                      key={method.id}
                      className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-bold text-slate-200"
                    >
                      {method.name}
                    </span>
                  ))}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Edit
                  label="Курс"
                  value={String(ad.rate)}
                  onChange={(value) => updateMerchantAd(ad.id, { rate: Number(value) || ad.rate })}
                />
                <Edit
                  label="Мин. лимит RUB"
                  value={String(ad.minLimitRub)}
                  onChange={(value) => updateMerchantAd(ad.id, { minLimitRub: Number(value) || ad.minLimitRub })}
                />
                <Edit
                  label="Макс. лимит RUB"
                  value={String(ad.maxLimitRub)}
                  onChange={(value) => updateMerchantAd(ad.id, { maxLimitRub: Number(value) || ad.maxLimitRub })}
                />
              </div>
              <div className="space-y-2 xl:w-48">
                <div className="rounded-xl border border-line bg-white/[0.035] p-3 text-sm">
                  <span className="text-muted">Резерв</span>
                  <div className="font-black text-white">{formatRub(ad.reserveRub)}</div>
                </div>
                <Button
                  className="w-full"
                  variant={ad.status === "active" ? "secondary" : "primary"}
                  onClick={() => updateMerchantAd(ad.id, { status: ad.status === "active" ? "paused" : "active" })}
                >
                  {ad.status === "active" ? "Поставить на паузу" : "Включить"}
                </Button>
              </div>
            </div>
          </Card>
        ))}
        {ads.length === 0 ? (
          <Card className="p-5 text-sm text-muted">
            Объявлений пока нет. Создайте первое объявление, чтобы задать лимиты и резерв.
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function Edit({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="text-xs font-black uppercase tracking-[0.12em] text-muted">{label}</span>
      <input
        defaultValue={value}
        onBlur={(event) => onChange(event.target.value)}
        className="mt-2 h-11 w-full rounded-xl border border-line bg-[#08111f] px-3 text-sm font-bold text-white outline-none focus:border-brand-400"
      />
    </label>
  );
}
