"use client";

import { useEffect, useState } from "react";
import { FileSearch, ShieldCheck } from "lucide-react";

import { AuthGate } from "@/components/auth/auth-gate";
import { ClientApiError, readClientAmlChecks } from "@/lib/client-ui-api";

const IS_EXPLICIT_MOCK_MODE = process.env.NEXT_PUBLIC_APP_MODE === "mock";

export default function AmlPage() {
  const [loading, setLoading] = useState(!IS_EXPLICIT_MOCK_MODE);
  const [accessDenied, setAccessDenied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (IS_EXPLICIT_MOCK_MODE) return;
    const controller = new AbortController();
    void readClientAmlChecks(controller.signal)
      .then(() => {
        setAccessDenied(false);
        setError("");
      })
      .catch((loadError) => {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        if (loadError instanceof ClientApiError && (loadError.status === 401 || loadError.status === 403)) {
          setAccessDenied(true);
        } else {
          setError("Не удалось проверить историю AML. Попробуйте позже.");
        }
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  if (accessDenied) {
    return <AuthGate message="AML доступен после входа через Client Auth v1." previewRole="client" />;
  }
  if (loading) {
    return <div className="grid min-h-[58vh] place-items-center text-sm font-bold text-slate-500">Загружаем AML…</div>;
  }

  return (
    <div className="mx-auto max-w-4xl" data-testid="client-aml-read-model">
      <section className="overflow-hidden rounded-[28px] border border-[#E1E8F0] bg-white shadow-[0_18px_55px_rgba(15,23,42,0.07)]">
        <div className="border-b border-[#E8EDF3] bg-[radial-gradient(circle_at_92%_0%,rgba(25,118,210,0.12),transparent_35%)] px-5 py-6 sm:px-8 sm:py-8">
          <div className="flex items-start gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#EAF4FD] text-[#1976D2]">
              <ShieldCheck size={23} />
            </span>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[#1976D2]">Client Security</p>
              <h1 className="mt-2 text-3xl font-black tracking-[-0.035em] text-[#0B1728]">AML-проверки</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
                Здесь будет храниться история реально выполненных проверок вашего аккаунта.
              </p>
            </div>
          </div>
        </div>

        <div className="grid min-h-80 place-items-center px-6 py-12 text-center">
          <div className="max-w-md">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-[22px] bg-slate-100 text-slate-500">
              <FileSearch size={28} />
            </span>
            <h2 className="mt-5 text-xl font-black text-[#0B1728]">История пока пуста</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">Проверки AML появятся здесь после их выполнения.</p>
            {error ? (
              <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700" role="alert">
                {error}
              </p>
            ) : null}
            {IS_EXPLICIT_MOCK_MODE ? (
              <span className="mt-4 inline-flex rounded-full bg-violet-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.12em] text-violet-700">
                Mock mode · без demo records
              </span>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
