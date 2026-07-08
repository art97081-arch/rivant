"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { paymentMethods } from "@/lib/mock-data";
import { useMockStore } from "@/lib/mock-store";
import type { DealStatus, PaymentMethod, UsdtNetwork } from "@/lib/types";

const BETA_CLIENT_ID = "00000000-0000-0000-0000-000000000001";
const APP_MODE = process.env.NEXT_PUBLIC_APP_MODE ?? "mock";
const validNetworks = new Set<UsdtNetwork>(["TRC20", "ERC20", "BEP20"]);

type ApiDealResponse = {
  deal?: {
    id: string;
    status: DealStatus;
    usdtAmount: number;
    rubAmount: number;
    rate: number;
    network: UsdtNetwork;
    createdAt: string;
    updatedAt: string;
    expiresAt: string;
  };
  error?: string;
};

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

async function createBackendDeal({
  usdtAmount,
  network,
  paymentMethod,
  bank,
}: {
  usdtAmount: number;
  network: UsdtNetwork;
  paymentMethod: PaymentMethod;
  bank: string | null;
}) {
  const response = await fetch("/api/deals", {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({
      clientId: BETA_CLIENT_ID,
      usdtAmount,
      network,
      paymentDetails: {
        methodType: paymentMethod.type,
        bankName: bank?.trim() || paymentMethod.name,
        maskedRecipient: paymentMethod.name,
        metadata: {
          source: "start_exchange_v0",
          paymentMethodId: paymentMethod.id,
        },
      },
      metadata: {
        source: "start_exchange_v0",
      },
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as ApiDealResponse;
  if (!response.ok || !payload.deal?.id) {
    throw new Error(payload.error ?? `Backend deal API failed with status ${response.status}`);
  }

  return payload.deal;
}

export default function StartExchangePage() {
  const { createDeal, login } = useMockStore();
  const startedRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    try {
      const params = new URLSearchParams(window.location.search);
      const usdtAmount = readPositiveAmount(params.get("amount"));
      const network = readNetwork(params.get("network"));
      const bank = params.get("bank");
      const paymentMethod = readPaymentMethod(params.get("method"), bank);

      login("client");

      void createBackendDeal({ usdtAmount, network, paymentMethod, bank })
        .then((backendDeal) => {
          const deal = createDeal({
            id: backendDeal.id,
            usdtAmount: backendDeal.usdtAmount,
            rubAmount: backendDeal.rubAmount,
            rate: backendDeal.rate,
            network: backendDeal.network,
            paymentMethod,
            status: backendDeal.status,
            createdAt: backendDeal.createdAt,
            updatedAt: backendDeal.updatedAt,
            expiresAt: backendDeal.expiresAt,
          });

          if (!deal?.id) {
            throw new Error("Deal was not created");
          }

          window.location.replace(`/deal/${deal.id}`);
        })
        .catch((caughtError) => {
          console.warn("[Rivant beta] backend deal API unavailable", caughtError);

          if (APP_MODE !== "mock") {
            throw caughtError;
          }

          const deal = createDeal({ usdtAmount, network, paymentMethod });
          if (!deal?.id) {
            throw new Error("Deal was not created");
          }

          window.location.replace(`/deal/${deal.id}`);
        })
        .catch((caughtError) => {
          console.error("[Rivant preview] failed to start exchange route", caughtError);
          setError("Не удалось создать сделку. Вернитесь на главную и попробуйте снова.");
        });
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
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Создаем сделку и открываем Deal Room.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
