"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  BarChart3,
  Bell,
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
import { useMockStore } from "@/lib/mock-store";
import { useTheme } from "@/lib/theme";
import type { MockRole } from "@/lib/types";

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
  const { authState, login, logout, resetMockState } = useMockStore();
  const { theme, toggleTheme } = useTheme();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const zone = zoneForPath(pathname);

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

  // Temporary mock role gate for preview only. This is not production auth or a security boundary.
  if (requiredMockRole && authState.user?.role !== requiredMockRole) {
    return <MockRoleGate role={requiredMockRole} onEnter={() => login(requiredMockRole)} />;
  }

  if (zone === "client") {
    return (
      <div className="rivant-client-bg relative min-h-screen text-slate-900">
        <div className="min-h-screen w-full max-w-none overflow-hidden bg-[#F3F5F8]">
          <header className="relative z-30 border-b border-white/10 bg-[#0B111A] px-4 py-4 text-white sm:px-6 lg:px-8">
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -right-20 -top-28 h-64 w-64 rounded-full bg-[#15BDEB]/16 blur-3xl" />
              <div className="absolute left-1/2 top-0 h-20 w-80 -translate-x-1/2 rounded-full bg-[#B6FF3B]/10 blur-3xl" />
            </div>
            <div className="relative grid grid-cols-[1fr_auto] items-center gap-3 xl:grid-cols-[220px_1fr_220px]">
              <Link
                href="/"
                className="inline-flex items-center gap-3 pl-1 text-xl font-black tracking-[0.48em] text-white"
              >
                RIVANT
              </Link>
              <nav className="order-3 col-span-2 mx-auto flex w-full max-w-[720px] overflow-x-auto rounded-full border border-white/10 bg-white/5 p-1 shadow-[0_16px_38px_rgba(0,0,0,0.22)] backdrop-blur xl:order-none xl:col-span-1">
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
              <div className="flex flex-wrap items-center justify-end gap-2">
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
          </header>
          <main
            className={cn(
              "relative mx-auto w-full",
              pathname === "/" ? "max-w-none" : "max-w-[1320px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7",
            )}
          >
            {children}
          </main>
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
          <div className="flex min-h-[68px] items-center justify-between gap-4">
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
        <main className="merchant-main mx-auto w-full px-5 py-5">{children}</main>
      </div>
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
        "flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-black",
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
