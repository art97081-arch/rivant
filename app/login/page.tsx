import Link from "next/link";
import { Send } from "lucide-react";

import { ClientOtpMethods } from "@/components/auth/client-otp-methods";
import { AuthSurface } from "@/components/auth/auth-surface";
import { getAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const features = getAuthV1ClientFeatures();
  const telegramEnabled = features.telegram.available;
  const emailEnabled = features.email.available;
  const phoneEnabled = features.phone.available;
  const otpEnabled = emailEnabled || phoneEnabled;
  const failed = telegramEnabled && (await searchParams).error === "telegram";
  const description =
    otpEnabled && telegramEnabled
      ? "Выберите Telegram, email или номер телефона. После первого фактора для каждого клиента обязателен TOTP и Supabase AAL2."
      : emailEnabled && phoneEnabled
        ? "Получите одноразовый код на email или телефон. После первого фактора обязателен TOTP и Supabase AAL2."
        : emailEnabled
          ? "Получите одноразовый код на email. После первого фактора для каждого клиента обязателен TOTP и Supabase AAL2."
          : phoneEnabled
            ? "Получите одноразовый SMS-код. После первого фактора для каждого клиента обязателен TOTP и Supabase AAL2."
            : telegramEnabled
              ? "Войдите через Telegram OIDC. После первого фактора для каждого клиента обязателен TOTP и Supabase AAL2."
              : "Клиентский вход временно недоступен. Доступ исполнителя и команды продолжает работать отдельно.";

  return (
    <AuthSurface
      eyebrow="Клиентский вход"
      title="Войти в Rivant"
      description={description}
      footer={
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/merchant/login" className="font-bold text-blue-700 hover:underline">
            Вход исполнителя
          </Link>
          <Link href="/control/login" className="font-bold text-slate-500 hover:text-slate-900">
            Admin / Support
          </Link>
        </div>
      }
    >
      {failed ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          Telegram не подтвердил вход. Повторите попытку — предыдущий state уже закрыт.
        </div>
      ) : null}
      {telegramEnabled ? (
        <a
          href="/api/auth/v1/telegram/start"
          className="inline-flex min-h-[52px] w-full items-center justify-center gap-3 rounded-2xl bg-[#1976D2] px-5 py-3.5 text-base font-black text-white shadow-[0_16px_34px_rgba(25,118,210,0.24)] transition hover:bg-[#1269BE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <Send size={19} /> Войти через Telegram
        </a>
      ) : null}
      {telegramEnabled && otpEnabled ? (
        <div className="my-5 flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
          <span className="h-px flex-1 bg-slate-200" /> или одноразовый код{" "}
          <span className="h-px flex-1 bg-slate-200" />
        </div>
      ) : null}
      {otpEnabled ? <ClientOtpMethods emailEnabled={emailEnabled} phoneEnabled={phoneEnabled} /> : null}
      {otpEnabled || telegramEnabled ? (
        <div className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500">
          Данные провайдера и формы не назначают роль. Клиентский доступ открывается только после TOTP.
        </div>
      ) : (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Ни один способ клиентского входа сейчас не включён.
        </div>
      )}
    </AuthSurface>
  );
}
