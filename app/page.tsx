"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  CircleCheckBig,
  Clock3,
  FileText,
  Headphones,
  Shield,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { paymentMethods, rivantRate } from "@/lib/mock-data";
import { useMockStore } from "@/lib/mock-store";
import {
  ClientApiError,
  clientErrorMessage,
  createClientDeal,
  createGuestDeal,
  ensureGuestDealSession,
  readActiveGuestDeal,
  readClientAccessStatus,
  readGuestDealStatus,
  readPricingPreview,
  type ClientPricingPreview,
} from "@/lib/client-ui-api";
import { useAuthV1 } from "@/lib/auth/auth-v1-client";
import type { UsdtNetwork } from "@/lib/types";

const payoutOptions = [
  { id: "sbp", name: "СБП", speed: "Доступен" },
  { id: "tbank", name: "Т-Банк", speed: "Доступен" },
  { id: "alfabank", name: "Альфа-Банк", speed: "Доступен" },
  { id: "sberbank", name: "СберБанк", speed: "Доступен" },
  { id: "vtb", name: "ВТБ", speed: "Доступен" },
  { id: "raiffeisen", name: "Райффайзен", speed: "Доступен" },
  { id: "anybank", name: "Другой банк", speed: "Доступен" },
] as const;

type PayoutOptionId = (typeof payoutOptions)[number]["id"];

function PricingCountdownRing({ progress, className = "h-4 w-4" }: { progress: number; className?: string }) {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const normalizedProgress = Math.min(1, Math.max(0, progress));

  return (
    <svg
      className={`${className} shrink-0 -rotate-90`}
      viewBox="0 0 18 18"
      aria-hidden="true"
      data-testid="pricing-countdown-ring"
    >
      <circle cx="9" cy="9" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - normalizedProgress)}
        className="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
      />
    </svg>
  );
}

function BankLogo({ id, className = "" }: { id: PayoutOptionId; className?: string }) {
  if (id === "sbp") {
    return (
      <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="#FFFFFF" />
        <path d="M15.8 5.8 21 11l-5.2 3.05-5.2-3.05 5.2-5.2Z" fill="#5A58D6" />
        <path d="m21 11 5.25 3.05-5.25 3.1-5.2-3.1L21 11Z" fill="#26A967" />
        <path d="m21 17.15 5.25 3.05-5.25 5.2-5.2-5.2 5.2-3.05Z" fill="#F4A51C" />
        <path d="m15.8 20.2-5.2 5.2-5.2-5.2 5.2-3.05 5.2 3.05Z" fill="#E94D55" />
        <path d="m10.6 11 5.2 3.05-5.2 3.1-5.2-3.1L10.6 11Z" fill="#1B82D2" />
        <path d="m15.8 14.05 5.2 3.1-5.2 3.05-5.2-3.05 5.2-3.1Z" fill="#7C55B9" />
      </svg>
    );
  }

  if (id === "tbank") {
    return (
      <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="#FFDD2D" />
        <path
          d="M7.5 8.2h17v4.15c-1.2-.66-2.68-1.05-4.4-1.18v9.3c0 2.15-1.48 3.55-4.1 4.33-2.62-.78-4.1-2.18-4.1-4.33v-9.3c-1.72.13-3.2.52-4.4 1.18V8.2Z"
          fill="#111111"
        />
        <path d="M11.1 10.4h9.8v2h-3.7v8.1h-2.4v-8.1h-3.7v-2Z" fill="#FFDD2D" />
      </svg>
    );
  }

  if (id === "alfabank") {
    return (
      <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="#FFE9EA" />
        <path
          d="M16 6.2c-2.25 0-3.6 1.16-4.1 3.53L8.9 23h3.35l.72-3.55h6.05l.73 3.55h3.35l-3-13.27C19.58 7.36 18.25 6.2 16 6.2Zm-2.46 10.45 1.5-7.28c.14-.66.46-.97.96-.97s.82.31.96.97l1.5 7.28h-4.92Z"
          fill="#EF3124"
        />
        <path d="M9.3 25.1h13.4v1.7H9.3z" fill="#EF3124" />
      </svg>
    );
  }

  if (id === "sberbank") {
    return (
      <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="#EDFAF2" />
        <path
          d="M25.85 11.05A11 11 0 0 1 16 27 11 11 0 0 1 5.45 19.1l2.65-1.05A8.2 8.2 0 0 0 16 24.15a8.15 8.15 0 0 0 7.58-11.2l2.27-1.9Z"
          fill="#21A038"
        />
        <path d="M6.1 11.2A11 11 0 0 1 22.45 6.1l-2.3 1.93A8.2 8.2 0 0 0 8.55 13L6.1 11.2Z" fill="#21A038" />
        <path d="m8.4 14.1 6.2 4.65L25.2 9.9l1.85 2.18-12.33 10.3-8.05-6.03L8.4 14.1Z" fill="#21A038" />
      </svg>
    );
  }

  if (id === "vtb") {
    return (
      <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="#EDF5FF" />
        <path
          d="M8.2 9.2h17.1l-2.2 3.2H6l2.2-3.2Zm-2.9 4.7h16.8l-2.15 3.2H3.1l2.2-3.2Zm-2.85 4.75H19l-2.2 3.2H.25l2.2-3.2Z"
          fill="#009FDF"
        />
      </svg>
    );
  }

  if (id === "raiffeisen") {
    return (
      <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="9" fill="#FFE500" />
        <path
          d="m10.25 8.1 3.95 3.95-2.1 2.1-3.95-3.95-2.1 2.1-1.45-6.2 6.2 1.45-1.55 1.55Zm11.5 0-3.95 3.95 2.1 2.1 3.95-3.95 2.1 2.1 1.45-6.2-6.2 1.45 1.55 1.55ZM14.3 14.25l3.45 3.45-7.2 7.2-3.45-3.45 7.2-7.2Zm3.4 0 7.2 7.2-3.45 3.45-7.2-7.2 3.45-3.45Z"
          fill="#111111"
        />
      </svg>
    );
  }

  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="#EDF4FF" />
      <rect x="6.2" y="9" width="19.6" height="14" rx="2.8" fill="#FFFFFF" stroke="#6FA7E9" strokeWidth="1.4" />
      <path d="M6.8 13h18.4v3H6.8z" fill="#A9C9F1" />
      <rect x="9" y="18.5" width="6.2" height="1.7" rx=".85" fill="#4E91DD" />
    </svg>
  );
}

const workflowSteps = [
  { title: "Введите сумму", text: "Укажите выплату RUB", icon: FileText },
  { title: "Отправьте USDT", text: "На адрес Rivant", icon: Shield },
  { title: "Rivant назначит исполнителя", text: "Автоматически", icon: UserRound },
  { title: "Получите RUB", text: "На выбранный банк", icon: CircleCheckBig },
];

const trustItems = [
  {
    label: "Курс фиксируется",
    shortLabel: "Курс фиксируется",
    description: "Условия сохраняются для заявки",
    icon: Clock3,
  },
  {
    label: "Сделка под контролем",
    shortLabel: "Сделка под контролем",
    description: "Rivant сопровождает каждый этап",
    icon: ShieldCheck,
  },
  {
    label: "Поддержка доступна",
    shortLabel: "Поддержка доступна",
    description: "История сделки доступна поддержке",
    icon: Headphones,
  },
];

export default function HomePage() {
  const router = useRouter();
  const { authState, createDeal: createMockDeal, login } = useMockStore();
  const { user: authV1User, loading: authLoading } = useAuthV1();
  const [amount, setAmount] = useState("25000");
  const [network, setNetwork] = useState<UsdtNetwork>("TRC20");
  const [methodId, setMethodId] = useState("sbp");
  const [recipient, setRecipient] = useState("");
  const [telegramHandle, setTelegramHandle] = useState("");
  const [guestEnabled, setGuestEnabled] = useState<boolean | null>(null);
  const [legacyClientAccess, setLegacyClientAccess] = useState(false);
  const [clientAccessLoading, setClientAccessLoading] = useState(process.env.NEXT_PUBLIC_APP_MODE !== "mock");
  const [otherBanksExpanded, setOtherBanksExpanded] = useState(false);
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState("");
  const [pricingPreview, setPricingPreview] = useState<ClientPricingPreview | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingError, setPricingError] = useState("");
  const [pricingRefreshTick, setPricingRefreshTick] = useState(0);
  const [pricingSecondsRemaining, setPricingSecondsRemaining] = useState(0);
  const requestIdRef = useRef<string | null>(null);
  const pricingAmountRef = useRef<string | null>(null);
  const nextPricingRefreshAttemptRef = useRef(0);
  const rubAmount = Number(amount) || 0;
  const mobilePayoutOptions = otherBanksExpanded ? payoutOptions : payoutOptions.slice(0, 3);
  const isExplicitMockMode = process.env.NEXT_PUBLIC_APP_MODE === "mock";
  const hasRegisteredClient =
    (authV1User?.role === "client" && authV1User.status === "active") ||
    (isExplicitMockMode && authState.user?.role === "client") ||
    legacyClientAccess;
  const guestTelegramValid = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/u.test(telegramHandle.trim());
  const guestReady = hasRegisteredClient || (guestEnabled === true && guestTelegramValid);
  const canStartExchange =
    rubAmount >= 5000 &&
    recipient.trim().length > 0 &&
    guestReady &&
    pricingPreview !== null &&
    !createPending &&
    !authLoading &&
    !clientAccessLoading;
  const startButtonLabel = hasRegisteredClient ? "Начать обмен" : "Начать без регистрации";
  let disabledButtonLabel = "Войдите, чтобы продолжить";
  if (createPending) disabledButtonLabel = "Создаём заявку…";
  else if (authLoading || clientAccessLoading || guestEnabled === null) disabledButtonLabel = "Проверяем доступ…";
  else if (rubAmount < 5000) disabledButtonLabel = "Минимум 5 000 ₽";
  else if (pricingLoading) disabledButtonLabel = "Обновляем курс…";
  else if (pricingPreview === null) disabledButtonLabel = "Курс временно недоступен";
  else if (!recipient.trim()) disabledButtonLabel = "Укажите реквизиты";
  else if (!hasRegisteredClient && guestEnabled === true && !guestTelegramValid) {
    disabledButtonLabel = "Укажите Telegram";
  }

  const displayedRate = pricingPreview ? Number(pricingPreview.rate) : null;
  const displayedUsdt = pricingPreview ? Number(pricingPreview.usdtAmount) : null;
  const rateText =
    displayedRate === null
      ? pricingLoading
        ? "Обновляем курс…"
        : "Курс недоступен"
      : `1 USDT = ${displayedRate.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
  const sendAmountText =
    displayedUsdt === null
      ? pricingLoading
        ? "Считаем…"
        : "—"
      : `≈ ${displayedUsdt.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
  const pricingCountdown = `${String(Math.floor(pricingSecondsRemaining / 60)).padStart(2, "0")}:${String(
    pricingSecondsRemaining % 60,
  ).padStart(2, "0")}`;
  const pricingQuoteDurationSeconds = pricingPreview
    ? Math.max(
        1,
        Math.ceil((Date.parse(pricingPreview.quoteExpiresAt) - Date.parse(pricingPreview.quoteCreatedAt)) / 1000),
      )
    : 300;
  const pricingCountdownProgress = pricingPreview
    ? Math.min(1, Math.max(0, 1 - pricingSecondsRemaining / pricingQuoteDurationSeconds))
    : 0;
  const pricingStatus =
    isExplicitMockMode && pricingPreview
      ? `Демо · обновление через ${pricingCountdown}`
      : pricingError && pricingPreview
        ? "Обновление задерживается"
        : pricingLoading && pricingPreview
          ? "Обновляем…"
          : pricingPreview
            ? `Обновление через ${pricingCountdown}`
            : "Получаем курс";
  const pricingStatusShort =
    isExplicitMockMode && pricingPreview
      ? `Демо · ${pricingCountdown}`
      : pricingError && pricingPreview
        ? "Задержка обновления"
        : pricingLoading && pricingPreview
          ? "Обновляем…"
          : pricingPreview
            ? `Через ${pricingCountdown}`
            : "Получаем курс";

  useEffect(() => {
    if (!Number.isFinite(rubAmount) || rubAmount < 5000) {
      setPricingPreview(null);
      setPricingLoading(false);
      setPricingError("");
      return;
    }

    if (isExplicitMockMode) {
      setPricingPreview({
        rate: rivantRate.toFixed(8),
        usdtAmount: (rubAmount / rivantRate).toFixed(8),
        quoteCreatedAt: new Date().toISOString(),
        quoteExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      });
      setPricingLoading(false);
      setPricingError("");
      return;
    }

    const controller = new AbortController();
    const normalizedAmount = rubAmount.toFixed(2);
    const amountChanged = pricingAmountRef.current !== normalizedAmount;
    if (amountChanged) setPricingPreview(null);
    setPricingLoading(true);
    setPricingError("");
    const timer = window.setTimeout(() => {
      void readPricingPreview(normalizedAmount, controller.signal)
        .then((quote) => {
          if (!controller.signal.aborted) {
            pricingAmountRef.current = normalizedAmount;
            setPricingPreview(quote);
          }
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (amountChanged) setPricingPreview(null);
          setPricingError("Не удалось обновить курс. Попробуйте ещё раз.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setPricingLoading(false);
        });
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isExplicitMockMode, pricingRefreshTick, rubAmount]);

  useEffect(() => {
    const expiresAt = pricingPreview?.quoteExpiresAt;
    if (!expiresAt) {
      setPricingSecondsRemaining(0);
      return;
    }

    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
      setPricingSecondsRemaining(remaining);
      if (remaining === 0 && !pricingLoading && Date.now() >= nextPricingRefreshAttemptRef.current) {
        nextPricingRefreshAttemptRef.current = Date.now() + 15_000;
        setPricingRefreshTick((current) => current + 1);
      }
    };

    updateCountdown();
    const countdownTimer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(countdownTimer);
  }, [pricingLoading, pricingPreview?.quoteExpiresAt]);

  useEffect(() => {
    if (isExplicitMockMode || (authV1User?.role === "client" && authV1User.status === "active")) {
      setLegacyClientAccess(false);
      setClientAccessLoading(false);
      return;
    }
    let cancelled = false;
    void readClientAccessStatus().then((authenticated) => {
      if (!cancelled) {
        setLegacyClientAccess(authenticated);
        setClientAccessLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authV1User?.role, authV1User?.status, isExplicitMockMode]);

  useEffect(() => {
    if (authLoading || clientAccessLoading) return;
    if (isExplicitMockMode || hasRegisteredClient) {
      setGuestEnabled(false);
      return;
    }

    const controller = new AbortController();
    void readGuestDealStatus().then(async (enabled) => {
      if (controller.signal.aborted) return;
      if (!enabled) {
        setGuestEnabled(false);
        return;
      }
      try {
        await ensureGuestDealSession(controller.signal);
        if (controller.signal.aborted) return;
        setGuestEnabled(true);
        const active = await readActiveGuestDeal(controller.signal);
        if (active?.path && !controller.signal.aborted) router.replace(active.path);
      } catch (error) {
        if (!controller.signal.aborted) setGuestEnabled(false);
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          console.error("Guest deal recovery probe failed.");
        }
      }
    });
    return () => controller.abort();
  }, [authLoading, clientAccessLoading, hasRegisteredClient, isExplicitMockMode, router]);

  const invalidateCreateAttempt = () => {
    requestIdRef.current = null;
    setCreateError("");
  };

  const handleAmountChange = (value: string) => {
    invalidateCreateAttempt();
    setAmount(value);
  };

  const handleNetworkChange = (value: UsdtNetwork) => {
    invalidateCreateAttempt();
    setNetwork(value);
  };

  const handleMethodChange = (value: string) => {
    invalidateCreateAttempt();
    setMethodId(value);
  };

  const handleRecipientChange = (value: string) => {
    invalidateCreateAttempt();
    setRecipient(value);
  };

  const handleTelegramChange = (value: string) => {
    invalidateCreateAttempt();
    setTelegramHandle(value);
  };

  const handleCreateDeal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createPending) return;

    if (!Number.isFinite(rubAmount) || rubAmount < 5000) {
      setCreateError("Минимальная сумма обмена — 5 000 ₽.");
      return;
    }
    if (!pricingPreview) {
      setCreateError("Дождитесь актуального курса перед созданием заявки.");
      return;
    }
    if (!recipient.trim()) {
      setCreateError(methodId === "sbp" ? "Введите номер телефона для СБП." : "Введите реквизиты для выплаты.");
      return;
    }
    if (!hasRegisteredClient && guestEnabled === true && !guestTelegramValid) {
      setCreateError("Укажите Telegram в формате @username, чтобы поддержка могла связаться по активной сделке.");
      return;
    }
    if (!hasRegisteredClient && guestEnabled !== true && !isExplicitMockMode) {
      router.push("/login");
      return;
    }

    setCreatePending(true);
    setCreateError("");
    const selected = payoutOptions.find((item) => item.id === methodId) ?? payoutOptions[0];

    try {
      if (isExplicitMockMode) {
        login("client");
        const paymentMethod = paymentMethods.find((item) => item.id === methodId) ?? paymentMethods[0]!;
        const mockDeal = createMockDeal({
          usdtAmount: Number((rubAmount / rivantRate).toFixed(8)),
          rubAmount,
          network,
          paymentMethod,
        });
        router.push(`/deal/${mockDeal.id}`);
        return;
      }

      const requestId = requestIdRef.current ?? crypto.randomUUID();
      requestIdRef.current = requestId;
      const commonInput = {
        rubAmount: rubAmount.toFixed(2),
        network,
        requestId,
        paymentDetails: {
          methodType: methodId === "sbp" ? "sbp" : methodId === "anybank" ? "bank" : "card",
          bankName: selected.name,
          ...(methodId === "sbp" ? { recipientPhone: recipient.trim() } : { recipientAccount: recipient.trim() }),
        },
      } as const;
      const deal = hasRegisteredClient
        ? await createClientDeal(commonInput)
        : await createGuestDeal({ ...commonInput, telegramHandle: telegramHandle.trim() });
      router.push(`/deal/${deal.id}`);
    } catch (error) {
      if (error instanceof ClientApiError && error.status === 401 && hasRegisteredClient && !isExplicitMockMode) {
        router.push("/login");
        return;
      }
      setCreateError(clientErrorMessage(error, "Не удалось создать заявку. Попробуйте ещё раз."));
      if (error instanceof ClientApiError && error.status >= 400 && error.status < 500 && error.status !== 409) {
        requestIdRef.current = null;
      }
    } finally {
      setCreatePending(false);
    }
  };

  return (
    <div className="client-home-premium min-h-[calc(100svh-72px)] overflow-hidden bg-[#F6F8FB] text-[#0A1526]">
      <section className="client-home-mobile-experience relative pb-28">
        <div className="mobile-home-hero relative overflow-hidden px-4 pb-5 pt-3">
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <div className="absolute -right-16 -top-12 h-48 w-48 rounded-full bg-white/90 blur-[42px]" />
            <div className="absolute -left-28 bottom-0 h-64 w-64 rounded-full bg-[#D8F7F5] blur-[72px]" />
          </div>

          <div className="relative">
            <header className="mobile-client-hero">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E9F4FF] px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-[#1768B5]">
                <ShieldCheck size={12} /> Управляемый обмен
              </div>
              <h1 className="mt-2 text-[30px] font-black leading-[0.99] tracking-[-0.05em] text-[#071427]">
                Продайте USDT.
                <span className="mt-1 block text-[#1976D2]">Получите RUB.</span>
              </h1>
              <p className="mt-2 max-w-[340px] text-[13px] leading-[1.45] text-slate-600">
                Мы фиксируем курс, контролируем сделку и автоматически назначаем исполнителя.
              </p>
            </header>

            <form className="mt-3 grid min-w-0 gap-2" onSubmit={handleCreateDeal}>
              <section className="mobile-exchange-surface min-w-0 rounded-[20px] border border-white bg-white px-4 py-3 shadow-[0_14px_38px_rgba(26,55,91,0.09)]">
                <label htmlFor="mobile-exchange-amount" className="block text-[11px] font-black text-slate-500">
                  Вы получаете
                </label>
                <div className="mt-1.5 flex items-center gap-3">
                  <input
                    id="mobile-exchange-amount"
                    value={amount}
                    onChange={(event) => handleAmountChange(event.target.value)}
                    type="number"
                    inputMode="decimal"
                    min="5000"
                    step="0.01"
                    className="min-w-0 flex-1 bg-transparent text-[32px] font-black leading-none tracking-[-0.045em] text-[#071427] outline-none"
                  />
                  <span className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-[15px] bg-[#F3F6F9] px-3 text-sm font-black text-[#071427]">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-[#1976D2] text-[11px] text-white">
                      ₽
                    </span>
                    RUB
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
                  <span className="text-[11px] font-bold text-slate-500">Сеть</span>
                  <div className="flex rounded-xl bg-[#F1F4F8] p-1" aria-label="Выберите сеть USDT">
                    {["TRC20", "ERC20"].map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleNetworkChange(item as UsdtNetwork)}
                        aria-pressed={network === item}
                        className={`min-h-8 rounded-lg px-3 text-[11px] font-black transition ${
                          network === item
                            ? "bg-white text-[#1768B5] shadow-[0_2px_8px_rgba(15,42,75,0.10)]"
                            : "text-slate-400"
                        }`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-2 rounded-xl border border-[#CFE4F8] bg-[#EFF7FF] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[10px] font-black uppercase tracking-[0.08em] text-[#4F7EAB]">
                      Курс Rivant сейчас
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[9px] font-bold ${
                        pricingError && pricingPreview
                          ? "text-amber-700"
                          : isExplicitMockMode
                            ? "text-[#4F7EAB]"
                            : "text-[#168768]"
                      }`}
                    >
                      <PricingCountdownRing progress={pricingCountdownProgress} className="h-3.5 w-3.5" />
                      {pricingStatusShort}
                    </span>
                  </div>
                  <strong className="mt-1 block text-lg font-black tracking-[-0.03em] text-[#0A5EAB]">
                    {rateText}
                  </strong>
                  <div className="mt-2 flex items-center justify-between gap-3 border-t border-[#CFE4F8] pt-2">
                    <span className="text-[10px] font-bold text-[#6F91B1]">К отправке по расчёту</span>
                    <strong className="text-[13px] font-black text-[#102A43]">{sendAmountText}</strong>
                  </div>
                  <p className={`mt-0.5 text-[9px] font-semibold ${pricingError ? "text-red-600" : "text-[#6F91B1]"}`}>
                    {pricingError || "Курс и сумму зафиксируем при создании заявки."}
                  </p>
                </div>
              </section>

              <fieldset className="min-w-0">
                <legend className="text-[14px] font-black text-[#101C2C]">Как получить RUB?</legend>
                <div id="mobile-other-banks" className="mt-2 grid min-w-0 grid-cols-3 gap-1.5">
                  {mobilePayoutOptions.map((method) => {
                    const active = methodId === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => handleMethodChange(method.id)}
                        aria-pressed={active}
                        className={`mobile-payment-option relative min-h-[70px] min-w-0 rounded-[16px] border p-2 text-left transition ${
                          active
                            ? "border-[#5AA7EC] bg-[#F1F8FF] shadow-[0_7px_18px_rgba(30,112,191,0.10)]"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <BankLogo
                          id={method.id}
                          className="h-7 w-7 shrink-0 drop-shadow-[0_3px_6px_rgba(15,42,75,0.08)]"
                        />
                        {active ? (
                          <span className="absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-full bg-[#1976D2] text-white">
                            <Check size={10} strokeWidth={3} />
                          </span>
                        ) : null}
                        <strong className="mt-1 block truncate text-[11px] font-black text-[#101C2C]">
                          {method.name}
                        </strong>
                        <span className="mt-0.5 block text-[10px] font-bold text-slate-400">{method.speed}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setOtherBanksExpanded((current) => !current)}
                  className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-200 bg-white text-[11px] font-black text-[#1768B5]"
                  aria-expanded={otherBanksExpanded}
                  aria-controls="mobile-other-banks"
                >
                  {otherBanksExpanded ? "Скрыть другие банки" : "Другие банки"}
                </button>
                <span className="sr-only" aria-live="polite">
                  {otherBanksExpanded ? "Показаны все доступные банки" : "Дополнительные банки скрыты"}
                </span>
              </fieldset>

              <label className="grid gap-1.5 text-[11px] font-black text-slate-500" htmlFor="mobile-payout-recipient">
                {methodId === "sbp" ? "Телефон для выплаты по СБП" : "Реквизиты для выплаты"}
                <input
                  id="mobile-payout-recipient"
                  value={recipient}
                  onChange={(event) => handleRecipientChange(event.target.value)}
                  type={methodId === "sbp" ? "tel" : "text"}
                  autoComplete={methodId === "sbp" ? "tel" : "off"}
                  maxLength={300}
                  placeholder={methodId === "sbp" ? "+7 900 000-00-00" : "Номер карты или счёта"}
                  className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900 outline-none transition focus:border-[#5AA7EC] focus:ring-4 focus:ring-[#5AA7EC]/10"
                />
              </label>

              {!hasRegisteredClient && guestEnabled === true ? (
                <label className="grid gap-1.5 text-[11px] font-black text-slate-500" htmlFor="mobile-guest-telegram">
                  Telegram для связи по сделке
                  <input
                    id="mobile-guest-telegram"
                    value={telegramHandle}
                    onChange={(event) => handleTelegramChange(event.target.value)}
                    type="text"
                    autoComplete="off"
                    maxLength={33}
                    placeholder="@username"
                    aria-describedby="mobile-guest-telegram-help"
                    className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900 outline-none transition focus:border-[#5AA7EC] focus:ring-4 focus:ring-[#5AA7EC]/10"
                  />
                  <span id="mobile-guest-telegram-help" className="font-medium leading-4 text-slate-400">
                    Нужен поддержке, если потребуется связаться во время активной сделки.
                  </span>
                </label>
              ) : null}

              {!hasRegisteredClient && guestEnabled === false && !isExplicitMockMode ? (
                <p className="rounded-xl bg-[#EEF6FF] px-3 py-2 text-[11px] font-bold text-[#1768B5]">
                  Для запуска сделки сейчас нужно{" "}
                  <Link href="/login" className="underline">
                    войти или зарегистрироваться
                  </Link>
                  .
                </p>
              ) : null}

              <div
                className={`mobile-create-actions grid gap-2 ${
                  canStartExchange || createPending || createError ? "is-docked" : ""
                }`}
              >
                {canStartExchange ? (
                  <button
                    type="submit"
                    className="inline-flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#1976D2] px-5 text-base font-black text-white shadow-[0_14px_30px_rgba(25,118,210,0.24)] transition active:scale-[0.98]"
                  >
                    {createPending ? "Создаём заявку…" : startButtonLabel}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex min-h-[52px] w-full cursor-not-allowed items-center justify-center rounded-[16px] bg-slate-200 px-5 font-black text-slate-400"
                  >
                    {disabledButtonLabel}
                  </button>
                )}
                {createError ? (
                  <p className="rounded-xl bg-red-50 px-3 py-2 text-[11px] font-bold text-red-700" role="alert">
                    {createError}
                  </p>
                ) : null}
                <div className="flex items-center justify-center gap-1.5 text-[12px] font-black text-[#18936E]">
                  <ShieldCheck size={15} /> Под защитой Rivant
                </div>
              </div>
            </form>

            <div className="mobile-trust-panel mt-3 grid grid-cols-3 gap-1 rounded-[18px] border border-white bg-white/85 p-2 shadow-[0_10px_28px_rgba(15,23,42,0.06)] backdrop-blur">
              {trustItems.map((item) => (
                <div
                  key={item.label}
                  className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-white/70 px-1 py-1.5 text-center"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EDF6FF] text-[#1976D2]">
                    <item.icon size={14} />
                  </span>
                  <span className="text-[8.5px] font-bold leading-[1.15] text-slate-600">{item.shortLabel}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mobile-home-details space-y-7 bg-[#FAFBFD] px-4 py-7">
          <section className="rounded-[20px] bg-gradient-to-br from-[#EFFBF7] to-[#F7FCFA] p-4 shadow-[inset_0_0_0_1px_rgba(55,178,137,0.08)]">
            <strong className="inline-flex items-center gap-2 text-sm text-[#102238]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#47C89A]" /> Поддержка Rivant доступна
            </strong>
            <p className="mt-2 text-[11px] leading-5 text-[#309777]">
              Сделка остаётся под контролем, а её история доступна службе поддержки.
            </p>
          </section>

          <section>
            <h2 className="text-[15px] font-black text-[#101C2C]">Как это работает</h2>
            <div className="mt-4 grid grid-cols-4 gap-1.5">
              {workflowSteps.map((step, index) => (
                <div key={step.title} className="min-w-0 text-center">
                  <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#EEF6FF] text-[#1976D2]">
                    <step.icon size={21} />
                  </span>
                  <span className="mx-auto mt-1.5 grid h-4 w-4 place-items-center rounded-full bg-[#1976D2] text-[8px] font-black text-white">
                    {index + 1}
                  </span>
                  <strong className="mt-1.5 block text-[10px] leading-[1.25] text-[#101C2C]">{step.title}</strong>
                  <span className="mt-1 block text-[9px] leading-[1.3] text-slate-400">{step.text}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-[20px] bg-gradient-to-br from-[#F7F5FF] to-[#EDF4FF] p-4">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-black text-[#101C2C]">Проверьте кошелёк перед переводом</h2>
                <p className="mt-1 text-[11px] leading-4 text-slate-500">
                  Убедитесь, что кошелёк не связан с рисковыми операциями.
                </p>
                {hasRegisteredClient ? (
                  <Link
                    href="/aml"
                    className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-white px-4 text-xs font-black text-[#1976D2] shadow-sm"
                  >
                    Проверить AML
                  </Link>
                ) : (
                  <span className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-white px-4 text-xs font-black text-slate-400 shadow-sm">
                    AML после регистрации
                  </span>
                )}
              </div>
              <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[20px] bg-gradient-to-br from-[#67AEF4] to-[#164AB7] text-white shadow-[0_12px_28px_rgba(42,94,187,0.24)]">
                <Shield size={30} />
              </span>
            </div>
          </section>

          <section className="rounded-[20px] border border-slate-100 bg-white p-4 shadow-[0_10px_28px_rgba(15,23,42,0.05)]">
            <h2 className="inline-flex items-center gap-2 text-sm font-black text-[#101C2C]">
              <Headphones size={17} className="text-[#1976D2]" /> Поддержка доступна
            </h2>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              Если потребуется помощь, история сделки останется доступна службе поддержки.
            </p>
          </section>

          <section>
            <h2 className="text-[15px] font-black text-[#101C2C]">Частые вопросы</h2>
            <div className="mt-3 overflow-hidden rounded-[18px] border border-slate-100 bg-white px-4 shadow-sm">
              <details className="border-b border-slate-100 py-4">
                <summary className="cursor-pointer text-xs font-bold text-slate-700">Как проходит обмен?</summary>
                <p className="pt-2 text-[11px] leading-4 text-slate-500">
                  Создайте заявку, отправьте USDT и дождитесь выплаты на выбранный банк.
                </p>
              </details>
              <details className="py-4">
                <summary className="cursor-pointer text-xs font-bold text-slate-700">Какие комиссии?</summary>
                <p className="pt-2 text-[11px] leading-4 text-slate-500">
                  Курс и итоговая сумма USDT фиксируются backend и показываются в Deal Room.
                </p>
              </details>
            </div>
          </section>
        </div>
      </section>

      <div className="client-home-desktop-experience">
        <section className="client-home-hero relative overflow-hidden px-6 py-6 lg:px-8">
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <div className="absolute left-[-14%] top-[-30%] h-[620px] w-[620px] rounded-full bg-[#DCEEFF] opacity-45 blur-[110px]" />
            <div className="absolute bottom-[-42%] right-[-8%] h-[560px] w-[560px] rounded-full bg-[#DDF8F4] opacity-40 blur-[120px]" />
            <div className="client-home-token client-home-token-usdt" aria-hidden="true">
              <span>₮</span>
            </div>
            <div className="client-home-token client-home-token-rub" aria-hidden="true">
              <span>₽</span>
            </div>
            <div className="client-home-token client-home-token-ghost" aria-hidden="true">
              <span>₮</span>
            </div>
          </div>

          <div className="relative mx-auto grid w-full min-w-0 max-w-[1280px] items-center gap-8 lg:grid-cols-[0.78fr_1.22fr] lg:gap-10 xl:gap-16">
            <div className="client-simplified-enter mx-auto min-w-0 max-w-[470px] text-center lg:mx-0 lg:self-start lg:pt-12 lg:text-left">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#CFE2F7] bg-white/80 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.16em] text-[#186FC3] shadow-sm backdrop-blur">
                <ShieldCheck size={14} />
                Управляемый обмен
              </div>
              <h1 className="mt-5 text-5xl font-black leading-[0.98] tracking-[-0.055em] text-[#071427] lg:text-[54px] xl:text-[62px]">
                Продайте USDT.
                <span className="mt-1 block text-[#1A72C7]">Получите RUB.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-[430px] text-base leading-7 text-slate-600 lg:mx-0">
                Rivant фиксирует курс, назначает исполнителя и контролирует выплату.
              </p>

              <div className="desktop-hero-benefits mt-8 grid grid-cols-3 gap-2.5 text-left">
                {trustItems.map((item) => (
                  <div
                    key={item.label}
                    className="min-w-0 rounded-[18px] border border-white/80 bg-white/70 p-3 backdrop-blur"
                  >
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#EAF4FD] text-[#1976D2]">
                      <item.icon size={17} />
                    </span>
                    <strong className="mt-2 block text-[11px] leading-4 text-[#102238]">{item.label}</strong>
                  </div>
                ))}
              </div>
            </div>

            <form
              className="client-exchange-card relative mx-auto w-full min-w-0 max-w-[700px] rounded-[32px] border border-white/80 bg-white/95 p-6 shadow-[0_30px_90px_rgba(25,54,91,0.14),0_2px_10px_rgba(25,54,91,0.04)] backdrop-blur"
              onSubmit={handleCreateDeal}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#1A72C7]">Обмен USDT → RUB</p>
                  <h2 className="mt-1 text-xl font-black tracking-[-0.025em] text-[#0A1526]">Рассчитайте выплату</h2>
                </div>
                <div className="client-rate-timer flex shrink-0 items-center gap-1.5 rounded-full bg-[#EEF6FF] px-2.5 py-1.5 text-xs font-black text-[#1768B5]">
                  <ShieldCheck size={14} />
                  Курс онлайн
                </div>
              </div>

              <div className="mt-5 rounded-[20px] bg-[#F3F6F9] px-5 py-4">
                <label htmlFor="exchange-amount" className="block text-xs font-bold text-slate-500">
                  Вы получаете
                </label>
                <div className="mt-1 flex items-center gap-3">
                  <input
                    id="exchange-amount"
                    value={amount}
                    onChange={(event) => handleAmountChange(event.target.value)}
                    type="number"
                    inputMode="decimal"
                    min="5000"
                    step="0.01"
                    className="min-w-0 flex-1 bg-transparent text-[42px] font-black leading-none tracking-[-0.045em] text-[#071427] outline-none"
                  />
                  <span className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[14px] bg-white px-3 text-sm font-black text-[#071427] shadow-sm">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-[#1976D2] text-xs text-white">
                      ₽
                    </span>
                    RUB
                  </span>
                </div>
              </div>

              <div className="mt-4 rounded-[18px] border border-[#CFE4F8] bg-[#EFF7FF] px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[11px] font-black uppercase tracking-[0.09em] text-[#4F7EAB]">
                    Курс Rivant сейчас
                  </div>
                  <div
                    className={`inline-flex items-center gap-1.5 text-[10px] font-bold ${
                      pricingError && pricingPreview
                        ? "text-amber-700"
                        : isExplicitMockMode
                          ? "text-[#4F7EAB]"
                          : "text-[#168768]"
                    }`}
                  >
                    <PricingCountdownRing progress={pricingCountdownProgress} />
                    {pricingStatus}
                  </div>
                </div>
                <div className="mt-1 text-[26px] font-black tracking-[-0.04em] text-[#0A5EAB]">{rateText}</div>
                <div className="mt-2 flex items-center justify-between gap-4 border-t border-[#CFE4F8] pt-2.5">
                  <span className="text-[11px] font-bold text-[#6F91B1]">К отправке по текущему расчёту</span>
                  <strong className="text-base font-black text-[#102A43]">{sendAmountText}</strong>
                </div>
                <div className={`mt-0.5 text-[10px] font-semibold ${pricingError ? "text-red-600" : "text-[#6F91B1]"}`}>
                  {pricingError || "Курс и сумму зафиксируем при создании заявки."}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-[auto_1fr] items-center gap-3">
                <span className="text-xs font-bold text-slate-500">Сеть USDT</span>
                <div className="ml-auto flex rounded-xl bg-[#F3F6F9] p-1" aria-label="Выберите сеть USDT">
                  {["TRC20", "ERC20"].map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handleNetworkChange(item as UsdtNetwork)}
                      aria-pressed={network === item}
                      className={`min-h-8 rounded-lg px-3 text-xs font-black transition duration-200 ${
                        network === item
                          ? "bg-white text-[#1768B5] shadow-[0_2px_8px_rgba(15,42,75,0.10)]"
                          : "text-slate-400 hover:text-slate-700"
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <fieldset className="mt-4">
                <legend className="text-xs font-bold text-slate-500">Способ получения RUB</legend>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {payoutOptions.map((method) => {
                    const active = methodId === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => handleMethodChange(method.id)}
                        aria-pressed={active}
                        className={`client-payment-card min-h-[82px] min-w-0 rounded-[16px] border p-3 text-left transition duration-200 ${
                          active
                            ? "border-[#80BCEB] bg-[#F0F7FF] shadow-[0_8px_20px_rgba(30,112,191,0.10)]"
                            : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm"
                        }`}
                      >
                        <span className="flex items-center justify-between gap-1">
                          <BankLogo
                            id={method.id}
                            className="h-8 w-8 shrink-0 drop-shadow-[0_4px_8px_rgba(15,42,75,0.10)]"
                          />
                          {active ? (
                            <span className="grid h-4 w-4 place-items-center rounded-full bg-[#1A72C7] text-white">
                              <Check size={10} strokeWidth={3} />
                            </span>
                          ) : null}
                        </span>
                        <strong className="mt-2 block truncate text-xs font-black text-[#101C2C]">{method.name}</strong>
                        <span className="mt-0.5 block truncate text-[10px] font-bold text-slate-400">
                          {method.speed}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <label className="mt-4 grid gap-2 text-xs font-bold text-slate-500" htmlFor="desktop-payout-recipient">
                {methodId === "sbp" ? "Телефон для выплаты по СБП" : "Реквизиты для выплаты"}
                <input
                  id="desktop-payout-recipient"
                  value={recipient}
                  onChange={(event) => handleRecipientChange(event.target.value)}
                  type={methodId === "sbp" ? "tel" : "text"}
                  autoComplete={methodId === "sbp" ? "tel" : "off"}
                  maxLength={300}
                  placeholder={methodId === "sbp" ? "+7 900 000-00-00" : "Номер карты или счёта"}
                  className="min-h-12 rounded-[14px] border border-slate-200 bg-white px-4 text-sm font-bold text-slate-900 outline-none transition focus:border-[#80BCEB] focus:ring-4 focus:ring-[#80BCEB]/10"
                />
              </label>

              {!hasRegisteredClient && guestEnabled === true ? (
                <label className="mt-4 grid gap-2 text-xs font-bold text-slate-500" htmlFor="desktop-guest-telegram">
                  Telegram для связи по сделке
                  <input
                    id="desktop-guest-telegram"
                    value={telegramHandle}
                    onChange={(event) => handleTelegramChange(event.target.value)}
                    type="text"
                    autoComplete="off"
                    maxLength={33}
                    placeholder="@username"
                    aria-describedby="desktop-guest-telegram-help"
                    className="min-h-12 rounded-[14px] border border-slate-200 bg-white px-4 text-sm font-bold text-slate-900 outline-none transition focus:border-[#80BCEB] focus:ring-4 focus:ring-[#80BCEB]/10"
                  />
                  <span id="desktop-guest-telegram-help" className="font-medium leading-5 text-slate-400">
                    Сохраним его зашифрованно и используем только для связи по активной сделке.
                  </span>
                </label>
              ) : null}

              {!hasRegisteredClient && guestEnabled === false && !isExplicitMockMode ? (
                <p className="mt-4 rounded-xl bg-[#EEF6FF] px-4 py-3 text-sm font-bold text-[#1768B5]">
                  Для запуска сделки сейчас нужно{" "}
                  <Link href="/login" className="underline">
                    войти или зарегистрироваться
                  </Link>
                  .
                </p>
              ) : null}

              <div className="mt-4 flex items-center justify-between gap-3 text-xs font-bold text-slate-400">
                <span>Исполнитель назначается автоматически</span>
                <span className="inline-flex items-center gap-1 text-[#438069]">
                  <ShieldCheck size={14} /> Под защитой Rivant
                </span>
              </div>

              {canStartExchange ? (
                <button
                  type="submit"
                  className="mt-4 inline-flex min-h-[54px] w-full items-center justify-center rounded-[16px] bg-[#1976D2] px-5 text-base font-black text-white shadow-[0_14px_30px_rgba(25,118,210,0.24)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#1269BE] hover:shadow-[0_18px_36px_rgba(25,118,210,0.28)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1976D2]"
                >
                  {createPending ? "Создаём заявку…" : startButtonLabel}
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="mt-4 inline-flex min-h-[54px] w-full cursor-not-allowed items-center justify-center rounded-[16px] bg-slate-200 px-5 text-base font-black text-slate-400"
                >
                  {disabledButtonLabel}
                </button>
              )}
              {createError ? (
                <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700" role="alert">
                  {createError}
                </p>
              ) : null}
            </form>
          </div>
        </section>

        <section className="desktop-home-continuation border-t border-[#E5EBF2] bg-white/90 px-6 py-8 lg:px-8 lg:py-10">
          <div className="mx-auto grid max-w-[1280px] gap-4 lg:grid-cols-[1.45fr_0.75fr]">
            <section className="rounded-[26px] border border-slate-200/80 bg-white p-6 shadow-[0_16px_44px_rgba(15,23,42,0.06)]">
              <h2 className="text-lg font-black tracking-[-0.02em] text-[#101C2C]">Как это работает</h2>
              <div className="mt-6 grid grid-cols-4 gap-3">
                {workflowSteps.map((step, index) => (
                  <div key={step.title} className="relative min-w-0 text-center">
                    <span className="mx-auto grid h-14 w-14 place-items-center rounded-[18px] bg-[#EEF6FF] text-[#1976D2]">
                      <step.icon size={24} />
                    </span>
                    <span className="mx-auto mt-2 grid h-5 w-5 place-items-center rounded-full bg-[#1976D2] text-[9px] font-black text-white">
                      {index + 1}
                    </span>
                    <strong className="mt-2 block text-xs leading-4 text-[#101C2C]">{step.title}</strong>
                    <span className="mt-1 block text-[11px] leading-4 text-slate-400">{step.text}</span>
                    {index < workflowSteps.length - 1 ? (
                      <ArrowRight
                        size={17}
                        className="absolute -right-4 top-5 hidden text-[#A8B7C9] xl:block"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                ))}
              </div>
            </section>

            <section className="relative overflow-hidden rounded-[26px] border border-[#DDE6FF] bg-gradient-to-br from-[#F8F7FF] to-[#EDF4FF] p-6 shadow-[0_16px_44px_rgba(31,65,138,0.07)]">
              <div className="relative z-10 max-w-[260px]">
                <h2 className="text-lg font-black tracking-[-0.02em] text-[#101C2C]">
                  Проверьте кошелёк перед переводом
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Убедитесь, что кошелёк не связан с рисковыми операциями.
                </p>
                {hasRegisteredClient ? (
                  <Link
                    href="/aml"
                    className="mt-5 inline-flex min-h-11 items-center rounded-[14px] bg-white px-5 text-sm font-black text-[#1976D2] shadow-[0_8px_20px_rgba(31,65,138,0.10)] transition hover:-translate-y-0.5"
                  >
                    Проверить AML
                  </Link>
                ) : (
                  <span className="mt-5 inline-flex min-h-11 items-center rounded-[14px] bg-white px-5 text-sm font-black text-slate-400 shadow-[0_8px_20px_rgba(31,65,138,0.10)]">
                    AML после регистрации
                  </span>
                )}
              </div>
              <span className="absolute -bottom-8 -right-6 grid h-36 w-36 place-items-center rounded-[42px] bg-gradient-to-br from-[#67AEF4] to-[#164AB7] text-white opacity-90 shadow-[0_22px_44px_rgba(42,94,187,0.24)]">
                <Shield size={54} />
              </span>
            </section>
          </div>

          <div className="mx-auto mt-5 grid max-w-[1280px] grid-cols-3 border-t border-slate-200/80 pt-5">
            {trustItems.map((item) => (
              <div key={item.label} className="flex min-w-0 items-center justify-center gap-3 px-4 text-left">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#EDF6FF] text-[#1976D2]">
                  <item.icon size={17} />
                </span>
                <span className="min-w-0">
                  <strong className="block text-sm text-[#102238]">{item.label}</strong>
                  <span className="mt-0.5 block truncate text-xs text-slate-500">{item.description}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
