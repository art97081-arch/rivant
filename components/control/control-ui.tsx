"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { AlertTriangle, ArrowLeft, Clock3, RefreshCw, ShieldAlert, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ControlCenterApiError, controlCenterErrorMessage } from "@/lib/control-center-api";
import type { DealLifecycleStatus, DealSupportCaseStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export const controlStatusLabels: Record<DealLifecycleStatus, string> = {
  waiting_for_usdt: "Ожидается USDT",
  client_reported_usdt_sent: "Проверить USDT",
  usdt_received: "Назначить исполнителя",
  executor_assigned: "Исполнитель назначен",
  executor_accepted: "Исполнитель принял",
  rub_payout_in_progress: "Выплата RUB",
  rub_sent: "Ожидается клиент",
  usdt_release_pending: "Готовится выдача USDT",
  support_review: "Проверка поддержки",
  completed: "Завершена",
  cancelled: "Отменена",
  expired: "Истекла",
  rate_locked: "Курс зафиксирован",
  dispatching_executor: "Назначение исполнителя",
  waiting_client_confirmation: "Ожидается клиент",
  dispute_opened: "Проверка поддержки",
};

export const supportReasonLabels = {
  payment_delayed: "Платёж задерживается",
  partial_payment: "Пришла не вся сумма",
  payment_not_found: "Платёж не найден",
  wrong_amount: "Сумма не совпадает",
  other: "Другая проблема",
};

export const supportCaseStatusLabels: Record<DealSupportCaseStatus, string> = {
  open: "Открыто",
  in_review: "На рассмотрении",
  resolved: "Решено",
  rejected: "Отклонено",
};

export const releaseBlockingLabels: Record<string, string> = {
  wrong_status: "Сделка ещё не перешла к выдаче USDT",
  client_not_confirmed: "Клиент не подтвердил получение RUB",
  merchant_not_assigned: "Исполнитель не назначен",
  merchant_not_accepted: "Исполнитель не принял заявку",
  payout_plan_missing: "План выплаты отсутствует",
  payout_plan_not_fully_sent: "План выплаты не завершён",
  support_case_open: "Обращение поддержки остаётся открытым",
  canonical_payout_missing: "Каноническая сумма выплаты отсутствует",
  invalid_release_amount: "Каноническая сумма выплаты некорректна",
  merchant_wallet_missing: "Подтверждённый кошелёк исполнителя отсутствует",
  merchant_wallet_network_mismatch: "Сеть кошелька исполнителя не совпадает с сетью сделки",
  merchant_wallet_not_verified: "Кошелёк исполнителя неактивен или не подтверждён",
  already_released: "USDT уже выданы",
};

function safeHttpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function SafeExternalLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  const safeHref = safeHttpsUrl(href);
  if (!safeHref) return null;
  return (
    <a href={safeHref} target="_blank" rel="noreferrer noopener" className={className}>
      {children}
    </a>
  );
}

export function formatRub(value: string | number | null | undefined) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${amount.toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ₽` : "—";
}

export function formatUsdt(value: string | number | null | undefined) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `${amount.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 8 })} USDT`
    : "—";
}

export function formatControlDate(value: string | null | undefined, seconds = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  }).format(new Date(value));
}

export function publicDealId(id: string) {
  return `RVN-${id.replaceAll("-", "").slice(-10).toUpperCase()}`;
}

export function formatDuration(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "—";
  const normalized = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  const rest = normalized % 60;
  return hours > 0
    ? `${hours}ч ${String(minutes).padStart(2, "0")}м`
    : `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export function ControlPage({
  eyebrow,
  title,
  description,
  backHref,
  action,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  backHref?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="control-page mx-auto max-w-[1520px] space-y-4 pb-28 lg:pb-6">
      <header className="control-enter flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {backHref ? (
            <Link
              href={backHref}
              className="mb-2 inline-flex items-center gap-1 text-[11px] font-black text-slate-500 hover:text-blue-600"
            >
              <ArrowLeft size={13} /> Назад
            </Link>
          ) : null}
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#1C63E7]">{eyebrow}</p>
          <h1 className="mt-1 text-[28px] font-black tracking-[-0.045em] text-slate-950 sm:text-[32px]">{title}</h1>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">{description}</p>
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

export function ControlSurface({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "control-surface rounded-[18px] border border-[#E1E7F0] bg-white p-4 shadow-[0_8px_28px_rgba(15,23,42,0.045)]",
        className,
      )}
    >
      {title || action ? (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title ? <h2 className="text-[15px] font-black text-slate-950">{title}</h2> : null}
            {description ? <p className="mt-1 text-[11px] leading-4 text-slate-400">{description}</p> : null}
          </div>
          {action}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function ControlStatus({ status, overdue }: { status: DealLifecycleStatus; overdue?: boolean }) {
  const danger = overdue || ["support_review", "dispute_opened", "cancelled", "expired"].includes(status);
  const success = status === "completed";
  const warning = ["client_reported_usdt_sent", "rub_payout_in_progress", "rub_sent", "usdt_release_pending"].includes(
    status,
  );
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-1 text-[9px] font-black",
        danger
          ? "bg-red-50 text-red-600"
          : success
            ? "bg-emerald-50 text-emerald-700"
            : warning
              ? "bg-amber-50 text-amber-700"
              : "bg-blue-50 text-blue-700",
      )}
    >
      {overdue ? "SLA просрочен" : controlStatusLabels[status]}
    </span>
  );
}

export function SlaState({
  dueAt,
  remainingSeconds,
  overdueBySeconds,
  compact = false,
}: {
  dueAt: string | null;
  remainingSeconds: number | null;
  overdueBySeconds: number | null;
  compact?: boolean;
}) {
  if (!dueAt) return <span className="text-[10px] font-bold text-slate-400">SLA не запущен</span>;
  const overdue = Boolean(overdueBySeconds && overdueBySeconds > 0);
  const critical = !overdue && remainingSeconds !== null && remainingSeconds <= 300;
  const warning = !overdue && remainingSeconds !== null && remainingSeconds <= 600;
  const label = overdue
    ? `Просрочено ${formatDuration(overdueBySeconds)}`
    : critical
      ? `Критический срок · ${formatDuration(remainingSeconds)}`
      : warning
        ? `Осталось мало · ${formatDuration(remainingSeconds)}`
        : `В пределах SLA · ${formatDuration(remainingSeconds)}`;
  return (
    <div className={cn("flex items-center gap-2", compact ? "text-[10px]" : "text-xs")}>
      <Clock3
        size={compact ? 12 : 14}
        className={
          overdue ? "text-red-500" : critical ? "text-orange-500" : warning ? "text-amber-500" : "text-emerald-500"
        }
      />
      <span
        className={cn(
          "font-black",
          overdue ? "text-red-600" : critical ? "text-orange-600" : warning ? "text-amber-700" : "text-emerald-700",
        )}
      >
        {label}
      </span>
    </div>
  );
}

export function RefreshControl({ refreshing, onClick }: { refreshing: boolean; onClick: () => void }) {
  return (
    <Button variant="secondary" className="min-h-10 rounded-[10px] text-xs" onClick={onClick} disabled={refreshing}>
      <RefreshCw size={14} className={cn(refreshing && "animate-spin")} /> Обновить
    </Button>
  );
}

export function ControlLoading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-3" aria-label="Загрузка">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-20 animate-pulse rounded-2xl bg-slate-100" />
      ))}
    </div>
  );
}

export function ControlEmpty({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid min-h-44 place-items-center rounded-2xl border border-dashed border-slate-200 bg-[#FBFCFE] px-5 py-8 text-center">
      <div>
        <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#EEF4FF] text-[#1C63E7]">
          <ShieldAlert size={19} />
        </span>
        <h3 className="mt-3 text-sm font-black text-slate-950">{title}</h3>
        <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-400">{text}</p>
      </div>
    </div>
  );
}

export function ControlError({ error, retry }: { error: unknown; retry: () => void }) {
  const status = error instanceof ControlCenterApiError ? error.status : 500;
  return (
    <ControlSurface
      title={
        status === 401 ? "Сессия закрытой beta истекла" : status === 403 ? "Доступ запрещён" : "Control API недоступен"
      }
    >
      <div className="flex flex-col items-start gap-3 rounded-xl bg-amber-50 p-4 text-xs text-amber-900">
        <AlertTriangle size={18} />
        <p>{controlCenterErrorMessage(error, "Не удалось загрузить рабочие данные.")}</p>
        {status === 401 ? (
          <Link href="/beta-access" className="font-black text-blue-700">
            Войти снова
          </Link>
        ) : (
          <Button size="sm" onClick={retry}>
            Повторить
          </Button>
        )}
      </div>
    </ControlSurface>
  );
}

export function ControlModal({
  open,
  title,
  description,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[120] grid place-items-end p-0 sm:place-items-center sm:p-5">
      <button
        type="button"
        aria-label="Закрыть диалог"
        className="absolute inset-0 h-full w-full bg-slate-950/35 backdrop-blur-sm"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="control-modal-title"
        className="relative max-h-[92svh] w-full overflow-y-auto rounded-t-[24px] bg-white p-5 shadow-2xl sm:max-w-xl sm:rounded-[24px] sm:p-6"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 id="control-modal-title" className="text-xl font-black tracking-[-0.03em] text-slate-950">
              {title}
            </h2>
            {description ? <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p> : null}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 hover:text-slate-900"
          >
            <X size={17} />
          </button>
        </header>
        <div className="mt-5">{children}</div>
      </section>
    </div>
  );
}

export function ControlField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-2 text-xs font-black text-slate-700">
      {label}
      {children}
    </label>
  );
}

export const controlInputClass =
  "min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-100";
