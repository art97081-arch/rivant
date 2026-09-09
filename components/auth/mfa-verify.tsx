"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { AuthField, AuthSurface } from "@/components/auth/auth-surface";
import { Button } from "@/components/ui/button";

export function MfaVerify({ zone }: { zone: "client" | "merchant" | "staff" }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const staff = zone === "staff";
  const client = zone === "client";

  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/v1/mfa/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; next?: string };
      if (!response.ok || !payload.next) throw new Error(payload.error || "Код не подтверждён.");
      router.push(payload.next);
      router.refresh();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Код не подтверждён.");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthSurface
      eyebrow="Второй фактор"
      title="Подтвердите TOTP"
      description="Откройте приложение-аутентификатор. Доступ появится только после установления Supabase AAL2."
      tone={staff ? "control" : client ? "client" : "merchant"}
    >
      <form className="grid gap-4" onSubmit={verify}>
        <AuthField
          label="Шестизначный код"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/gu, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          pattern="[0-9]{6}"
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
          disabled={pending || code.length !== 6}
          className={staff ? "bg-sky-400 text-slate-950 hover:bg-sky-300" : "bg-blue-600 text-white hover:bg-blue-500"}
        >
          {pending ? "Проверяем…" : "Подтвердить вход"}
        </Button>
      </form>
    </AuthSurface>
  );
}
