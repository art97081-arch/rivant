"use client";

import { useRouter } from "next/navigation";

import { useMockStore } from "@/lib/mock-store";
import type { MockRole } from "@/lib/types";
import { Button } from "@/components/ui/button";

export function AuthGate({
  message,
  previewRole = "client",
  actionLabel,
}: {
  message: string;
  previewRole?: Extract<MockRole, "client" | "merchant">;
  actionLabel?: string;
}) {
  const router = useRouter();
  const { login } = useMockStore();
  const legacyUiMode = process.env.NEXT_PUBLIC_APP_MODE === "mock";
  const label =
    actionLabel ??
    (legacyUiMode ? (previewRole === "merchant" ? "Включить режим исполнителя" : "Включить режим клиента") : "Войти");

  return (
    <div className="mx-auto flex min-h-[58vh] max-w-xl items-center justify-center">
      <div className="w-full rounded-[24px] border border-[#E5EAF0] bg-white p-6 text-center shadow-[0_18px_50px_rgba(15,23,42,0.08)]">
        <div className="text-xs font-black uppercase tracking-[0.16em] text-sky-600">Rivant</div>
        <h2 className="mt-3 text-3xl font-black text-slate-950">Режим просмотра</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">{message}</p>
        <div className="mt-6 grid gap-2">
          <Button
            onClick={() =>
              legacyUiMode ? login(previewRole) : router.push(previewRole === "merchant" ? "/merchant/login" : "/login")
            }
          >
            {label}
          </Button>
        </div>
      </div>
    </div>
  );
}
