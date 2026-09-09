import Link from "next/link";
import { Clock3, ShieldCheck } from "lucide-react";

import { AuthSteps, AuthSurface } from "@/components/auth/auth-surface";

export default function MerchantPendingActivationPage() {
  return (
    <AuthSurface
      eyebrow="Заявка принята"
      title="Ожидайте активацию"
      description="Пароль и TOTP подтверждены. Администратор проверит заявку и отдельно откроет доступ к кабинету исполнителя."
      tone="merchant"
      footer={
        <Link href="/merchant/login" className="font-bold text-blue-700 hover:underline">
          Вернуться ко входу
        </Link>
      }
    >
      <AuthSteps current={4} />
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
        <div className="flex items-center gap-3 text-base font-black">
          <Clock3 size={20} /> Статус: pending_activation
        </div>
        <p className="mt-2 text-sm leading-6 text-amber-800">
          До активации Merchant API отвечает forbidden/inactive. Это ожидаемое состояние, а не ошибка регистрации.
        </p>
      </div>
      <div className="mt-4 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800">
        <ShieldCheck size={19} /> Двухфакторная защита подтверждена
      </div>
    </AuthSurface>
  );
}
