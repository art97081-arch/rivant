"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  BarChart3,
  Bell,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  Copy,
  Headphones,
  LayoutDashboard,
  ListChecks,
  MessageSquareWarning,
  Moon,
  RadioTower,
  Settings,
  ShieldAlert,
  Sun,
  ToggleLeft,
  ToggleRight,
  UserCircle,
  WalletCards,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { demoFlowInstruction } from "@/lib/demo-flow";
import { useMockStore } from "@/lib/mock-store";
import { useTheme } from "@/lib/theme";
import type { Deal, MockRole } from "@/lib/types";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  disabled?: boolean;
};

const merchantHeaderNotifications = [
  { id: "h1", title: "Новый спор по заявке", text: "RVNT-250518-5A1F", time: "2 мин", tone: "red" },
  { id: "h2", title: "Дедлайн через 30 минут", text: "RVNT-250518-9F8A", time: "5 мин", tone: "amber" },
  { id: "h3", title: "Выплата выполнена", text: "RVNT-250518-8G7H", time: "18 мин", tone: "blue" },
  { id: "h4", title: "Заявка завершена", text: "RVNT-250518-0J1K", time: "32 мин", tone: "green" },
];

const merchantUnreadNotificationCount = 7;

function zoneForPath(pathname: string) {
  if (pathname.startsWith("/admin")) return "admin";
  if (pathname.startsWith("/merchant")) return "merchant";
  return "client";
}

function titleForPath(pathname: string) {
  if (pathname.startsWith("/offers") || pathname.startsWith("/traders")) return "Автоматическое назначение";
  if (pathname.startsWith("/feed")) return "Лента сделок";
  if (pathname.startsWith("/orders") || pathname.startsWith("/deal")) return "Мои сделки";
  if (pathname.startsWith("/aml")) return "AML Check";
  if (pathname.startsWith("/account")) return "Кабинет";
  if (pathname.startsWith("/support")) return "Поддержка";
  if (pathname.startsWith("/merchant/requests")) return "Заявки";
  if (pathname.startsWith("/merchant/deals")) return "Deal Room";
  if (pathname.startsWith("/merchant/orders")) return "Заявки";
  if (pathname.startsWith("/merchant/ads")) return "Объявления";
  if (pathname.startsWith("/merchant/payments")) return "Методы";
  if (pathname.startsWith("/merchant/limits")) return "Профиль";
  if (pathname.startsWith("/merchant/disputes")) return "Споры";
  if (pathname.startsWith("/merchant/reviews")) return "Отзывы";
  if (pathname.startsWith("/merchant/analytics")) return "Аналитика";
  if (pathname.startsWith("/merchant/profile")) return "Профиль";
  if (pathname.startsWith("/merchant/settings")) return "Настройки";
  if (pathname.startsWith("/merchant")) return "Merchant Portal";
  if (pathname.startsWith("/admin")) return "Центр управления";
  return "Обмен";
}

function isNavItemActive(pathname: string, href: string) {
  if (href === "/" || href === "/merchant" || href === "/admin") {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    authState,
    deals,
    lastDealId,
    login,
    logout,
    createDemoDeal,
    advanceClientSentUsdt,
    merchantAcceptDemoDeal,
    merchantMarkRubSent,
    markMerchantProofUploaded,
    clientConfirmRubReceived,
    resetDemoDealFlow,
    resetMockState,
  } = useMockStore();
  const { theme, toggleTheme } = useTheme();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mobileDemoOpen, setMobileDemoOpen] = useState(false);
  const zone = zoneForPath(pathname);

  if (pathname === "/beta-access") return children;

  const clientTabs: NavItem[] = [
    { href: "/", label: "Обмен", icon: CircleDollarSign },
    { href: "/orders", label: "Мои сделки", icon: Clock3 },
    { href: "/aml", label: "AML Check", icon: ShieldAlert },
    { href: "/support", label: "Поддержка", icon: Headphones },
  ];
  const merchantNav: NavItem[] = [
    { href: "/merchant", label: "Обзор", icon: LayoutDashboard },
    { href: "/merchant/requests", label: "Заявки", icon: ListChecks },
    { href: "/merchant/payments", label: "Методы", icon: WalletCards },
    { href: "/merchant/disputes", label: "Споры", icon: MessageSquareWarning },
    { href: "/merchant/reviews", label: "Отзывы", icon: BadgeCheck },
    { href: "/merchant/analytics", label: "Аналитика", icon: BarChart3 },
    { href: "/merchant/profile", label: "Профиль", icon: UserCircle },
    { href: "/merchant/settings", label: "Настройки", icon: Settings },
  ];
  const adminNav: NavItem[] = [{ href: "/admin", label: "Управление", icon: ShieldAlert }];
  const navItems = zone === "merchant" ? merchantNav : zone === "admin" ? adminNav : [];
  const requiredMockRole: MockRole | null = zone === "merchant" ? "merchant" : zone === "admin" ? "admin" : null;
  const mobileNavItems =
    authState.user?.role === "merchant"
      ? [
          { href: "/merchant", label: "Обзор", icon: LayoutDashboard },
          { href: "/merchant/requests", label: "Заявки", icon: ListChecks },
          { href: lastDealId ? `/merchant/deals/${lastDealId}` : "/merchant/requests", label: "Сделки", icon: Clock3 },
          { href: "/merchant/payments", label: "Платежи", icon: WalletCards },
        ]
      : [
          { href: "/", label: "Обмен", icon: CircleDollarSign },
          { href: "/orders", label: "Сделки", icon: Clock3 },
          { href: "/aml", label: "AML", icon: ShieldAlert },
          { href: "/support", label: "Помощь", icon: Headphones },
        ];

  // Temporary mock role gate for preview only. This is not production auth or a security boundary.
  if (requiredMockRole && authState.user?.role !== requiredMockRole) {
    return <MockRoleGate role={requiredMockRole} onEnter={() => login(requiredMockRole)} />;
  }

  if (zone === "client") {
    return (
      <div className="rivant-client-bg relative min-h-screen text-slate-900">
        <div className="min-h-screen w-full max-w-none overflow-hidden bg-[#F3F5F8]">
          <header className="rivant-client-header relative z-30 border-b border-white/10 bg-[#0B111A] px-4 py-4 text-white sm:px-6 lg:px-8">
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -right-20 -top-28 h-64 w-64 rounded-full bg-[#15BDEB]/16 blur-3xl" />
              <div className="absolute left-1/2 top-0 h-20 w-80 -translate-x-1/2 rounded-full bg-[#B6FF3B]/10 blur-3xl" />
            </div>
            <div className="rivant-client-header-inner relative grid grid-cols-[1fr_auto] items-center gap-3 xl:grid-cols-[220px_1fr_220px]">
              <Link
                href="/"
                className="inline-flex items-center gap-3 pl-1 text-xl font-black tracking-[0.48em] text-white"
              >
                RIVANT
              </Link>
              <nav className="rivant-client-nav order-3 col-span-2 mx-auto flex w-full max-w-[720px] overflow-x-auto rounded-full border border-white/10 bg-white/5 p-1 shadow-[0_16px_38px_rgba(0,0,0,0.22)] backdrop-blur xl:order-none xl:col-span-1">
                {clientTabs.map((item) => {
                  const active =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname === item.href ||
                        pathname.startsWith(`${item.href}/`) ||
                        (item.href === "/orders" && pathname.startsWith("/deal"));
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={cn(
                        "inline-flex min-w-max flex-1 items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-bold transition",
                        active &&
                          "bg-[#15BDEB] text-[#06111D] shadow-[0_0_0_1px_rgba(255,255,255,0.18),0_12px_28px_rgba(21,189,235,0.28)]",
                        !active && "text-slate-300 hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <item.icon size={15} />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
              <div className="rivant-client-actions flex flex-wrap items-center justify-end gap-2">
                <PreviewRoleSwitch
                  currentRole={authState.user?.role}
                  onRoleChange={login}
                  onReset={resetMockState}
                  compact
                />
                {authState.isAuthenticated ? (
                  <>
                    <Link
                      href="/account"
                      className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/10 px-3 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-white/15"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#B6FF3B] text-xs text-[#0B111A]">
                        CL
                      </span>
                      Профиль
                    </Link>
                    <button
                      onClick={logout}
                      className="rounded-full px-3 py-2 text-sm font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
                    >
                      Выйти
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => login()}
                    className="rounded-full bg-white px-4 py-2 text-sm font-bold text-[#0B111A] shadow-[0_12px_28px_rgba(255,255,255,0.12)] transition hover:bg-[#B6FF3B]"
                  >
                    Войти
                  </button>
                )}
              </div>
            </div>
            <MobileTopBar
              currentRole={authState.user?.role}
              onOpenDemo={() => setMobileDemoOpen(true)}
              dark
            />
          </header>
          <main
            className={cn(
              "relative mx-auto w-full",
              pathname === "/" ? "max-w-none" : "max-w-[1320px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7",
            )}
          >
            <PreviewDemoPanel
              currentRole={authState.user?.role}
              deals={deals}
              lastDealId={lastDealId}
              onRoleChange={login}
              onCreateDeal={createDemoDeal}
              onClientSentUsdt={advanceClientSentUsdt}
              onMerchantAccept={merchantAcceptDemoDeal}
              onMerchantRubSent={merchantMarkRubSent}
              onMerchantProof={markMerchantProofUploaded}
              onClientConfirm={clientConfirmRubReceived}
              onReset={resetDemoDealFlow}
              onNavigate={router.push}
              compact={pathname === "/"}
            />
            {children}
          </main>
          <MobileBottomNav pathname={pathname} items={mobileNavItems} />
          <MobileDemoSheet
            open={mobileDemoOpen}
            currentRole={authState.user?.role}
            onRoleChange={(role) => {
              login(role);
              setMobileDemoOpen(false);
            }}
            onReset={() => {
              resetMockState();
              setMobileDemoOpen(false);
            }}
            onClose={() => setMobileDemoOpen(false)}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "min-h-screen lg:grid lg:grid-cols-[190px_1fr]",
        zone === "merchant" ? "merchant-shell" : "bg-[#03070d]",
      )}
      data-theme={zone === "merchant" ? theme : undefined}
    >
      {zone === "merchant" ? (
        <MobileTopBar currentRole={authState.user?.role} onOpenDemo={() => setMobileDemoOpen(true)} />
      ) : null}
      <aside className="merchant-aside border-b border-line px-3 py-5 backdrop-blur-xl lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
        <Link
          href={zone === "merchant" ? "/merchant" : zone === "admin" ? "/admin" : "/"}
          className="merchant-brand flex items-center rounded-xl px-3 py-0"
        >
          <span>
            <span className="merchant-logo-title block text-[26px] font-black uppercase leading-none tracking-[0.08em]">
              RIVANT
            </span>
            <span className="merchant-logo-sub mt-1 block text-[9px] font-black uppercase tracking-[0.34em]">
              {zone === "admin" ? "INTERNAL SYSTEM" : zone === "merchant" ? "DYNAMIC FINTECH" : "Управляемый обмен"}
            </span>
          </span>
        </Link>

        <nav className="mt-6 grid gap-1">
          {navItems.map((item) => {
            const active = isNavItemActive(pathname, item.href);
            return (
              <Link
                key={item.label}
                href={item.disabled ? "/" : item.href}
                className={cn(
                  "merchant-nav-item flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-bold transition",
                  active && "bg-brand-500/12 text-brand-100 ring-1 ring-brand-400/25",
                  !active && "hover:bg-white/5",
                  item.disabled && "pointer-events-none opacity-45",
                )}
              >
                <item.icon size={18} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {zone === "merchant" ? (
          <div className="merchant-sidebar-card mt-auto rounded-lg border p-4">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Headphones size={17} />
              Поддержка 24/7
            </div>
            <div className="mt-3 text-xs font-bold text-[#2563eb]">support@rivant.io</div>
            <button className="mt-4 flex w-full items-center justify-center gap-2 rounded-md border border-[#2563eb]/35 bg-white px-3 py-2 text-xs font-bold text-[#2563eb]">
              Написать в чат
            </button>
          </div>
        ) : null}
      </aside>

      <div className="min-w-0">
        <header className="merchant-header sticky top-0 z-20 border-b px-5 backdrop-blur-xl">
          <div className="merchant-header-inner flex min-h-[68px] items-center justify-between gap-4">
            <div className="merchant-top-left flex items-center gap-4">
              <h1 className="merchant-title text-sm font-black tracking-normal">
                {zone === "merchant" ? "Мерчант" : titleForPath(pathname)}
              </h1>
              {zone === "merchant" ? (
                <span className="merchant-code-pill">
                  RVNT-7X93-PLAT
                  <Copy size={14} />
                </span>
              ) : null}
            </div>
            <div className="merchant-top-right flex items-center gap-4 text-xs font-bold">
              {zone === "merchant" ? (
                <PreviewRoleSwitch currentRole={authState.user?.role} onRoleChange={login} onReset={resetMockState} />
              ) : null}
              {zone === "merchant" ? (
                <span className="merchant-online-status inline-flex items-center gap-2 text-sm font-black">
                  <span className="h-2 w-2 rounded-full bg-[#16a34a]" />
                  Online
                </span>
              ) : null}
              {zone === "merchant" ? (
                <div className="merchant-notification-popover">
                  <button
                    type="button"
                    className="merchant-bell"
                    aria-label="Открыть уведомления"
                    aria-expanded={notificationsOpen}
                    onClick={() => setNotificationsOpen((open) => !open)}
                  >
                    <Bell size={18} />
                    <i>{merchantUnreadNotificationCount}</i>
                  </button>
                  {notificationsOpen ? (
                    <div className="merchant-notification-dropdown" role="menu" aria-label="Уведомления">
                      <header>
                        <strong>Уведомления</strong>
                        <Link href="/merchant/settings" onClick={() => setNotificationsOpen(false)}>
                          Все
                        </Link>
                      </header>
                      <div className="merchant-notification-dropdown-list">
                        {merchantHeaderNotifications.map((item) => (
                          <Link
                            key={item.id}
                            href="/merchant/requests"
                            className={cn("merchant-notification-dropdown-item", item.tone)}
                            role="menuitem"
                            onClick={() => setNotificationsOpen(false)}
                          >
                            <span />
                            <b>
                              {item.title}
                              <small>{item.text}</small>
                            </b>
                            <time>{item.time}</time>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {zone === "merchant" ? (
                <button
                  type="button"
                  aria-label={theme === "dark" ? "Включить светлую тему" : "Включить темную тему"}
                  aria-pressed={theme === "dark"}
                  onClick={toggleTheme}
                  className={cn(
                    "merchant-theme-toggle inline-flex items-center gap-2 rounded-full border px-2 py-1",
                    theme === "dark" && "is-dark",
                  )}
                >
                  {theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}
                  {theme === "dark" ? (
                    <ToggleRight size={28} className="text-[#38bdf8]" />
                  ) : (
                    <ToggleLeft size={28} className="text-[#2563eb]" />
                  )}
                </button>
              ) : null}
              {zone === "merchant" ? (
                <span className="merchant-user-pill">
                  <b>D</b>
                  Онлайн
                </span>
              ) : null}
              {zone !== "merchant" ? (
                <>
                  <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-emerald-200">
                    <BadgeCheck size={14} />
                    Сервис доступен
                  </span>
                  <span className="inline-flex items-center gap-2 rounded-full border border-brand-400/20 bg-brand-400/10 px-3 py-2 text-brand-100">
                    <RadioTower size={14} />
                    TRC20
                  </span>
                  {zone === "admin" ? (
                    <span className="inline-flex items-center gap-2 rounded-full border border-orange-400/20 bg-orange-400/10 px-3 py-2 text-orange-100">
                      <Settings size={14} />
                      Внутренний доступ
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </header>
        {zone === "merchant" ? (
          <div className="px-5 pt-5">
            <PreviewDemoPanel
              currentRole={authState.user?.role}
              deals={deals}
              lastDealId={lastDealId}
              onRoleChange={login}
              onCreateDeal={createDemoDeal}
              onClientSentUsdt={advanceClientSentUsdt}
              onMerchantAccept={merchantAcceptDemoDeal}
              onMerchantRubSent={merchantMarkRubSent}
              onMerchantProof={markMerchantProofUploaded}
              onClientConfirm={clientConfirmRubReceived}
              onReset={resetDemoDealFlow}
              onNavigate={router.push}
              merchantSurface
            />
          </div>
        ) : null}
        <main className="merchant-main mx-auto w-full px-5 py-5">{children}</main>
      </div>
      {zone === "merchant" ? (
        <>
          <MobileBottomNav pathname={pathname} items={mobileNavItems} merchant />
          <MobileDemoSheet
            open={mobileDemoOpen}
            currentRole={authState.user?.role}
            onRoleChange={(role) => {
              login(role);
              setMobileDemoOpen(false);
            }}
            onReset={() => {
              resetMockState();
              setMobileDemoOpen(false);
            }}
            onClose={() => setMobileDemoOpen(false)}
          />
        </>
      ) : null}
    </div>
  );
}

function MobileTopBar({
  currentRole,
  onOpenDemo,
  dark = false,
}: {
  currentRole?: MockRole;
  onOpenDemo: () => void;
  dark?: boolean;
}) {
  return (
    <div className={cn("mobile-top-bar", dark && "is-dark")}>
      <Link href="/" className="mobile-brand" aria-label="Rivant">
        Rivant
      </Link>
      <button type="button" className="mobile-demo-trigger" onClick={onOpenDemo}>
        <span>{currentRole === "merchant" ? "Исполнитель" : "Клиент"}</span>
        <ChevronDown size={16} />
      </button>
    </div>
  );
}

function MobileBottomNav({
  pathname,
  items,
  merchant = false,
}: {
  pathname: string;
  items: NavItem[];
  merchant?: boolean;
}) {
  return (
    <nav className={cn("mobile-bottom-nav", merchant && "is-merchant")} aria-label="Основная навигация">
      {items.map((item) => {
        const active = isNavItemActive(pathname, item.href) || (item.href === "/orders" && pathname.startsWith("/deal"));
        return (
          <Link key={`${item.href}-${item.label}`} href={item.href} className={cn(active && "active")}>
            <item.icon size={19} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function MobileDemoSheet({
  open,
  currentRole,
  onRoleChange,
  onReset,
  onClose,
}: {
  open: boolean;
  currentRole?: MockRole;
  onRoleChange: (role: MockRole) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div className="mobile-sheet-backdrop">
      <button type="button" className="mobile-sheet-scrim" aria-label="Закрыть демо-режим" onClick={onClose} />
      <section
        className="mobile-demo-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Демонстрационный режим"
      >
        <div className="mobile-sheet-handle" />
        <h2>Демо-режим</h2>
        <p>Демонстрационный режим. Данные хранятся в браузере.</p>
        <div className="mobile-sheet-actions">
          <button
            type="button"
            className={cn(currentRole === "client" && "active")}
            onClick={() => onRoleChange("client")}
          >
            Смотреть как клиент
          </button>
          <button
            type="button"
            className={cn(currentRole === "merchant" && "active")}
            onClick={() => onRoleChange("merchant")}
          >
            Смотреть как исполнитель
          </button>
          <button type="button" className="danger" onClick={onReset}>
            Сбросить demo-данные
          </button>
        </div>
      </section>
    </div>
  );
}

function MockRoleGate({ role, onEnter }: { role: MockRole; onEnter: () => void }) {
  const isAdmin = role === "admin";

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#03070d] px-4 text-white">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.045] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.32)]">
        <div className="text-xs font-black uppercase tracking-[0.18em] text-brand-100">
          {isAdmin ? "Admin preview" : "Merchant preview"}
        </div>
        <h1 className="mt-3 text-2xl font-black">{isAdmin ? "Внутренний доступ" : "Кабинет исполнителя"}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          {isAdmin
            ? "Внутренний preview-доступ скрыт от основного режима просмотра."
            : "Для просмотра кабинета исполнителя включите режим “Исполнитель”."}
        </p>
        <button
          type="button"
          onClick={onEnter}
          className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#15BDEB] px-4 py-2.5 text-sm font-black text-[#06111D] transition hover:bg-[#42d5f6]"
        >
          {isAdmin ? "Войти как admin" : "Включить режим исполнителя"}
        </button>
      </section>
    </div>
  );
}

function PreviewRoleSwitch({
  currentRole,
  onRoleChange,
  onReset,
  compact = false,
}: {
  currentRole?: MockRole;
  onRoleChange: (role: MockRole) => void;
  onReset: () => void;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "preview-role-switch flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-black",
        compact ? "border-white/12 bg-white/[0.08] text-white" : "border-[#dbe3ec] bg-white text-slate-700",
      )}
      aria-label="Режим просмотра"
    >
      <span className={compact ? "text-slate-300" : "hidden text-slate-500 xl:inline"}>
        Демонстрационный режим
      </span>
      <button
        type="button"
        onClick={() => onRoleChange("client")}
        className={cn(
          "rounded-full px-2.5 py-1 transition",
          currentRole === "client"
            ? "bg-[#B6FF3B] text-[#07101D]"
            : compact
              ? "text-slate-200 hover:bg-white/10"
              : "text-slate-500 hover:bg-slate-100",
        )}
      >
        Клиент
      </button>
      <button
        type="button"
        onClick={() => onRoleChange("merchant")}
        className={cn(
          "rounded-full px-2.5 py-1 transition",
          currentRole === "merchant"
            ? "bg-[#15BDEB] text-[#06111D]"
            : compact
              ? "text-slate-200 hover:bg-white/10"
              : "text-slate-500 hover:bg-slate-100",
        )}
      >
        Исполнитель
      </button>
      <button
        type="button"
        onClick={onReset}
        className={cn(
          "rounded-full px-2.5 py-1 transition",
          compact ? "text-slate-300 hover:bg-white/10 hover:text-white" : "text-slate-500 hover:bg-slate-100",
        )}
      >
        Сбросить demo-данные
      </button>
    </div>
  );
}

function PreviewDemoPanel({
  currentRole,
  deals,
  lastDealId,
  onRoleChange,
  onCreateDeal,
  onClientSentUsdt,
  onMerchantAccept,
  onMerchantRubSent,
  onMerchantProof,
  onClientConfirm,
  onReset,
  onNavigate,
  compact = false,
  merchantSurface = false,
}: {
  currentRole?: MockRole;
  deals: Pick<Deal, "id" | "status" | "events">[];
  lastDealId: string | null;
  onRoleChange: (role: MockRole) => void;
  onCreateDeal: () => { id: string };
  onClientSentUsdt: (dealId: string) => boolean;
  onMerchantAccept: (dealId: string) => boolean;
  onMerchantRubSent: (dealId: string) => boolean;
  onMerchantProof: (dealId: string) => void;
  onClientConfirm: (dealId: string) => boolean;
  onReset: () => void;
  onNavigate: (href: string) => void;
  compact?: boolean;
  merchantSurface?: boolean;
}) {
  const activeDeal = deals.find((deal) => deal.id === lastDealId) ?? deals[0] ?? null;
  const dealId = activeDeal?.id ?? null;
  const canClientSend = activeDeal
    ? ["rate_locked", "waiting_for_usdt", "dispatching_executor", "executor_assigned", "executor_accepted"].includes(
        activeDeal.status,
      )
    : false;
  const canMerchantAccept = activeDeal
    ? ["executor_assigned", "usdt_received"].includes(activeDeal.status)
    : false;
  const canMerchantPay = activeDeal ? activeDeal.status === "rub_payout_in_progress" : false;
  const proofIsUploaded = activeDeal?.events.some((event) => event.type === "merchant_uploaded_proof") ?? false;
  const canUploadProof = activeDeal ? !proofIsUploaded && activeDeal.status === "rub_sent" : false;
  const canClientConfirm = activeDeal
    ? ["rub_sent", "waiting_client_confirmation"].includes(activeDeal.status)
    : false;

  const openClientDeal = () => {
    if (!dealId) return;
    onRoleChange("client");
    onNavigate(`/deal/${dealId}`);
  };

  const buttonClass = merchantSurface
    ? "rounded-md border border-[#d7e0ea] bg-white px-3 py-2 text-xs font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
    : "rounded-full border border-white/12 bg-white/10 px-3 py-2 text-xs font-black text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-45";
  const panelClass = merchantSurface
    ? "preview-demo-panel rounded-xl border border-[#dbe3ec] bg-white p-3 text-slate-800 shadow-sm"
    : "preview-demo-panel mx-auto mb-4 w-[min(1320px,calc(100%-32px))] rounded-2xl border border-white/10 bg-[#0B111A] p-3 text-white shadow-[0_18px_50px_rgba(15,23,42,0.18)]";

  return (
    <section className={cn(panelClass, compact && "mt-4")} aria-label="Провести тестовую сделку">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <div className="text-sm font-black">Провести тестовую сделку</div>
          <p className={cn("mt-1 text-xs leading-5", merchantSurface ? "text-slate-500" : "text-slate-300")}>
            {demoFlowInstruction}
          </p>
          <p className={cn("mt-1 text-xs", merchantSurface ? "text-slate-400" : "text-slate-400")}>
            Текущий режим: {currentRole === "merchant" ? "Исполнитель" : currentRole === "client" ? "Клиент" : "не выбран"}
            {dealId ? ` · сделка ${dealId}` : ""}
          </p>
        </div>
        <div className="preview-demo-actions flex flex-wrap gap-2">
          <button
            type="button"
            className={buttonClass}
            onClick={() => {
              onRoleChange("client");
              const deal = onCreateDeal();
              onNavigate(`/deal/${deal.id}`);
            }}
          >
            1. Создать заявку
          </button>
          <button type="button" className={buttonClass} disabled={!dealId} onClick={openClientDeal}>
            2. Открыть Deal Room клиента
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!dealId || !canClientSend}
            onClick={() => {
              if (!dealId) return;
              onRoleChange("client");
              onClientSentUsdt(dealId);
              onNavigate(`/deal/${dealId}`);
            }}
          >
            3. Я отправил USDT
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!dealId}
            onClick={() => {
              onRoleChange("merchant");
              onNavigate("/merchant");
            }}
          >
            4. Перейти как исполнитель
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!dealId || !canMerchantAccept}
            onClick={() => {
              if (!dealId) return;
              onRoleChange("merchant");
              onMerchantAccept(dealId);
              onNavigate(`/merchant/deals/${dealId}`);
            }}
          >
            5. Принять заявку
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!dealId || !canMerchantPay}
            onClick={() => {
              if (!dealId) return;
              onRoleChange("merchant");
              onMerchantRubSent(dealId);
              onNavigate(`/merchant/deals/${dealId}`);
            }}
          >
            6. Отметить RUB отправленными
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!dealId || !canUploadProof}
            onClick={() => {
              if (!dealId) return;
              onRoleChange("merchant");
              onMerchantProof(dealId);
              onNavigate(`/merchant/deals/${dealId}`);
            }}
          >
            {proofIsUploaded ? "Чек загружен" : "Загрузить чек"}
          </button>
          <button type="button" className={buttonClass} disabled={!dealId} onClick={openClientDeal}>
            7. Вернуться как клиент
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!dealId || !canClientConfirm}
            onClick={() => {
              if (!dealId) return;
              onRoleChange("client");
              onClientConfirm(dealId);
              onNavigate(`/deal/${dealId}`);
            }}
          >
            8. Подтвердить получение
          </button>
          <button
            type="button"
            className={cn(buttonClass, merchantSurface ? "text-red-600" : "text-red-100")}
            onClick={() => {
              onReset();
              onRoleChange("client");
              onNavigate("/");
            }}
          >
            Сбросить demo
          </button>
        </div>
      </div>
    </section>
  );
}
