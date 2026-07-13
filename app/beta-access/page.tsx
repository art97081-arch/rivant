import { ShieldCheck } from "lucide-react";

import { BetaAccessForm } from "./beta-access-form";

export default function BetaAccessPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#07111f] px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white p-7 shadow-[0_30px_90px_rgba(0,0,0,0.38)] sm:p-9">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#15BDEB]/15 text-sky-600">
          <ShieldCheck size={25} />
        </div>
        <p className="mt-6 text-xs font-black uppercase tracking-[0.34em] text-sky-600">Rivant closed beta</p>
        <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-950">Доступ по приглашению</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Введите код закрытой beta-версии. После проверки доступ сохранится на этом устройстве на 7 дней.
        </p>
        <BetaAccessForm />
      </section>
    </main>
  );
}
