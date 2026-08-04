"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { paymentMethods } from "@/lib/mock-data";
import { useMockStore } from "@/lib/mock-store";
import type { PaymentMethod, UsdtNetwork } from "@/lib/types";

const IS_EXPLICIT_MOCK_MODE = process.env.NEXT_PUBLIC_APP_MODE === "mock";
const validNetworks = new Set<UsdtNetwork>(["TRC20", "ERC20", "BEP20"]);

function readPositiveAmount(rawAmount: string | null) {
  const parsed = Number(rawAmount);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1000;
}

function normalize(value: string | null) {
  return value?.trim().toLowerCase() ?? "";
}

function readNetwork(rawNetwork: string | null): UsdtNetwork {
  const normalized = rawNetwork?.trim().toUpperCase();
  return normalized && validNetworks.has(normalized as UsdtNetwork) ? (normalized as UsdtNetwork) : "TRC20";
}

function readPaymentMethod(rawMethod: string | null, rawBank: string | null): PaymentMethod {
  const method = normalize(rawMethod);
  const bank = normalize(rawBank);

  return (
    paymentMethods.find((item) => item.id.toLowerCase() === method) ??
    paymentMethods.find((item) => item.name.toLowerCase() === method) ??
    paymentMethods.find((item) => item.id.toLowerCase() === bank) ??
    paymentMethods.find((item) => item.name.toLowerCase() === bank) ??
    paymentMethods[0]!
  );
}

export default function StartExchangePage() {
  const { createDeal, login } = useMockStore();
  const startedRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    // The legacy route is kept exclusively for the explicit local mock preview.
    // Beta/backend creation always starts on Home so it cannot fall back to localStorage.
    if (!IS_EXPLICIT_MOCK_MODE) {
      window.location.replace("/");
      return;
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const usdtAmount = readPositiveAmount(params.get("amount"));
      const network = readNetwork(params.get("network"));
      const bank = params.get("bank");
      const paymentMethod = readPaymentMethod(params.get("method"), bank);

      login("client");
      const deal = createDeal({ usdtAmount, network, paymentMethod });
      window.location.replace(`/deal/${deal.id}`);
    } catch (caughtError) {
      console.error("[Rivant preview] failed to start exchange route", caughtError);
      setError("Не удалось создать сделку. Вернитесь на главную и попробуйте снова.");
    }
  }, [createDeal, login]);

  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-[720px] flex-col items-center justify-center px-6 py-16 text-center">
      <div className="rounded-2xl border border-[#dbe3ec] bg-white p-6 shadow-sm">
        {error ? (
          <>
            <h1 className="text-xl font-black text-slate-950">Не удалось создать заявку</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">{error}</p>
            <Link
              href="/"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#15BDEB] px-4 py-2.5 text-sm font-bold text-[#06111D] shadow-[0_14px_30px_rgba(21,189,235,0.28)] transition hover:bg-[#42d5f6]"
            >
              Вернуться на главную
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-xl font-black text-slate-950">Создаем заявку...</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">Создаем сделку и открываем Deal Room.</p>
          </>
        )}
      </div>
    </main>
  );
}
