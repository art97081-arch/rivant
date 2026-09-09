"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LockKeyhole, Mail, RefreshCw, Send, ShieldCheck, Smartphone, UserRound } from "lucide-react";

import { AuthGate } from "@/components/auth/auth-gate";
import { Button } from "@/components/ui/button";
import { ClientApiError, readClientAccount, type ClientAccountReadModel } from "@/lib/client-ui-api";
import { useMockStore } from "@/lib/mock-store";

const IS_EXPLICIT_MOCK_MODE = process.env.NEXT_PUBLIC_APP_MODE === "mock";

const providerLabel = {
  telegram: "Telegram",
  email: "Email",
  phone: "Телефон",
} as const;

const providerIcon = {
  telegram: Send,
  email: Mail,
  phone: Smartphone,
} as const;

export default function AccountPage() {
  const { authState } = useMockStore();

  if (IS_EXPLICIT_MOCK_MODE) {
    const mockAccount: ClientAccountReadModel = {
      displayName: authState.user?.name ?? "Демо-клиент",
      accountStatus: "active",
      profileStatus: "active",
      primaryAuthMethod: "email",
      authMethods: [],
      mfaEnabled: false,
      securityState: "action_required",
    };
    return <AccountView account={mockAccount} mock />;
  }

  return <RealAccountPage />;
}

function RealAccountPage() {
  const [account, setAccount] = useState<ClientAccountReadModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      setAccount(await readClientAccount(signal));
      setAccessDenied(false);
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") return;
      if (loadError instanceof ClientApiError && (loadError.status === 401 || loadError.status === 403)) {
        setAccessDenied(true);
      } else {
        setError("Не удалось загрузить данные аккаунта. Попробуйте позже.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (accessDenied) {
    return <AuthGate message="Аккаунт доступен после входа через Client Auth v1." previewRole="client" />;
  }
  if (loading) {
    return (
      <div className="grid min-h-[58vh] place-items-center text-sm font-bold text-slate-500">Загружаем аккаунт…</div>
    );
  }
  if (error || !account) {
    return (
      <div className="mx-auto grid min-h-[58vh] max-w-xl place-items-center text-center">
        <div>
          <p className="text-sm leading-6 text-red-700" role="alert">
            {error || "Данные аккаунта недоступны."}
          </p>
          <Button className="mt-4" variant="secondary" onClick={() => void load()}>
            <RefreshCw size={16} /> Повторить
          </Button>
        </div>
      </div>
    );
  }
  return <AccountView account={account} />;
}

function AccountView({ account, mock = false }: { account: ClientAccountReadModel; mock?: boolean }) {
  const router = useRouter();
  const securityCopy =
    account.securityState === "protected"
      ? { title: "Аккаунт защищён", text: "Для входа подтверждена двухфакторная защита.", tone: "green" }
      : account.securityState === "suspended"
        ? {
            title: "Доступ приостановлен",
            text: "Обратитесь в поддержку, чтобы проверить статус аккаунта.",
            tone: "red",
          }
        : { title: "Требуется проверка защиты", text: "Завершите обязательную настройку MFA.", tone: "amber" };

  return (
    <div className="mx-auto max-w-5xl space-y-5" data-testid="client-account-read-model">
      <section className="rounded-[28px] border border-[#E1E8F0] bg-white p-5 shadow-[0_18px_55px_rgba(15,23,42,0.07)] sm:p-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[#EAF4FD] text-[#1976D2]">
              <UserRound size={25} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-3xl font-black tracking-[-0.035em] text-[#0B1728]">
                  {account.displayName ?? "Имя профиля не указано"}
                </h1>
                {mock ? (
                  <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-violet-700">
                    Mock mode
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-slate-500">Client account · статус {account.accountStatus}</p>
            </div>
          </div>
          <Button onClick={() => router.push("/")}>Новый обмен</Button>
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="rounded-[26px] border border-[#E1E8F0] bg-white p-5 shadow-[0_14px_42px_rgba(15,23,42,0.055)] sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#EEF6FF] text-[#1976D2]">
              <KeyRound size={19} />
            </span>
            <div>
              <h2 className="font-black text-[#0B1728]">Способы входа</h2>
              <p className="mt-0.5 text-xs text-slate-500">Подключённые методы Client Auth v1.</p>
            </div>
          </div>

          <div className="mt-5 divide-y divide-[#E8EDF3]">
            {account.authMethods.length > 0 ? (
              account.authMethods.map((method) => {
                const Icon = providerIcon[method.provider];
                return (
                  <div
                    key={method.provider}
                    className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-600">
                        <Icon size={17} />
                      </span>
                      <div>
                        <div className="text-sm font-black text-[#0B1728]">{providerLabel[method.provider]}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {method.provider === account.primaryAuthMethod ? "Основной способ" : "Подключён"}
                        </div>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-black text-emerald-700">
                      Подключён
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="py-5 text-sm leading-6 text-slate-500">Подключённые способы входа пока не найдены.</p>
            )}
          </div>
        </div>

        <div
          className={`rounded-[26px] border p-5 shadow-[0_14px_42px_rgba(15,23,42,0.055)] sm:p-6 ${
            securityCopy.tone === "green"
              ? "border-emerald-100 bg-[#F5FCF9]"
              : securityCopy.tone === "red"
                ? "border-red-100 bg-red-50/60"
                : "border-amber-100 bg-amber-50/60"
          }`}
        >
          <span
            className={`grid h-11 w-11 place-items-center rounded-2xl ${
              securityCopy.tone === "green"
                ? "bg-emerald-100 text-emerald-700"
                : securityCopy.tone === "red"
                  ? "bg-red-100 text-red-700"
                  : "bg-amber-100 text-amber-700"
            }`}
          >
            {account.securityState === "protected" ? <ShieldCheck size={21} /> : <LockKeyhole size={21} />}
          </span>
          <h2 className="mt-5 text-xl font-black text-[#0B1728]">{securityCopy.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">{securityCopy.text}</p>
          <dl className="mt-5 grid gap-3 rounded-2xl bg-white/75 p-4 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">MFA</dt>
              <dd className="font-black text-[#0B1728]">{account.mfaEnabled ? "Включена" : "Не подтверждена"}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Состояние профиля</dt>
              <dd className="font-black text-[#0B1728]">{account.profileStatus}</dd>
            </div>
          </dl>
        </div>
      </section>

      <p className="px-1 text-xs leading-5 text-slate-400">
        В кабинете не показываются внутренние идентификаторы и служебные данные аккаунта.
      </p>
    </div>
  );
}
