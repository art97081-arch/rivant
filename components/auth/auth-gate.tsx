"use client";

import { useMockStore } from "@/lib/mock-store";
import { Button } from "@/components/ui/button";

export function AuthGate({ message }: { message: string }) {
  const { login } = useMockStore();

  return (
    <div className="mx-auto flex min-h-[58vh] max-w-xl items-center justify-center">
      <div className="w-full rounded-[24px] border border-[#E5EAF0] bg-white p-6 text-center shadow-[0_18px_50px_rgba(15,23,42,0.08)]">
        <div className="text-xs font-black uppercase tracking-[0.16em] text-sky-600">Rivant</div>
        <h2 className="mt-3 text-3xl font-black text-slate-950">Вход требуется</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">{message}</p>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <Button onClick={() => login()}>Войти</Button>
          <Button variant="secondary" onClick={() => login()}>
            Создать аккаунт
          </Button>
        </div>
      </div>
    </div>
  );
}
