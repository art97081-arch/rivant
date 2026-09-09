"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AuthField, AuthSurface } from "@/components/auth/auth-surface";
import { Button } from "@/components/ui/button";

export function CredentialLoginForm({ zone }: { zone: "merchant" | "staff" }) {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const staff = zone === "staff";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/v1/password/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ login, password, zone }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; next?: string };
      if (!response.ok) throw new Error(payload.error || "Вход отклонён.");
      if (payload.next === "verify_mfa") {
        router.push(staff ? "/control/verify-2fa" : "/merchant/verify-2fa");
      } else if (payload.next) {
        router.push(payload.next);
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Вход отклонён.");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthSurface
      eyebrow={staff ? "Control Center" : "Кабинет исполнителя"}
      title={staff ? "Admin / Support" : "Вход исполнителя"}
      description={
        staff
          ? "Пароль подтверждает первый фактор. Доступ к Control Center откроется только после обязательного TOTP."
          : "Используйте логин или email, заданный при регистрации. После пароля Rivant обязательно запросит TOTP."
      }
      tone={staff ? "control" : "merchant"}
      footer={
        staff ? (
          <Link href="/login" className="font-bold text-sky-300 hover:underline">
            Вернуться к клиентскому входу
          </Link>
        ) : (
          <div className="flex flex-wrap gap-4">
            <Link href="/staff/register" className="font-bold text-blue-700 hover:underline">
              Регистрация по приглашению
            </Link>
            <Link href="/login" className="font-bold text-slate-500 hover:text-slate-900">
              Клиентский вход
            </Link>
          </div>
        )
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        <AuthField
          label="Логин или email"
          value={login}
          onChange={(event) => setLogin(event.target.value)}
          autoComplete="username"
          required
          maxLength={254}
        />
        <AuthField
          label="Пароль"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
          maxLength={128}
        />
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            {error}
          </div>
        ) : null}
        <Button
          type="submit"
          disabled={pending}
          className={staff ? "bg-sky-400 text-slate-950 hover:bg-sky-300" : "bg-blue-600 text-white hover:bg-blue-500"}
        >
          {pending ? "Проверяем…" : "Продолжить с 2FA"}
        </Button>
      </form>
    </AuthSurface>
  );
}
