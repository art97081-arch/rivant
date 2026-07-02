"use client";

import { X } from "lucide-react";
import { useMockStore } from "@/lib/mock-store";
import { Button } from "@/components/ui/button";

type AuthModalProps = {
  open: boolean;
  message?: string;
  onClose: () => void;
  onAuthenticated?: () => void;
};

export function AuthModal({
  open,
  message = "Для продолжения обмена включите режим “Клиент”.",
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const { login } = useMockStore();

  if (!open) return null;

  const continueFlow = () => {
    login("client");
    onClose();
    onAuthenticated?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-[24px] border border-[#E5EAF0] bg-white p-5 shadow-[0_28px_90px_rgba(15,23,42,0.22)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-black uppercase tracking-[0.16em] text-sky-600">Rivant</div>
            <h2 className="mt-2 text-2xl font-black text-slate-950">Режим просмотра</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>
        <p className="mt-4 text-sm leading-6 text-slate-600">{message}</p>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <Button onClick={continueFlow}>Включить режим клиента</Button>
          <Button variant="secondary" onClick={continueFlow}>
            Продолжить preview
          </Button>
        </div>
      </div>
    </div>
  );
}
