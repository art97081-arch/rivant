"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";

import { Button } from "@/components/ui/button";

export function BetaAccessForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const formData = new FormData(event.currentTarget);
    const code = String(formData.get("code") ?? "").trim();

    if (!code) {
      setError("Введите код доступа.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/beta-access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = (await response.json()) as { error?: string; next?: string };

      if (!response.ok) {
        setError(result.error ?? "Не удалось проверить код доступа.");
        return;
      }

      router.replace(result.next ?? "/");
      router.refresh();
    } catch {
      setError("Не удалось связаться с сервером. Попробуйте ещё раз.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="mt-8 grid gap-4" onSubmit={handleSubmit}>
      <input
        type="text"
        name="username"
        autoComplete="username"
        value="rivant-beta"
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
      <label className="grid gap-2 text-sm font-bold text-slate-700" htmlFor="beta-access-code">
        Код доступа
        <input
          id="beta-access-code"
          name="code"
          type="password"
          autoComplete="current-password"
          required
          maxLength={256}
          className="h-12 rounded-xl border border-slate-200 bg-white px-4 text-base text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-[#15BDEB] focus:ring-4 focus:ring-[#15BDEB]/15"
          placeholder="Введите beta-код"
          aria-describedby={error ? "beta-access-error" : undefined}
          aria-invalid={Boolean(error)}
        />
      </label>

      {error ? (
        <p
          id="beta-access-error"
          role="alert"
          className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {error}
        </p>
      ) : null}

      <Button type="submit" disabled={isSubmitting} className="w-full">
        <LockKeyhole size={17} />
        {isSubmitting ? "Проверяем…" : "Войти в закрытую beta"}
      </Button>
    </form>
  );
}
