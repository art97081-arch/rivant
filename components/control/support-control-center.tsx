"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ExternalLink, Headphones, LockKeyhole, MessageSquareText, ShieldCheck } from "lucide-react";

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
  formatControlDate,
  formatRub,
  publicDealId,
  releaseBlockingLabels,
  supportCaseStatusLabels,
  supportReasonLabels,
} from "@/components/control/control-ui";
import { Button } from "@/components/ui/button";
import {
  controlCenterErrorMessage,
  listSupportControlCases,
  readSupportControlCase,
  resolveSupportControlCase,
  reviewSupportControlCase,
  type SupportCaseDetail,
  type SupportCaseListItem,
} from "@/lib/control-center-api";
import type { DealSupportCaseStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

type SupportRole = "admin" | "support";
type CaseFilter = "all" | DealSupportCaseStatus;

function caseBasePath(actorRole: SupportRole) {
  return actorRole === "admin" ? "/admin/support" : "/support-center";
}

function CaseRow({ item, actorRole }: { item: SupportCaseListItem; actorRole: SupportRole }) {
  return (
    <article className="grid gap-3 border-b border-slate-100 px-3 py-3.5 last:border-b-0 hover:bg-[#F7FAFF] md:grid-cols-[minmax(150px,1fr)_minmax(170px,1.3fr)_minmax(120px,0.8fr)_minmax(140px,0.8fr)_auto] md:items-center">
      <div>
        <Link
          href={`${caseBasePath(actorRole)}/${encodeURIComponent(item.id)}`}
          className="text-[11px] font-black text-blue-700 hover:underline"
        >
          {item.deal ? publicDealId(item.deal.id) : "Сделка недоступна"}
        </Link>
        <strong className="mt-1 block text-sm font-black text-slate-950">{supportReasonLabels[item.reason]}</strong>
      </div>
      <p className="line-clamp-2 text-[11px] font-bold leading-4 text-slate-500">
        {item.comment || "Комментарий не указан"}
      </p>
      <span
        className={cn(
          "w-fit rounded-full px-2.5 py-1 text-[9px] font-black",
          item.status === "resolved"
            ? "bg-emerald-50 text-emerald-700"
            : item.status === "rejected"
              ? "bg-slate-100 text-slate-600"
              : "bg-red-50 text-red-600",
        )}
      >
        {supportCaseStatusLabels[item.status]}
      </span>
      <div>
        {item.deal ? (
          <>
            <ControlStatus status={item.deal.status} overdue={item.deal.isPayoutOverdue} />
            <div className="mt-1">
              <SlaState
                dueAt={item.deal.payoutDueAt}
                remainingSeconds={item.deal.remainingSeconds}
                overdueBySeconds={item.deal.overdueBySeconds}
                compact
              />
            </div>
          </>
        ) : null}
      </div>
      <Link
        href={`${caseBasePath(actorRole)}/${encodeURIComponent(item.id)}`}
        className="inline-flex min-h-9 items-center justify-center gap-1 rounded-[9px] border border-slate-200 px-3 text-[10px] font-black text-slate-700 hover:border-blue-200 hover:text-blue-700"
      >
        Открыть <ArrowRight size={12} />
      </Link>
    </article>
  );
}

export function SupportQueue({ actorRole }: { actorRole: SupportRole }) {
  const [cases, setCases] = useState<SupportCaseListItem[]>([]);
  const [filter, setFilter] = useState<CaseFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (initial = false) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      if (initial) setLoading(true);
      else setRefreshing(true);
      try {
        setCases(await listSupportControlCases(actorRole, controller.signal));
        setError(null);
      } catch (caughtError) {
        if (!(caughtError instanceof DOMException && caughtError.name === "AbortError")) setError(caughtError);
      } finally {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [actorRole],
  );

  useEffect(() => {
    void load(true);
    return () => requestRef.current?.abort();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const filtered = filter === "all" ? cases : cases.filter((item) => item.status === filter);
  const filters: Array<{ id: CaseFilter; label: string }> = [
    { id: "all", label: "Все" },
    { id: "open", label: "Новые" },
    { id: "in_review", label: "В работе" },
    { id: "resolved", label: "Решённые" },
    { id: "rejected", label: "Отклонённые" },
  ];

  return (
    <ControlPage
      eyebrow={actorRole === "admin" ? "Контроль обращений" : "Rivant Support Center"}
      title="Очередь обращений"
      description="Причина, материалы, состояние сделки и следующее допустимое действие. Выдача USDT недоступна этой роли."
      action={<RefreshControl refreshing={refreshing} onClick={() => void load(false)} />}
    >
      {error && !cases.length ? (
        <ControlError error={error} retry={() => void load(true)} />
      ) : loading ? (
        <ControlLoading />
      ) : (
        <ControlSurface
          title="Обращения"
          description={`${filtered.length} в выбранной очереди`}
          action={
            <div className="flex flex-wrap gap-1 rounded-[10px] bg-[#EEF2F7] p-1">
              {filters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    "min-h-8 rounded-[7px] px-3 text-[10px] font-black text-slate-500",
                    filter === item.id && "bg-white text-blue-700 shadow-sm",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          }
        >
          {filtered.length ? (
            <div className="overflow-hidden rounded-xl border border-slate-100">
              {filtered.map((item) => (
                <CaseRow key={item.id} item={item} actorRole={actorRole} />
              ))}
            </div>
          ) : (
            <ControlEmpty title="Обращений нет" text="В выбранной очереди сейчас нет обращений." />
          )}
        </ControlSurface>
      )}
    </ControlPage>
  );
}

export function SupportCaseRoom({ actorRole, caseId }: { actorRole: SupportRole; caseId: string }) {
  const [detail, setDetail] = useState<SupportCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState("");
  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolution, setResolution] = useState("");
  const [reason, setReason] = useState("");
  const [targetStatus, setTargetStatus] = useState<
    "rub_payout_in_progress" | "rub_sent" | "usdt_release_pending" | "cancelled"
  >("rub_payout_in_progress");
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (initial = false) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      if (initial) setLoading(true);
      else setRefreshing(true);
      try {
        setDetail(await readSupportControlCase(actorRole, caseId, controller.signal));
        setError(null);
      } catch (caughtError) {
        if (!(caughtError instanceof DOMException && caughtError.name === "AbortError")) setError(caughtError);
      } finally {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [actorRole, caseId],
  );

  useEffect(() => {
    void load(true);
    return () => requestRef.current?.abort();
  }, [load]);

  const runReview = async () => {
    if (!detail) return;
    setBusy(true);
    setActionError("");
    try {
      setDetail(await reviewSupportControlCase(detail.case.id, detail.deal.id, crypto.randomUUID()));
    } catch (caughtError) {
      setActionError(controlCenterErrorMessage(caughtError, "Не удалось начать review."));
    } finally {
      setBusy(false);
    }
  };

  const runResolve = async () => {
    if (!detail || !resolution.trim() || !reason.trim()) return;
    setBusy(true);
    setActionError("");
    try {
      setDetail(
        await resolveSupportControlCase(
          detail.case.id,
          { dealId: detail.deal.id, resolution: resolution.trim(), reason: reason.trim(), targetStatus },
          crypto.randomUUID(),
        ),
      );
      setResolveOpen(false);
    } catch (caughtError) {
      setActionError(controlCenterErrorMessage(caughtError, "Не удалось зафиксировать решение."));
    } finally {
      setBusy(false);
    }
  };

  if (error && !detail)
    return (
      <ControlPage
        eyebrow="Обращение"
        title="Обращение недоступно"
        description="Mock fallback отключён."
        backHref={caseBasePath(actorRole)}
      >
        <ControlError error={error} retry={() => void load(true)} />
      </ControlPage>
    );
  if (loading || !detail)
    return (
      <ControlPage
        eyebrow="Обращение"
        title="Загрузка обращения"
        description="Получаем материалы и историю."
        backHref={caseBasePath(actorRole)}
      >
        <ControlLoading rows={5} />
      </ControlPage>
    );

  const supportCase = detail.case;
  return (
    <ControlPage
      eyebrow="Обращение"
      title={publicDealId(detail.deal.id)}
      description={`${supportReasonLabels[supportCase.reason]} · ${supportCaseStatusLabels[supportCase.status].toLowerCase()}`}
      backHref={caseBasePath(actorRole)}
      action={<RefreshControl refreshing={refreshing} onClick={() => void load(false)} />}
    >
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <div className="grid gap-4">
          <ControlSurface title="Обращение" description={`Открыто ${formatControlDate(supportCase.createdAt)}`}>
            <div className="rounded-2xl border border-red-100 bg-red-50/40 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="text-[9px] font-black uppercase tracking-wider text-red-500">
                    {supportReasonLabels[supportCase.reason]}
                  </span>
                  <p className="mt-2 text-sm font-bold leading-6 text-slate-800">
                    {supportCase.comment || "Комментарий не указан"}
                  </p>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-black text-red-600">
                  {supportCaseStatusLabels[supportCase.status]}
                </span>
              </div>
              <p className="mt-3 text-[10px] font-bold text-slate-400">Открыто ролью: {supportCase.openedByType}</p>
            </div>
          </ControlSurface>

          <ControlSurface title="Материалы" description={`${supportCase.evidenceUrls.length} материалов`}>
            {supportCase.evidenceUrls.length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {supportCase.evidenceUrls.map((url, index) => (
                  <SafeExternalLink
                    key={url}
                    href={url}
                    className="flex min-h-12 items-center justify-between rounded-xl border border-slate-200 px-3 text-xs font-black text-blue-700"
                  >
                    Материал {index + 1}
                    <ExternalLink size={13} />
                  </SafeExternalLink>
                ))}
              </div>
            ) : (
              <ControlEmpty title="Материалы отсутствуют" text="К обращению не приложены файлы или ссылки." />
            )}
          </ControlSurface>

          <ControlSurface
            title="План выплаты"
            description={
              detail.payoutPlan
                ? `${detail.payoutPlan.partsCount} частей · ${detail.payoutPlan.status}`
                : "План не создан"
            }
          >
            {detail.payoutPlan ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {detail.payoutPlan.parts.map((part) => (
                  <article key={part.id} className="rounded-xl border border-slate-200 p-3">
                    <span className="text-[9px] font-black text-slate-400">Часть {part.sequenceNo}</span>
                    <strong className="mt-1 block text-sm font-black text-slate-950">
                      {formatRub(part.amountRub)}
                    </strong>
                    <p className="mt-2 text-[10px] font-bold text-slate-500">
                      {part.bankName || part.methodType} · {part.sentAt ? "отправлена" : "ожидает"}
                    </p>
                    <p className="mt-1 break-all text-[9px] text-slate-400">
                      Proof: {part.proofReference || (part.proofUrl ? "файл" : "нет")}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <ControlEmpty
                title="План выплаты отсутствует"
                text="Нельзя подтверждать завершение выплаты без канонического плана."
              />
            )}
          </ControlSurface>

          <ControlSurface title="История" description="События и журнал контроля">
            <div className="grid gap-2">
              {detail.timeline.map((item) => (
                <div
                  key={`${item.kind}-${item.id}`}
                  className="grid grid-cols-[10px_minmax(0,1fr)_auto] items-start gap-3 border-b border-slate-100 py-2.5 last:border-b-0"
                >
                  <span
                    className={cn(
                      "mt-1 h-2.5 w-2.5 rounded-full",
                      item.kind === "audit" ? "bg-violet-500" : "bg-blue-600",
                    )}
                  />
                  <div>
                    <strong className="block text-[11px] font-black text-slate-800">
                      {item.type.replaceAll("_", " ")}
                    </strong>
                    <span className="text-[9px] font-bold uppercase text-slate-400">
                      {item.kind} · {item.actorType}
                    </span>
                  </div>
                  <time className="text-[9px] text-slate-400">{formatControlDate(item.createdAt, true)}</time>
                </div>
              ))}
            </div>
          </ControlSurface>
        </div>

        <aside className="grid gap-4 xl:sticky xl:top-20">
          <ControlSurface title="Решение обращения" description="Поддержка не может выдать USDT">
            <div className="rounded-2xl bg-[#F6F8FB] p-4">
              <div className="flex items-center justify-between gap-3">
                <ControlStatus status={detail.deal.status} overdue={detail.deal.isPayoutOverdue} />
                <span className="text-[10px] font-black text-slate-500">{detail.deal.network}</span>
              </div>
              <strong className="mt-3 block text-xl font-black text-slate-950">
                {formatRub(detail.deal.rubAmount)}
              </strong>
              <div className="mt-3">
                <SlaState
                  dueAt={detail.deal.payoutDueAt}
                  remainingSeconds={detail.deal.remainingSeconds}
                  overdueBySeconds={detail.deal.overdueBySeconds}
                />
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-center gap-2 text-xs font-black text-amber-900">
                <LockKeyhole size={14} />
                Выдача USDT недоступна поддержке
              </div>
              {detail.release.releaseBlockingReasons.length ? (
                <ul className="mt-2 grid gap-1.5">
                  {detail.release.releaseBlockingReasons.map((item) => (
                    <li key={item} className="text-[10px] font-bold text-amber-800">
                      • {releaseBlockingLabels[item] ?? item}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {actionError ? (
              <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {actionError}
              </p>
            ) : null}
            {supportCase.status === "open" ? (
              <Button className="mt-4 w-full" onClick={() => void runReview()} disabled={busy}>
                <MessageSquareText size={16} />
                {busy ? "Начинаем…" : "Начать review"}
              </Button>
            ) : supportCase.status === "in_review" ? (
              <Button
                className="mt-4 w-full"
                onClick={() => {
                  setActionError("");
                  setResolveOpen(true);
                }}
              >
                <ShieldCheck size={16} />
                Зафиксировать решение
              </Button>
            ) : (
              <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-xs font-black text-emerald-800">
                Обращение закрыто: {supportCase.resolution || supportCase.status}
              </div>
            )}
            {actorRole === "admin" ? (
              <Link
                href={`/admin/deals/${encodeURIComponent(detail.deal.id)}`}
                className="mt-3 flex min-h-10 items-center justify-center rounded-xl border border-slate-200 text-xs font-black text-slate-600 hover:text-blue-700"
              >
                Открыть Admin Deal Room
              </Link>
            ) : null}
          </ControlSurface>
        </aside>
      </div>

      <ControlModal
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        title="Зафиксировать решение"
        description="Support может выбрать только допустимый переход и всегда отправляет adminOverride=false."
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void runResolve();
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
              <option value="usdt_release_pending">RUB подтверждены</option>
              <option value="cancelled">Отменить сделку</option>
            </select>
          </ControlField>
          {actionError ? (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
              {actionError}
            </p>
          ) : null}
          <Button type="submit" disabled={busy || !resolution.trim() || !reason.trim()}>
            <Headphones size={16} />
            {busy ? "Фиксируем…" : "Сохранить решение"}
          </Button>
        </form>
      </ControlModal>
    </ControlPage>
  );
}
