"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock3,
  FileText,
  Headphones,
  LockKeyhole,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Star,
  UserRound,
  WalletCards,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  MerchantUiApiError,
  listMerchantUiDeals,
  merchantUiErrorMessage,
  mutateMerchantUiDeal,
  type MerchantApiDeal,
} from "@/lib/merchant-ui-api";
import type { DealLifecycleStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const POLLING_INTERVAL_MS = 8_000;
const terminalStatuses = new Set<DealLifecycleStatus>(["completed", "cancelled", "expired"]);

const statusLabels: Record<DealLifecycleStatus, string> = {
  waiting_for_usdt: "Ожидается USDT",
  client_reported_usdt_sent: "USDT отправлены клиентом",
  usdt_received: "USDT получены Rivant",
  executor_assigned: "Новая заявка",
  executor_accepted: "Заявка принята",
  rub_payout_in_progress: "Выплата RUB",
  rub_sent: "RUB отправлены",
  usdt_release_pending: "Ожидается выдача USDT",
  support_review: "Проверка поддержки",
  completed: "Завершена",
  cancelled: "Отменена",
  expired: "Истекла",
  rate_locked: "Курс зафиксирован",
  dispatching_executor: "Назначение исполнителя",
  waiting_client_confirmation: "Ожидается клиент",
  dispute_opened: "Проверка поддержки",
};

type RequestFilter = "all" | "new" | "active" | "attention" | "completed";

function formatRub(value: string | number) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${amount.toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ₽` : "—";
}

function formatUsdt(value?: string | null) {
  if (!value) return "Недоступно";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `${amount.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 8 })} USDT`
    : "—";
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function isAttentionDeal(deal: MerchantApiDeal) {
  const hasPartialPayout = Boolean(
    deal.payoutPlan?.parts.some((part) => part.sentAt) && deal.payoutPlan.parts.some((part) => !part.sentAt),
  );
  return (
    deal.isPayoutOverdue ||
    hasPartialPayout ||
    ["support_review", "dispute_opened", "rub_sent", "waiting_client_confirmation"].includes(deal.status) ||
    (deal.status === "completed" && !deal.merchantConfirmedUsdtAt)
  );
}

function useMerchantSectionDeals() {
  const [deals, setDeals] = useState<MerchantApiDeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (initial = false) => {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    if (initial) setLoading(true);
    else setRefreshing(true);
    try {
      const nextDeals = await listMerchantUiDeals(controller.signal);
      if (controller.signal.aborted) return;
      setDeals(nextDeals);
      setError(null);
    } catch (caughtError) {
      if (!controller.signal.aborted) setError(caughtError);
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(true);
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [load]);

  useEffect(() => {
    if (!deals.some((deal) => !terminalStatuses.has(deal.status))) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, POLLING_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [deals, load]);

  const replaceDeal = useCallback((nextDeal: MerchantApiDeal) => {
    setDeals((current) => current.map((deal) => (deal.id === nextDeal.id ? nextDeal : deal)));
  }, []);

  return { deals, loading, refreshing, error, load, replaceDeal };
}

function SectionPage({
  eyebrow,
  title,
  description,
  action,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[1440px] space-y-4 pb-24 lg:pb-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#1C63E7]">{eyebrow}</p>
          <h1 className="mt-1 text-[28px] font-black tracking-[-0.045em] text-slate-950">{title}</h1>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">{description}</p>
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

function Surface({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[18px] border border-[#E5EAF2] bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.035)]",
        className,
      )}
    >
      <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-black text-slate-950">{title}</h2>
          {description ? <p className="mt-1 text-[11px] leading-4 text-slate-400">{description}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function RefreshButton({ refreshing, onClick }: { refreshing: boolean; onClick: () => void }) {
  return (
    <Button variant="secondary" className="min-h-10 rounded-[10px] text-xs" onClick={onClick} disabled={refreshing}>
      <RefreshCw className={cn(refreshing && "animate-spin")} size={14} /> Обновить
    </Button>
  );
}

function StatusPill({ status, overdue }: { status: DealLifecycleStatus; overdue?: boolean }) {
  const danger = overdue || ["support_review", "dispute_opened", "cancelled", "expired"].includes(status);
  const success = status === "completed";
  const warning = ["rub_payout_in_progress", "rub_sent", "waiting_client_confirmation"].includes(status);
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-1 text-[9px] font-black",
        danger
          ? "bg-red-50 text-red-600"
          : success
            ? "bg-emerald-50 text-emerald-600"
            : warning
              ? "bg-amber-50 text-amber-600"
              : "bg-blue-50 text-blue-600",
      )}
    >
      {overdue ? "SLA просрочен" : statusLabels[status]}
    </span>
  );
}

function LoadingState() {
  return (
    <div className="grid gap-3">
      <div className="h-20 animate-pulse rounded-2xl bg-slate-100" />
      <div className="h-20 animate-pulse rounded-2xl bg-slate-100" />
      <div className="h-20 animate-pulse rounded-2xl bg-slate-100" />
    </div>
  );
}

function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  const status = error instanceof MerchantUiApiError ? error.status : 500;
  return (
    <Surface
      title={
        status === 401 ? "Сессия закрытой beta истекла" : status === 403 ? "Доступ запрещён" : "Merchant API недоступен"
      }
    >
      <div className="flex flex-col items-start gap-3 rounded-xl bg-amber-50 p-4 text-xs text-amber-800">
        <AlertTriangle size={18} />
        <p>{merchantUiErrorMessage(error, "Не удалось загрузить данные раздела.")}</p>
        {status === 401 ? (
          <Link href="/beta-access" className="font-black text-blue-600">
            Войти снова
          </Link>
        ) : (
          <Button size="sm" onClick={retry}>
            Повторить
          </Button>
        )}
      </div>
    </Surface>
  );
}

function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-52 place-items-center rounded-2xl border border-dashed border-slate-200 bg-[#FBFCFE] px-5 py-8 text-center">
      <div>
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-[#EEF4FF] text-[#1C63E7]">{icon}</span>
        <h3 className="mt-3 text-sm font-black text-slate-950">{title}</h3>
        <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-400">{text}</p>
        {action ? <div className="mt-4">{action}</div> : null}
      </div>
    </div>
  );
}

function DealRow({
  deal,
  onAccept,
  busy,
}: {
  deal: MerchantApiDeal;
  onAccept?: (deal: MerchantApiDeal) => void;
  busy?: boolean;
}) {
  const payout = deal.merchantUsdtPayoutAmount ?? deal.release.amount;
  return (
    <article className="group grid gap-3 border-b border-slate-100 px-3 py-3.5 last:border-b-0 hover:bg-[#F7FAFF] sm:grid-cols-[minmax(150px,1.1fr)_minmax(140px,0.9fr)_minmax(150px,1fr)_auto] sm:items-center">
      <div>
        <strong className="block text-[15px] font-black text-slate-950">{formatRub(deal.rubAmount)}</strong>
        <span className="mt-0.5 block text-[10px] font-bold text-emerald-600">≈ {formatUsdt(payout)}</span>
      </div>
      <div className="flex items-center gap-2">
        <StatusPill status={deal.status} overdue={deal.isPayoutOverdue} />
      </div>
      <div className="grid grid-cols-2 gap-3 text-[10px]">
        <div>
          <span className="text-slate-400">Сеть</span>
          <strong className="mt-0.5 block text-slate-700">{deal.network}</strong>
        </div>
        <div>
          <span className="text-slate-400">Обновлена</span>
          <strong className="mt-0.5 block text-slate-700">{formatDate(deal.updatedAt)}</strong>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {onAccept && deal.status === "executor_assigned" ? (
          <Button className="min-h-9 rounded-[9px] px-4 text-[11px]" onClick={() => onAccept(deal)} disabled={busy}>
            Принять
          </Button>
        ) : null}
        <Link
          href={`/merchant/deals/${deal.id}`}
          className="inline-flex min-h-9 items-center gap-1 rounded-[9px] border border-slate-200 px-3 text-[11px] font-black text-slate-600 transition hover:border-blue-200 hover:text-blue-600"
        >
          Открыть <ArrowRight size={13} />
        </Link>
      </div>
    </article>
  );
}

function filterRequests(deals: MerchantApiDeal[], filter: RequestFilter) {
  if (filter === "new") return deals.filter((deal) => deal.status === "executor_assigned");
  if (filter === "active")
    return deals.filter(
      (deal) => !terminalStatuses.has(deal.status) && deal.status !== "executor_assigned" && !isAttentionDeal(deal),
    );
  if (filter === "attention") return deals.filter(isAttentionDeal);
  if (filter === "completed") return deals.filter((deal) => deal.status === "completed");
  return deals;
}

export function MerchantRequestsSection() {
  const { deals, loading, refreshing, error, load, replaceDeal } = useMerchantSectionDeals();
  const [filter, setFilter] = useState<RequestFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const rows = useMemo(() => filterRequests(deals, filter), [deals, filter]);
  const filters: Array<{ id: RequestFilter; label: string }> = [
    { id: "all", label: "Все" },
    { id: "new", label: "Новые" },
    { id: "active", label: "Активные" },
    { id: "attention", label: "Требуют внимания" },
    { id: "completed", label: "Завершённые" },
  ];
  const accept = async (deal: MerchantApiDeal) => {
    setBusyId(deal.id);
    setActionError("");
    try {
      replaceDeal(await mutateMerchantUiDeal(deal.id, "accept", crypto.randomUUID()));
    } catch (caughtError) {
      setActionError(merchantUiErrorMessage(caughtError, "Не удалось принять заявку."));
    } finally {
      setBusyId(null);
    }
  };
  return (
    <SectionPage
      eyebrow="Merchant queue"
      title="Заявки"
      description="Единая очередь назначенных сделок без раскрытия клиентских реквизитов до принятия."
      action={<RefreshButton refreshing={refreshing} onClick={() => void load(false)} />}
    >
      {error && !deals.length ? (
        <ErrorState error={error} retry={() => void load(true)} />
      ) : (
        <Surface
          title="Рабочая очередь"
          description={`${rows.length} заявок в выбранном представлении`}
          action={
            <div className="flex flex-wrap gap-1 rounded-[10px] bg-[#F1F4F8] p-1">
              {filters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    "min-h-8 rounded-[7px] px-3 text-[10px] font-black text-slate-500 transition",
                    filter === item.id && "bg-white text-[#1C63E7] shadow-sm",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          }
        >
          {actionError ? (
            <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-600">
              {actionError}
            </p>
          ) : null}
          {loading ? (
            <LoadingState />
          ) : rows.length ? (
            <div className="overflow-hidden rounded-xl border border-slate-100">
              {rows.map((deal) => (
                <DealRow key={deal.id} deal={deal} onAccept={(item) => void accept(item)} busy={busyId !== null} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<FileText size={20} />}
              title="Заявок нет"
              text="В выбранном представлении сейчас нет назначенных сделок."
            />
          )}
        </Surface>
      )}
    </SectionPage>
  );
}

export function MerchantMethodsSection() {
  return (
    <SectionPage
      eyebrow="Payout setup"
      title="Методы"
      description="Платёжные методы мерчанта будут управляться только через отдельный защищённый backend-контракт."
      action={
        <Button className="min-h-10 rounded-[10px] text-xs" disabled>
          Добавить метод
        </Button>
      }
    >
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Surface title="Методы выплаты">
          <EmptyState
            icon={<WalletCards size={21} />}
            title="Управление методами ещё не подключено"
            text="Merchant API v1 не возвращает список банков, лимиты или резерв мерчанта. Поэтому здесь нет mock-карточек и фиктивных переключателей."
          />
        </Surface>
        <Surface title="Что уже работает" description="Данные раскрываются в пределах конкретной сделки">
          <div className="divide-y divide-slate-100">
            <AvailabilityRow icon={<LockKeyhole size={15} />} label="Реквизиты клиента" value="После accept" />
            <AvailabilityRow icon={<Building2 size={15} />} label="Банк и метод части" value="В payout plan" />
            <AvailabilityRow icon={<ShieldCheck size={15} />} label="Proof reference" value="Для каждой части" />
          </div>
        </Surface>
      </div>
    </SectionPage>
  );
}

export function MerchantDisputesSection() {
  const { deals, loading, refreshing, error, load } = useMerchantSectionDeals();
  const disputes = deals.filter((deal) => ["support_review", "dispute_opened"].includes(deal.status));
  return (
    <SectionPage
      eyebrow="Support review"
      title="Споры"
      description="Только реальные сделки, переведённые backend в support review."
      action={<RefreshButton refreshing={refreshing} onClick={() => void load(false)} />}
    >
      {error && !deals.length ? (
        <ErrorState error={error} retry={() => void load(true)} />
      ) : (
        <Surface title="Открытые обращения" description={`${disputes.length} сделок на проверке`}>
          {loading ? (
            <LoadingState />
          ) : disputes.length ? (
            <div className="overflow-hidden rounded-xl border border-slate-100">
              {disputes.map((deal) => (
                <DealRow key={deal.id} deal={deal} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<Headphones size={21} />}
              title="Открытых споров нет"
              text="Support cases появятся здесь только после перехода сделки в support_review."
            />
          )}
        </Surface>
      )}
    </SectionPage>
  );
}

function Metric({
  icon,
  label,
  value,
  tone = "blue",
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  tone?: "blue" | "green" | "red";
}) {
  return (
    <div className="flex min-h-24 items-start gap-3 rounded-[16px] border border-[#E5EAF2] bg-white p-4">
      <span
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-[10px]",
          tone === "green"
            ? "bg-emerald-50 text-emerald-600"
            : tone === "red"
              ? "bg-red-50 text-red-600"
              : "bg-blue-50 text-blue-600",
        )}
      >
        {icon}
      </span>
      <div>
        <span className="text-[10px] font-bold text-slate-400">{label}</span>
        <strong className="mt-1 block text-[22px] font-black tracking-[-0.04em] text-slate-950">{value}</strong>
      </div>
    </div>
  );
}

export function MerchantAnalyticsSection() {
  const { deals, loading, refreshing, error, load } = useMerchantSectionDeals();
  const completed = deals.filter((deal) => deal.status === "completed").length;
  const active = deals.filter((deal) => !terminalStatuses.has(deal.status)).length;
  const attention = deals.filter(isAttentionDeal).length;
  const statusCounts = Object.entries(
    deals.reduce<Record<string, number>>(
      (accumulator, deal) => ({ ...accumulator, [deal.status]: (accumulator[deal.status] ?? 0) + 1 }),
      {},
    ),
  ).sort((left, right) => right[1] - left[1]);
  return (
    <SectionPage
      eyebrow="Operational analytics"
      title="Аналитика"
      description="Агрегаты только по сделкам, доступным текущей signed merchant session. Доход и комиссии не вычисляются frontend."
      action={<RefreshButton refreshing={refreshing} onClick={() => void load(false)} />}
    >
      {error && !deals.length ? (
        <ErrorState error={error} retry={() => void load(true)} />
      ) : loading ? (
        <LoadingState />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<FileText size={17} />} label="Всего назначено" value={deals.length} />
            <Metric icon={<Clock3 size={17} />} label="Активные" value={active} />
            <Metric icon={<CheckCircle2 size={17} />} label="Завершённые" value={completed} tone="green" />
            <Metric
              icon={<AlertTriangle size={17} />}
              label="Требуют внимания"
              value={attention}
              tone={attention ? "red" : "blue"}
            />
          </div>
          <Surface title="Распределение статусов" description="Без вымышленных оборотов, комиссий и доходности">
            <div className="space-y-3">
              {statusCounts.length ? (
                statusCounts.map(([status, count]) => (
                  <div
                    key={status}
                    className="grid grid-cols-[minmax(130px,1fr)_minmax(120px,3fr)_32px] items-center gap-3 text-xs"
                  >
                    <span className="truncate font-bold text-slate-600">
                      {statusLabels[status as DealLifecycleStatus] ?? status}
                    </span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#1C63E7]"
                        style={{ width: `${Math.max(8, (count / deals.length) * 100)}%` }}
                      />
                    </div>
                    <strong className="text-right text-slate-950">{count}</strong>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={<BarChart3 size={21} />}
                  title="Недостаточно данных"
                  text="Статистика появится после назначения первой сделки."
                />
              )}
            </div>
          </Surface>
        </>
      )}
    </SectionPage>
  );
}

export function MerchantReviewsSection() {
  return (
    <SectionPage
      eyebrow="Reputation"
      title="Отзывы"
      description="Клиентская репутация должна приходить из отдельного обезличенного read-model."
    >
      <Surface title="Отзывы клиентов">
        <EmptyState
          icon={<Star size={21} />}
          title="Отзывы не подключены к Merchant API"
          text="Старые рейтинги и тексты были mock-данными. Они удалены из beta-интерфейса до появления авторизованного backend endpoint."
        />
      </Surface>
    </SectionPage>
  );
}

export function MerchantProfileSection() {
  const { deals, loading, refreshing, error, load } = useMerchantSectionDeals();
  const completed = deals.filter((deal) => deal.status === "completed").length;
  return (
    <SectionPage
      eyebrow="Signed identity"
      title="Профиль"
      description="Безопасный профиль закрытой beta без вывода actor UUID и неподтверждённых лимитов."
      action={<RefreshButton refreshing={refreshing} onClick={() => void load(false)} />}
    >
      {error && !deals.length ? (
        <ErrorState error={error} retry={() => void load(true)} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Surface title="Исполнитель Rivant" description="Identity определяется только серверной signed session">
            <div className="flex items-center gap-4 rounded-2xl bg-[#F6F8FB] p-4">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#1C63E7] text-white">
                <UserRound size={21} />
              </span>
              <div>
                <strong className="block text-base font-black text-slate-950">Merchant beta</strong>
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-black text-emerald-600">
                  <ShieldCheck size={12} /> Серверная авторизация активна
                </span>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <ProfileFact label="Роль" value="merchant" />
              <ProfileFact label="Назначено сделок" value={loading ? "—" : String(deals.length)} />
              <ProfileFact label="Завершено" value={loading ? "—" : String(completed)} />
            </div>
          </Surface>
          <Surface title="Приватность">
            <div className="divide-y divide-slate-100">
              <AvailabilityRow icon={<ShieldCheck size={15} />} label="Actor identity" value="Только server-side" />
              <AvailabilityRow icon={<LockKeyhole size={15} />} label="UUID" value="Не показывается" />
              <AvailabilityRow icon={<CheckCircle2 size={15} />} label="Доступ к сделкам" value="Только назначенные" />
            </div>
          </Surface>
        </div>
      )}
    </SectionPage>
  );
}

export function MerchantSettingsSection() {
  return (
    <SectionPage
      eyebrow="Workspace settings"
      title="Настройки"
      description="Только подтверждённые параметры Merchant UI; неподключённые настройки не имитируют сохранение."
    >
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Surface title="Сессия и безопасность">
          <div className="divide-y divide-slate-100">
            <AvailabilityRow icon={<ShieldCheck size={15} />} label="Авторизация" value="Signed beta session" />
            <AvailabilityRow icon={<LockKeyhole size={15} />} label="Mutation protection" value="Same-origin" />
            <AvailabilityRow icon={<RefreshCw size={15} />} label="Обновление сделок" value="Каждые 8 секунд" />
          </div>
        </Surface>
        <Surface title="Уведомления и правила">
          <EmptyState
            icon={<Settings2 size={21} />}
            title="Настройки ещё не подключены"
            text="Merchant API v1 не предоставляет настройки уведомлений, расписания или автопаузы. Переключатели появятся только после backend-контракта."
            action={
              <Button variant="secondary" className="rounded-[9px] text-xs" disabled>
                Сохранить настройки
              </Button>
            }
          />
        </Surface>
      </div>
    </SectionPage>
  );
}

function AvailabilityRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
        <span className="text-[#1C63E7]">{icon}</span>
        {label}
      </div>
      <strong className="text-right text-[10px] font-black text-slate-900">{value}</strong>
    </div>
  );
}

function ProfileFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-100 p-3">
      <span className="text-[10px] font-bold text-slate-400">{label}</span>
      <strong className="mt-1 block text-sm font-black text-slate-950">{value}</strong>
    </div>
  );
}
