"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  CircleDollarSign,
  Copy,
  ExternalLink,
  Headphones,
  LockKeyhole,
  Send,
  ShieldCheck,
  UserRoundCheck,
  WalletCards,
} from "lucide-react";

import {
  ControlEmpty,
  ControlError,
  ControlField,
  ControlLoading,
  ControlModal,
  ControlPage,
  ControlStatus,
  ControlSurface,
  RefreshControl,
  SafeExternalLink,
  SlaState,
  controlInputClass,
  controlStatusLabels,
  formatControlDate,
  formatRub,
  formatUsdt,
  publicDealId,
  releaseBlockingLabels,
  supportCaseStatusLabels,
  supportReasonLabels,
} from "@/components/control/control-ui";
import { Button } from "@/components/ui/button";
import {
  assignAdminControlMerchant,
  confirmAdminControlUsdt,
  controlCenterErrorMessage,
  listAdminControlMerchants,
  readAdminControlDeal,
  revealAdminGuestContact,
  releaseAdminControlUsdt,
  resolveAdminControlSupport,
  type AdminDealDetail,
  type AssignableMerchant,
  type ControlSupportCase,
  type ControlTimelineItem,
} from "@/lib/control-center-api";
import { cn } from "@/lib/utils";

type ModalType = "confirm" | "assign" | "support" | "release" | "release-confirm" | null;

const payoutPlanStatusLabels = {
  draft: "Черновик",
  locked: "Зафиксирован",
  fully_sent: "Все части отправлены",
  cancelled: "Отменён",
} as const;

function payoutPlanStatusLabel(status: string) {
  return payoutPlanStatusLabels[status as keyof typeof payoutPlanStatusLabels] ?? status;
}

function InfoRow({ label, value, emphasis }: { label: string; value: React.ReactNode; emphasis?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-2.5 last:border-b-0">
      <span className="text-[10px] font-bold text-slate-400">{label}</span>
      <strong
        className={cn("max-w-[65%] text-right text-[11px] font-black text-slate-700", emphasis && "text-slate-950")}
      >
        {value}
      </strong>
    </div>
  );
}

function Timeline({ items }: { items: ControlTimelineItem[] }) {
  if (!items.length)
    return <ControlEmpty title="История пока пуста" text="События и audit actions появятся после первой операции." />;
  return (
    <div className="relative space-y-0 before:absolute before:bottom-3 before:left-[7px] before:top-3 before:w-px before:bg-slate-200">
      {items.map((item) => (
        <div key={`${item.kind}-${item.id}`} className="relative grid grid-cols-[16px_minmax(0,1fr)_auto] gap-3 py-2.5">
          <span
            className={cn(
              "relative z-10 mt-1 h-3.5 w-3.5 rounded-full border-[3px] border-white",
              item.kind === "audit" ? "bg-violet-500" : "bg-blue-600",
            )}
          />
          <div>
            <strong className="block text-[11px] font-black text-slate-800">{item.type.replaceAll("_", " ")}</strong>
            <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-wider text-slate-400">
              {item.kind} · {item.actorType}
              {item.newStatus ? ` · ${item.newStatus}` : ""}
            </span>
          </div>
          <time className="text-[9px] font-bold text-slate-400">{formatControlDate(item.createdAt, true)}</time>
        </div>
      ))}
    </div>
  );
}

function DealTimeline({ detail }: { detail: AdminDealDetail }) {
  const deal = detail.deal;
  const steps = [
    ["Заявка создана", deal.createdAt],
    ["USDT отправлены клиентом", deal.clientReportedUsdtAt],
    ["USDT получены Rivant", deal.usdtReceivedAt],
    ["Исполнитель назначен", deal.merchantAssignedAt],
    ["Исполнитель принял", deal.merchantAcceptedAt],
    ["Выплата начата", deal.payoutStartedAt],
    ["RUB отправлены", deal.rubSentAt],
    ["RUB подтверждены", deal.clientConfirmedRubAt],
    ["USDT выданы", detail.release.releasedAt],
  ] as const;
  return (
    <div className="grid gap-0">
      {steps.map(([label, timestamp], index) => (
        <div key={label} className="grid grid-cols-[18px_minmax(0,1fr)_auto] gap-3 py-2.5">
          <span
            className={cn(
              "mt-0.5 grid h-4.5 w-4.5 place-items-center rounded-full border",
              timestamp
                ? "border-emerald-500 bg-emerald-50 text-emerald-600"
                : "border-slate-200 bg-white text-slate-300",
            )}
          >
            <CheckCircle2 size={10} />
          </span>
          <span className={cn("text-[11px] font-black", timestamp ? "text-slate-800" : "text-slate-400")}>
            {index + 1}. {label}
          </span>
          <time className="text-[9px] font-bold text-slate-400">{formatControlDate(timestamp)}</time>
        </div>
      ))}
    </div>
  );
}

export function AdminDealRoom({ dealId }: { dealId: string }) {
  const [detail, setDetail] = useState<AdminDealDetail | null>(null);
  const [merchants, setMerchants] = useState<AssignableMerchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState("");
  const [modal, setModal] = useState<ModalType>(null);
  const [reason, setReason] = useState("");
  const [merchantId, setMerchantId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [resolution, setResolution] = useState("");
  const [targetStatus, setTargetStatus] = useState<
    "rub_payout_in_progress" | "rub_sent" | "usdt_release_pending" | "cancelled"
  >("rub_payout_in_progress");
  const [adminOverride, setAdminOverride] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [walletCopied, setWalletCopied] = useState(false);
  const [guestContact, setGuestContact] = useState<string | null>(null);
  const [guestContactPending, setGuestContactPending] = useState(false);
  const [guestContactError, setGuestContactError] = useState("");
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (initial = false) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      if (initial) setLoading(true);
      else setRefreshing(true);
      try {
        setDetail(await readAdminControlDeal(dealId, controller.signal));
        setError(null);
      } catch (caughtError) {
        if (!(caughtError instanceof DOMException && caughtError.name === "AbortError")) setError(caughtError);
      } finally {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dealId],
  );

  useEffect(() => {
    void load(true);
    return () => requestRef.current?.abort();
  }, [load]);

  useEffect(() => {
    if (!detail || ["completed", "cancelled", "expired"].includes(detail.deal.status)) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [detail, load]);

  const openModal = async (type: Exclude<ModalType, null>) => {
    setActionError("");
    setReason("");
    setModal(type);
    if (type === "release") {
      setConfirmed(false);
      setWalletCopied(false);
    }
    if (type === "assign" && !merchants.length) {
      try {
        setMerchants(await listAdminControlMerchants());
      } catch (caughtError) {
        setActionError(controlCenterErrorMessage(caughtError, "Не удалось загрузить исполнителей."));
      }
    }
  };

  const runAction = async (action: () => Promise<AdminDealDetail>) => {
    setBusy(true);
    setActionError("");
    try {
      setDetail(await action());
      setModal(null);
    } catch (caughtError) {
      setActionError(controlCenterErrorMessage(caughtError, "Операция не выполнена."));
    } finally {
      setBusy(false);
    }
  };

  const copyReleaseWallet = async () => {
    const address = detail?.merchantReleaseWallet?.address;
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setWalletCopied(true);
      window.setTimeout(() => setWalletCopied(false), 1600);
    } catch {
      setWalletCopied(false);
    }
  };

  const revealGuestContact = async () => {
    if (guestContactPending || guestContact) return;
    setGuestContactPending(true);
    setGuestContactError("");
    try {
      const contact = await revealAdminGuestContact(dealId);
      setGuestContact(contact.telegramHandle);
    } catch (caughtError) {
      setGuestContactError(controlCenterErrorMessage(caughtError, "Контакт гостя недоступен."));
    } finally {
      setGuestContactPending(false);
    }
  };

  const selectedMerchant = merchants.find((merchant) => merchant.id === merchantId);
  const selectedCase =
    detail?.supportCases.find((item) => ["open", "in_review"].includes(item.status)) ??
    detail?.supportCases.at(-1) ??
    null;
  const action = useMemo(() => {
    if (!detail) return null;
    if (detail.deal.status === "client_reported_usdt_sent")
      return { label: "Подтвердить поступление USDT", type: "confirm" as const, icon: <CheckCircle2 size={16} /> };
    if (detail.deal.status === "usdt_received")
      return { label: "Назначить исполнителя", type: "assign" as const, icon: <UserRoundCheck size={16} /> };
    if (
      detail.deal.status === "support_review" ||
      (selectedCase && ["open", "in_review"].includes(selectedCase.status))
    )
      return { label: "Разрешить обращение", type: "support" as const, icon: <Headphones size={16} /> };
    if (detail.deal.status === "usdt_release_pending")
      return {
        label: detail.release.canReleaseUsdt ? "Выдать USDT исполнителю" : "Выдача USDT заблокирована",
        type: "release" as const,
        icon: <Send size={16} />,
        disabled: !detail.release.canReleaseUsdt,
      };
    return null;
  }, [detail, selectedCase]);

  if (error && !detail)
    return (
      <ControlPage
        eyebrow="Admin Deal Room"
        title="Сделка недоступна"
        description="Control Center не использует mock fallback."
        backHref="/admin"
      >
        <ControlError error={error} retry={() => void load(true)} />
      </ControlPage>
    );
  if (loading || !detail)
    return (
      <ControlPage
        eyebrow="Admin Deal Room"
        title="Загрузка сделки"
        description="Получаем серверное состояние, readiness и audit trail."
        backHref="/admin"
      >
        <ControlLoading rows={6} />
      </ControlPage>
    );

  const deal = detail.deal;
  const proofCount = detail.payoutPlan?.parts.filter((part) => part.proofReference || part.proofUrl).length ?? 0;

  return (
    <ControlPage
      eyebrow="Admin Deal Room"
      title={publicDealId(deal.id)}
      description="Операционное состояние, контроль выплаты и только допустимые backend-действия."
      backHref="/admin"
      action={<RefreshControl refreshing={refreshing} onClick={() => void load(false)} />}
    >
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(310px,1fr)]">
        <div className="grid min-w-0 gap-4">
          <ControlSurface title="Этапы сделки" description="Канонические этапы сделки">
            <DealTimeline detail={detail} />
          </ControlSurface>

          <div className="grid gap-4 lg:grid-cols-2">
            <ControlSurface title="Состояние платежей клиента" description="Поступление USDT и подтверждение RUB">
              <InfoRow label="Клиент сообщил об USDT" value={formatControlDate(deal.clientReportedUsdtAt)} />
              <InfoRow label="USDT подтверждены Rivant" value={formatControlDate(deal.usdtReceivedAt)} />
              <InfoRow label="RUB отправлены" value={formatControlDate(deal.rubSentAt)} />
              <InfoRow
                label="RUB подтверждены клиентом"
                value={formatControlDate(deal.clientConfirmedRubAt)}
                emphasis
              />
            </ControlSurface>
            <ControlSurface title="Назначение исполнителя" description="Только публичный псевдоним и рабочий метод">
              <InfoRow
                label="Исполнитель"
                value={detail.merchant?.displayAlias || detail.merchant?.publicCode || "Не назначен"}
                emphasis
              />
              <InfoRow label="Статус" value={detail.merchant?.merchantStatus || "—"} />
              <InfoRow label="Назначен" value={formatControlDate(deal.merchantAssignedAt)} />
              <InfoRow label="Принял" value={formatControlDate(deal.merchantAcceptedAt)} />
              <InfoRow label="Метод" value={detail.merchant?.paymentMethod?.displayName || "—"} />
            </ControlSurface>
          </div>

          <ControlSurface
            title="План выплаты"
            description={
              detail.payoutPlan
                ? `${detail.payoutPlan.partsCount} частей · ${payoutPlanStatusLabel(detail.payoutPlan.status)}`
                : "План ещё не создан"
            }
          >
            {detail.payoutPlan ? (
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {detail.payoutPlan.parts.map((part) => (
                  <article key={part.id} className="rounded-2xl border border-slate-200 bg-[#FBFCFE] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                          Часть {part.sequenceNo}
                        </span>
                        <strong className="mt-1 block text-lg font-black text-slate-950">
                          {formatRub(part.amountRub)}
                        </strong>
                      </div>
                      <span
                        className={cn(
                          "rounded-full px-2 py-1 text-[9px] font-black",
                          part.sentAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                        )}
                      >
                        {part.sentAt ? "Отправлена" : "Ожидает"}
                      </span>
                    </div>
                    <div className="mt-3 border-t border-slate-100 pt-3">
                      <InfoRow label="Метод" value={`${part.bankName || "Банк"} · ${part.methodType}`} />
                      <InfoRow label="Отправлена" value={formatControlDate(part.sentAt)} />
                      <InfoRow label="Proof" value={part.proofReference || (part.proofUrl ? "Файл" : "Не приложен")} />
                    </div>
                    {part.proofUrl ? (
                      <SafeExternalLink
                        href={part.proofUrl}
                        className="mt-3 inline-flex items-center gap-1 text-[10px] font-black text-blue-700"
                      >
                        Открыть proof <ExternalLink size={11} />
                      </SafeExternalLink>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <ControlEmpty
                title="План выплаты отсутствует"
                text="План создаёт назначенный исполнитель после принятия сделки."
              />
            )}
          </ControlSurface>

          <ControlSurface title="Обращения" description={`${detail.supportCases.length} обращений`}>
            {detail.supportCases.length ? (
              <div className="grid gap-3">
                {detail.supportCases.map((supportCase) => (
                  <SupportCaseCard key={supportCase.id} supportCase={supportCase} />
                ))}
              </div>
            ) : (
              <ControlEmpty title="Обращений нет" text="Выдача USDT не заблокирована обращением." />
            )}
          </ControlSurface>

          <div className="grid gap-4 lg:grid-cols-2">
            <ControlSurface title="История событий" description="Публичные факты сделки">
              <Timeline items={detail.timeline.filter((item) => item.kind === "event")} />
            </ControlSurface>
            <ControlSurface title="Журнал контроля" description="Критические административные действия">
              <Timeline items={detail.timeline.filter((item) => item.kind === "audit")} />
            </ControlSurface>
          </div>
        </div>

        <aside className="grid gap-4 xl:sticky xl:top-20">
          <ControlSurface title="Контроль сделки" description={controlStatusLabels[deal.status]}>
            <div className="grid grid-cols-2 gap-3">
              <SummaryMetric icon={<Banknote size={16} />} label="RUB" value={formatRub(deal.rubAmount)} />
              <SummaryMetric
                icon={<CircleDollarSign size={16} />}
                label="USDT клиента"
                value={formatUsdt(deal.usdtAmount)}
              />
              <SummaryMetric
                icon={<WalletCards size={16} />}
                label="Выплата исполнителю"
                value={formatUsdt(detail.release.canonicalMerchantPayoutAmount)}
              />
              <SummaryMetric
                icon={<ShieldCheck size={16} />}
                label="Удержание Rivant"
                value={formatUsdt(detail.release.rivantRetainedAmount)}
              />
            </div>
            <div className="mt-4 rounded-2xl bg-[#F6F8FB] p-4">
              <InfoRow label="Сеть" value={deal.network} />
              <InfoRow label="Статус" value={<ControlStatus status={deal.status} overdue={deal.isPayoutOverdue} />} />
              <InfoRow label="Подтверждения" value={`${proofCount}/${detail.payoutPlan?.partsCount ?? 0}`} />
              <div className="pt-3">
                <SlaState
                  dueAt={deal.payoutDueAt}
                  remainingSeconds={deal.remainingSeconds}
                  overdueBySeconds={deal.overdueBySeconds}
                />
              </div>
            </div>

            {deal.accessMode === "guest" ? (
              <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[9px] font-black uppercase tracking-wider text-blue-500">
                      Гостевая сделка
                    </span>
                    <p className="mt-1 text-[10px] font-bold leading-4 text-blue-900">
                      Просмотр контакта записывается в audit log.
                    </p>
                  </div>
                  <LockKeyhole size={16} className="text-blue-700" />
                </div>
                {guestContact ? (
                  <a
                    href={`https://t.me/${guestContact.slice(1)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-white px-3 text-xs font-black text-blue-700 shadow-sm"
                  >
                    {guestContact} <ExternalLink size={12} className="ml-1.5" />
                  </a>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    className="mt-3 w-full rounded-xl"
                    disabled={guestContactPending}
                    onClick={() => void revealGuestContact()}
                  >
                    {guestContactPending ? "Открываем…" : "Показать Telegram"}
                  </Button>
                )}
                {guestContactError ? (
                  <p role="alert" className="mt-2 text-[10px] font-bold text-red-700">
                    {guestContactError}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                  Кошелёк исполнителя
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-1 text-[9px] font-black",
                    detail.merchantReleaseWallet ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                  )}
                >
                  {detail.merchantReleaseWallet ? "Подтверждён" : "Недоступен"}
                </span>
              </div>
              {detail.merchantReleaseWallet ? (
                <>
                  <div className="mt-3 flex items-start gap-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-[11px] font-black leading-5 text-slate-900">
                      {detail.merchantReleaseWallet.address}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyReleaseWallet()}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                      aria-label="Скопировать адрес кошелька"
                    >
                      {walletCopied ? <CheckCircle2 size={15} /> : <Copy size={15} />}
                    </button>
                  </div>
                  <p className="mt-2 text-[10px] font-bold text-slate-400">
                    {detail.merchantReleaseWallet.network} · проверен{" "}
                    {formatControlDate(detail.merchantReleaseWallet.verifiedAt)}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-[10px] font-bold leading-4 text-amber-800">
                  Backend не выбрал активный подтверждённый адрес для сети {deal.network}.
                </p>
              )}
            </div>

            <div
              className={cn(
                "mt-4 rounded-2xl border p-4",
                detail.release.canReleaseUsdt ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50",
              )}
            >
              <div className="flex items-center gap-2">
                <LockKeyhole
                  size={15}
                  className={detail.release.canReleaseUsdt ? "text-emerald-700" : "text-amber-700"}
                />
                <strong className="text-xs font-black text-slate-900">
                  {detail.release.canReleaseUsdt ? "Выдача разрешена backend" : "Выдача заблокирована"}
                </strong>
              </div>
              {detail.release.releaseBlockingReasons.length ? (
                <ul className="mt-3 grid gap-2">
                  {detail.release.releaseBlockingReasons.map((reason) => (
                    <li key={reason} className="flex gap-2 text-[10px] font-bold leading-4 text-amber-900">
                      <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                      {releaseBlockingLabels[reason] ?? reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {actionError && !modal ? (
              <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {actionError}
              </p>
            ) : null}
            {action ? (
              <Button
                className="mt-4 w-full rounded-xl"
                disabled={action.disabled}
                onClick={() => void openModal(action.type)}
              >
                {action.icon}
                {action.label}
              </Button>
            ) : (
              <div className="mt-4 rounded-xl border border-slate-200 px-3 py-3 text-center text-xs font-black text-slate-500">
                Активных admin-действий нет
              </div>
            )}
            {detail.release.txHash ? (
              <div className="mt-4 rounded-xl bg-slate-950 p-3 text-white">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">TXID выдачи</span>
                <strong className="mt-1 block break-all text-[11px]">{detail.release.txHash}</strong>
                <span className="mt-2 block text-[10px] text-slate-400">
                  {detail.release.network} · {formatUsdt(detail.release.releasedAmount)}
                </span>
              </div>
            ) : null}
          </ControlSurface>

          <ControlSurface title="Снимок расчёта" description="Серверные данные только для чтения">
            {detail.pricing ? (
              <>
                <InfoRow label="Версия расчёта" value={detail.pricing.pricingVersion} />
                <InfoRow label="Rapira" value={detail.pricing.rapiraRate} />
                <InfoRow label="Курс клиента" value={detail.pricing.clientRate} />
                <InfoRow label="Rivant" value={`${detail.pricing.rivantPercent}%`} />
                <InfoRow label="Котировка" value={formatControlDate(detail.pricing.quoteCreatedAt)} />
              </>
            ) : (
              <p className="text-xs text-slate-400">Снимок отсутствует для старой сделки.</p>
            )}
          </ControlSurface>
        </aside>
      </div>

      <ControlModal
        open={modal === "confirm"}
        onClose={() => setModal(null)}
        title="Подтвердить поступление USDT"
        description="Это действие подтверждает фактическое поступление средств в резерв Rivant."
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim())
              void runAction(() => confirmAdminControlUsdt(deal.id, reason.trim(), crypto.randomUUID()));
          }}
        >
          <ControlField label="Причина подтверждения">
            <textarea
              className={`${controlInputClass} min-h-24 py-3`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              maxLength={500}
              placeholder="Например: проверено по входящей транзакции"
            />
          </ControlField>
          <ModalError text={actionError} />
          <Button type="submit" disabled={busy || !reason.trim()}>
            <CheckCircle2 size={16} />
            {busy ? "Подтверждаем…" : "Подтвердить USDT"}
          </Button>
        </form>
      </ControlModal>

      <ControlModal
        open={modal === "assign"}
        onClose={() => setModal(null)}
        title="Назначить исполнителя"
        description="Показываются только активные merchants и их безопасные рабочие показатели."
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (merchantId)
              void runAction(() =>
                assignAdminControlMerchant(deal.id, merchantId, methodId || null, crypto.randomUUID()),
              );
          }}
        >
          <div className="grid max-h-72 gap-2 overflow-y-auto pr-1">
            {merchants.map((merchant) => (
              <label
                key={merchant.id}
                htmlFor={`merchant-${merchant.id}`}
                className={cn(
                  "cursor-pointer rounded-2xl border p-3 transition",
                  merchantId === merchant.id ? "border-blue-500 bg-blue-50" : "border-slate-200",
                )}
              >
                <span className="sr-only">Выбрать исполнителя</span>
                <input
                  id={`merchant-${merchant.id}`}
                  type="radio"
                  className="sr-only"
                  name="merchant"
                  value={merchant.id}
                  checked={merchantId === merchant.id}
                  onChange={() => {
                    setMerchantId(merchant.id);
                    setMethodId(merchant.methods[0]?.id ?? "");
                  }}
                />
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <strong className="text-sm font-black text-slate-950">
                      {merchant.displayAlias || merchant.publicCode || "Merchant"}
                    </strong>
                    <span className="mt-1 block text-[10px] font-bold text-slate-400">
                      {merchant.methods.map((method) => method.displayName).join(" · ") || "Нет методов"}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2 py-1 text-[9px] font-black",
                      merchant.overdueDealsCount ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700",
                    )}
                  >
                    {merchant.activeDealsCount} активных · {merchant.overdueDealsCount} overdue
                  </span>
                </div>
              </label>
            ))}
          </div>
          {selectedMerchant?.methods.length ? (
            <ControlField label="Платёжный метод">
              <select
                className={controlInputClass}
                value={methodId}
                onChange={(event) => setMethodId(event.target.value)}
              >
                {selectedMerchant.methods.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.displayName} · {method.bankName || method.methodType}
                  </option>
                ))}
              </select>
            </ControlField>
          ) : null}
          <ModalError text={actionError} />
          <Button type="submit" disabled={busy || !merchantId || !methodId}>
            <UserRoundCheck size={16} />
            {busy ? "Назначаем…" : "Назначить исполнителя"}
          </Button>
        </form>
      </ControlModal>

      <ControlModal
        open={modal === "support"}
        onClose={() => setModal(null)}
        title="Разрешить обращение"
        description="Решение и переход выполняются атомарно. Admin override требует отдельной причины."
      >
        {selectedCase ? (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (resolution.trim() && reason.trim())
                void runAction(() =>
                  resolveAdminControlSupport(
                    deal.id,
                    {
                      supportCaseId: selectedCase.id,
                      resolution: resolution.trim(),
                      reason: reason.trim(),
                      targetStatus,
                      adminOverride,
                    },
                    crypto.randomUUID(),
                  ),
                );
            }}
          >
            <ControlField label="Результат проверки">
              <textarea
                className={`${controlInputClass} min-h-24 py-3`}
                value={resolution}
                onChange={(event) => setResolution(event.target.value)}
                required
                maxLength={2000}
              />
            </ControlField>
            <ControlField label="Причина решения">
              <textarea
                className={`${controlInputClass} min-h-20 py-3`}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
                maxLength={500}
              />
            </ControlField>
            <ControlField label="Следующий статус">
              <select
                className={controlInputClass}
                value={targetStatus}
                onChange={(event) => setTargetStatus(event.target.value as typeof targetStatus)}
              >
                <option value="rub_payout_in_progress">Продолжить выплату</option>
                <option value="rub_sent">RUB отправлены</option>
                <option value="usdt_release_pending">Подтверждение RUB зафиксировано</option>
                <option value="cancelled">Отменить сделку</option>
              </select>
            </ControlField>
            <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={adminOverride}
                onChange={(event) => setAdminOverride(event.target.checked)}
              />
              Ручное решение администратора. Использовать только после проверки; причина обязательна.
            </label>
            <ModalError text={actionError} />
            <Button type="submit" disabled={busy || !resolution.trim() || !reason.trim()}>
              <BadgeCheck size={16} />
              {busy ? "Фиксируем…" : "Зафиксировать решение"}
            </Button>
          </form>
        ) : (
          <ControlEmpty title="Открытое обращение не найдено" text="Обновите сделку перед решением обращения." />
        )}
      </ControlModal>

      <ControlModal
        open={modal === "release"}
        onClose={() => setModal(null)}
        title="Финальная выдача USDT"
        description="Сумма берётся только из канонического расчёта backend и не входит в запрос."
      >
        <div className="mb-4 rounded-2xl bg-[#F6F8FB] p-4">
          <InfoRow label="Исполнитель" value={detail.merchant?.displayAlias || detail.merchant?.publicCode || "—"} />
          <InfoRow
            label="Каноническая выплата"
            value={formatUsdt(detail.release.canonicalMerchantPayoutAmount)}
            emphasis
          />
          <InfoRow label="Сеть" value={detail.merchantReleaseWallet?.network || deal.network} />
          <InfoRow label="Подтверждение клиента" value={formatControlDate(deal.clientConfirmedRubAt)} />
          <InfoRow
            label="Поддержка"
            value={selectedCase ? supportCaseStatusLabels[selectedCase.status] : "Блокирующих обращений нет"}
          />
          <InfoRow
            label="План выплаты"
            value={detail.payoutPlan ? payoutPlanStatusLabel(detail.payoutPlan.status) : "—"}
          />
        </div>
        <div className="mb-4 rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[10px] font-black text-blue-900">Проверьте сеть и адрес перед подтверждением</span>
            {detail.merchantReleaseWallet ? (
              <button
                type="button"
                onClick={() => void copyReleaseWallet()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 text-[10px] font-black text-blue-700"
              >
                {walletCopied ? <CheckCircle2 size={13} /> : <Copy size={13} />}
                {walletCopied ? "Скопировано" : "Копировать"}
              </button>
            ) : null}
          </div>
          <code className="mt-3 block break-all font-mono text-sm font-black leading-6 text-slate-950">
            {detail.merchantReleaseWallet?.address || "Подтверждённый адрес отсутствует"}
          </code>
          <span className="mt-2 block text-[10px] font-bold text-blue-700">
            Статус: {detail.merchantReleaseWallet?.status === "verified" ? "подтверждён" : "недоступен"}
          </span>
        </div>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (txHash.trim() && confirmed && detail.merchantReleaseWallet) setModal("release-confirm");
          }}
        >
          <ControlField label="TXID">
            <input
              className={controlInputClass}
              value={txHash}
              onChange={(event) => setTxHash(event.target.value)}
              required
              maxLength={200}
              autoComplete="off"
            />
          </ControlField>
          <ControlField label="Комментарий">
            <textarea
              className={`${controlInputClass} min-h-20 py-3`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={1000}
            />
          </ControlField>
          <label className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-900">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Я проверил TXID, сеть, полный адрес, readiness и каноническую сумму.
          </label>
          <ModalError text={actionError} />
          <Button
            type="submit"
            variant="danger"
            disabled={busy || !txHash.trim() || !confirmed || !detail.merchantReleaseWallet}
          >
            <Send size={16} />
            Перейти к финальному подтверждению
          </Button>
        </form>
      </ControlModal>

      <ControlModal
        open={modal === "release-confirm"}
        onClose={() => setModal("release")}
        title="Подтвердите ручную выдачу"
        description="Это действие зафиксирует TXID и завершит сделку."
      >
        {detail.merchantReleaseWallet ? (
          <div className="grid gap-4">
            <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-black leading-6 text-slate-950">
              Вы подтверждаете, что вручную отправили {formatUsdt(detail.release.canonicalMerchantPayoutAmount)} на
              адрес
              <code className="mt-2 block break-all font-mono text-[12px] text-red-800">
                {detail.merchantReleaseWallet.address}
              </code>
              <span className="mt-2 block">в сети {detail.merchantReleaseWallet.network}?</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={() => setModal("release")} disabled={busy}>
                Назад к проверке
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void runAction(() =>
                    releaseAdminControlUsdt(
                      deal.id,
                      {
                        txHash: txHash.trim(),
                        network: detail.merchantReleaseWallet!.network,
                        ...(note.trim() ? { note: note.trim() } : {}),
                      },
                      crypto.randomUUID(),
                    ),
                  )
                }
              >
                <Send size={16} />
                {busy ? "Записываем…" : "Да, зафиксировать выдачу"}
              </Button>
            </div>
            <p className="text-[10px] font-bold leading-4 text-slate-400">
              Адрес не отправляется в release API: backend повторно выбирает и фиксирует canonical wallet.
            </p>
          </div>
        ) : (
          <ControlEmpty title="Выдача заблокирована" text="Canonical wallet отсутствует. Обновите сделку." />
        )}
      </ControlModal>
    </ControlPage>
  );
}

function SummaryMetric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-100 p-3">
      <span className="flex items-center gap-1 text-[9px] font-bold text-slate-400">
        {icon}
        {label}
      </span>
      <strong className="mt-1 block text-[13px] font-black text-slate-950">{value}</strong>
    </div>
  );
}

function SupportCaseCard({ supportCase }: { supportCase: ControlSupportCase }) {
  return (
    <article className="rounded-2xl border border-red-100 bg-red-50/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="text-[9px] font-black uppercase tracking-wider text-red-500">
            {supportReasonLabels[supportCase.reason]}
          </span>
          <strong className="mt-1 block text-sm font-black text-slate-950">
            {supportCase.comment || "Комментарий не указан"}
          </strong>
        </div>
        <span className="rounded-full bg-white px-2 py-1 text-[9px] font-black text-red-600">
          {supportCaseStatusLabels[supportCase.status]}
        </span>
      </div>
      {supportCase.evidenceUrls.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {supportCase.evidenceUrls.map((url, index) => (
            <SafeExternalLink
              key={url}
              href={url}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[10px] font-black text-blue-700"
            >
              Материал {index + 1}
              <ExternalLink size={10} />
            </SafeExternalLink>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-[10px] font-bold text-slate-400">Материалы не приложены</p>
      )}
      {supportCase.resolution ? (
        <p className="mt-3 rounded-xl bg-white p-3 text-[11px] font-bold text-slate-700">
          Решение: {supportCase.resolution}
        </p>
      ) : null}
    </article>
  );
}

function ModalError({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
      {text}
    </p>
  ) : null;
}
