"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Mail } from "lucide-react";

import { AuthField } from "@/components/auth/auth-surface";
import { Button } from "@/components/ui/button";

export function ClientEmailOtp() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const requestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/v1/client/email/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Не удалось отправить код.");
      setCodeSent(true);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Не удалось отправить код.");
    } finally {
      setPending(false);
    }
  };

  const verifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/v1/client/email/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; next?: string };
      if (!response.ok || !payload.next) throw new Error(payload.error || "Код не подтверждён.");
      router.push(payload.next);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Код не подтверждён.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form className="grid gap-4" onSubmit={codeSent ? verifyCode : requestCode}>
      <AuthField
        label="Email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        autoComplete="email"
        required
        disabled={codeSent}
        maxLength={254}
      />
      {codeSent ? (
        <AuthField
          label="Код из письма"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/gu, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          pattern="[0-9]{6}"
          hint="После Email OTP Rivant обязательно попросит настроить или подтвердить TOTP."
        />
      ) : null}
      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      <Button type="submit" disabled={pending || (codeSent && code.length !== 6)}>
        <Mail size={17} /> {pending ? "Проверяем…" : codeSent ? "Подтвердить код" : "Получить код"}
      </Button>
      {codeSent ? (
        <button
          type="button"
          className="text-xs font-black text-blue-700 hover:underline"
          onClick={() => {
            setCodeSent(false);
            setCode("");
            setError("");
          }}
        >
          Указать другой email
        </button>
      ) : null}
    </form>
  );
}
