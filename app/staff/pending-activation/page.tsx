import Link from "next/link";
import { Clock3, ShieldCheck } from "lucide-react";

import { AuthSteps, AuthSurface } from "@/components/auth/auth-surface";

export default function StaffPendingActivationPage() {
  return (
    <AuthSurface
      eyebrow="Заявка принята"
      title="Ожидайте активацию"
      description="Пароль и TOTP подтверждены. Active Admin с AAL2 должен отдельно открыть доступ к назначенной зоне."
      tone="control"
      footer={
        <Link href="/control/login" className="font-bold text-sky-300 hover:underline">
          Вернуться ко входу
        </Link>
      }
    >
      <AuthSteps current={4} />
      <div className="rounded-2xl border border-amber-300/30 bg-amber-300/10 p-5 text-amber-100">
        <div className="flex items-center gap-3 text-base font-black">
          <Clock3 size={20} /> Статус: pending_activation
        </div>
        <p className="mt-2 text-sm leading-6 text-amber-100/70">
          До активации защищённые API возвращают forbidden. Роль нельзя изменить через профиль или повторную форму.
        </p>
      </div>
      <div className="mt-4 flex items-center gap-3 rounded-2xl border border-emerald-300/30 bg-emerald-300/10 p-4 text-sm font-bold text-emerald-200">
        <ShieldCheck size={19} /> Supabase AAL2 подтверждён
      </div>
    </AuthSurface>
  );
}
