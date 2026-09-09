"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Copy, KeyRound } from "lucide-react";

import { AuthField, AuthSteps, AuthSurface } from "@/components/auth/auth-surface";
import { Button } from "@/components/ui/button";

type Enrollment = { qrCode: string; secret: string };

export function MfaSetup({ zone }: { zone: "client" | "merchant" | "staff" }) {
  const router = useRouter();
  const started = useRef(false);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const staff = zone === "staff";
  const client = zone === "client";

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const response = await fetch("/api/auth/v1/mfa/enroll", { method: "POST" });
        const payload = (await response.json().catch(() => ({}))) as Enrollment & { error?: string };
        const qrCode = typeof payload.qrCode === "string" ? payload.qrCode.trimEnd() : "";
        if (!response.ok || !qrCode || !payload.secret || !qrCode.startsWith("data:image/svg+xml")) {
          throw new Error(payload.error || "Не удалось подготовить TOTP.");
        }
        setEnrollment({ qrCode, secret: payload.secret });
      } catch (caughtError) {
        setError(caughtError instanceof Error ? caughtError.message : "Не удалось подготовить TOTP.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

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
      eyebrow="Обязательная защита"
      title="Настройка TOTP 2FA"
      description="Отсканируйте QR-код в приложении-аутентификаторе и подтвердите первый шестизначный код."
      tone={staff ? "control" : client ? "client" : "merchant"}
    >
      {!staff && !client ? <AuthSteps current={3} /> : null}
      {loading ? (
        <div className="rounded-xl bg-slate-50 px-4 py-6 text-sm font-semibold text-slate-500">
          Готовим защищённый фактор…
        </div>
      ) : null}
      {enrollment ? (
        <form className="grid gap-5" onSubmit={verify}>
          <div className="grid gap-5 sm:grid-cols-[220px_1fr] sm:items-center">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-3">
              <Image
                src={enrollment.qrCode}
                alt="QR-код для настройки TOTP"
                width={220}
                height={220}
                unoptimized
                className="h-auto w-full"
              />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-black text-slate-900">
                <KeyRound size={17} /> Ручной ключ
              </div>
              <code className="mt-3 block break-all rounded-xl bg-slate-100 px-3 py-3 text-xs font-bold text-slate-700">
                {enrollment.secret}
              </code>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(enrollment.secret)}
                className="mt-2 inline-flex items-center gap-2 text-xs font-black text-blue-700 hover:underline"
              >
                <Copy size={13} /> Скопировать ключ
              </button>
              <p className="mt-4 text-xs leading-5 text-slate-500">
                Supabase не выдаёт recovery codes. После активации добавьте резервный TOTP-фактор на отдельном
                устройстве.
              </p>
            </div>
          </div>
          <AuthField
            label="Код из приложения"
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
            className="bg-blue-600 text-white hover:bg-blue-500"
          >
            {pending ? "Проверяем…" : "Подтвердить и продолжить"}
          </Button>
        </form>
      ) : null}
      {!loading && !enrollment && error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {error}
        </div>
      ) : null}
    </AuthSurface>
  );
}
