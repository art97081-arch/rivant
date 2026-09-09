"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AuthField, AuthSteps, AuthSurface } from "@/components/auth/auth-surface";
import { Button } from "@/components/ui/button";
import type { ClosedRole } from "@/lib/auth/auth-v1-contract";

const roleCopy: Record<ClosedRole, { eyebrow: string; title: string }> = {
  merchant: { eyebrow: "Закрытый onboarding", title: "Регистрация исполнителя" },
  support: { eyebrow: "Закрытый onboarding", title: "Регистрация поддержки" },
  admin: { eyebrow: "Закрытый onboarding", title: "Регистрация администратора" },
};

export function StaffRegister({ initialInvite = "" }: { initialInvite?: string }) {
  const router = useRouter();
  const [inviteToken, setInviteToken] = useState(initialInvite.slice(0, 43));
  const [inviteRole, setInviteRole] = useState<ClosedRole | null>(null);
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setInviteRole(null);
    if (!/^[A-Za-z0-9_-]{43}$/u.test(inviteToken)) return;
    const controller = new AbortController();
    setInspecting(true);
    setError("");
    void (async () => {
      try {
        const response = await fetch("/api/auth/v1/staff/invite", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ inviteToken }),
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => ({}))) as { error?: string; role?: ClosedRole };
        if (!response.ok || !payload.role) throw new Error(payload.error || "Приглашение недоступно.");
        setInviteRole(payload.role);
      } catch (caughtError) {
        if (!controller.signal.aborted) {
          setError(caughtError instanceof Error ? caughtError.message : "Приглашение недоступно.");
        }
      } finally {
        if (!controller.signal.aborted) setInspecting(false);
      }
    })();
    return () => controller.abort();
  }, [inviteToken]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending || !inviteRole) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/v1/staff/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteToken, login, password, confirmPassword }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; next?: string };
      if (!response.ok || !payload.next) throw new Error(payload.error || "Регистрация отклонена.");
      router.push(payload.next);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Регистрация отклонена.");
    } finally {
      setPending(false);
    }
  };

  const copy = inviteRole ? roleCopy[inviteRole] : { eyebrow: "Закрытый onboarding", title: "Проверка приглашения" };
  return (
    <AuthSurface
      eyebrow={copy.eyebrow}
      title={copy.title}
      description="Роль уже записана в приглашении и проверяется сервером. После пароля и обязательного TOTP аккаунт останется pending_activation до решения Admin."
      tone={inviteRole === "merchant" ? "merchant" : "control"}
      footer={
        <div className="flex flex-wrap gap-4">
          <Link href="/merchant/login" className="font-bold text-blue-600 hover:underline">
            Вход Merchant
          </Link>
          <Link href="/control/login" className="font-bold text-sky-500 hover:underline">
            Вход Admin / Support
          </Link>
        </div>
      }
    >
      <AuthSteps current={inviteRole ? 2 : 1} />
      <form className="grid gap-4" onSubmit={submit}>
        <AuthField
          label="Invite token"
          value={inviteToken}
          onChange={(event) => setInviteToken(event.target.value.trim())}
          autoComplete="off"
          required
          maxLength={43}
          hint={
            inspecting
              ? "Проверяем приглашение…"
              : inviteRole
                ? `Роль подтверждена сервером: ${inviteRole}. Изменить её в форме нельзя.`
                : "Raw token одноразовый; в базе хранится только SHA-256 hash."
          }
        />
        <AuthField
          label="Логин или email"
          value={login}
          onChange={(event) => setLogin(event.target.value)}
          autoComplete="username"
          required
          maxLength={254}
          disabled={!inviteRole}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <AuthField
            label="Пароль"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            disabled={!inviteRole}
          />
          <AuthField
            label="Повторите пароль"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            disabled={!inviteRole}
          />
        </div>
        {error ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}
        <Button type="submit" disabled={pending || inspecting || !inviteRole}>
          {pending ? "Создаём аккаунт…" : "Создать аккаунт и настроить TOTP"}
        </Button>
      </form>
    </AuthSurface>
  );
}
