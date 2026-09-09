"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  BarChart3,
  CircleDollarSign,
  Clock3,
  Headphones,
  LayoutDashboard,
  ListChecks,
  Menu,
  MessageSquareWarning,
  Settings,
  ShieldAlert,
  UserCircle,
  UserPlus,
  WalletCards,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { demoFlowInstruction } from "@/lib/demo-flow";
import { useMockStore } from "@/lib/mock-store";
import { useAuthV1 } from "@/lib/auth/auth-v1-client";
import { readClientAccessStatus } from "@/lib/client-ui-api";
import type { Deal, MockRole } from "@/lib/types";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  disabled?: boolean;
};

const SHOW_DEMO_CONTROLS = process.env.NEXT_PUBLIC_SHOW_DEMO_CONTROLS === "true";
const IS_EXPLICIT_MOCK_MODE = process.env.NEXT_PUBLIC_APP_MODE === "mock";

function zoneForPath(pathname: string) {
  if (pathname.startsWith("/support-center")) return "support";
  if (pathname.startsWith("/admin")) return "admin";
  if (pathname.startsWith("/merchant")) return "merchant";
  return "client";
}

function bypassesAppShell(pathname: string) {
  return (
    pathname === "/beta-access" ||
    pathname === "/login" ||
    pathname.startsWith("/merchant/login") ||
    pathname.startsWith("/merchant/register") ||
    pathname.startsWith("/merchant/setup-2fa") ||
    pathname.startsWith("/merchant/verify-2fa") ||
    pathname.startsWith("/merchant/pending-activation") ||
    pathname.startsWith("/client/setup-2fa") ||
    pathname.startsWith("/client/verify-2fa") ||
    pathname.startsWith("/staff/") ||
    pathname.startsWith("/control/")
  );
}

function titleForPath(pathname: string) {
  if (pathname.startsWith("/support-center")) return "Support Center";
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
  if (pathname.startsWith("/merchant")) return "Панель мерчанта";
  if (pathname.startsWith("/admin/support")) return "Обращения";
  if (pathname.startsWith("/admin/deals")) return "Сделки";
  if (pathname.startsWith("/admin/overdue")) return "Просрочки";
  if (pathname.startsWith("/admin")) return "Control Center";
  return "Обмен";
}

function isNavItemActive(pathname: string, href: string) {
  if (href === "/" || href === "/merchant" || href === "/admin" || href === "/support-center") {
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
    logout: logoutMock,
    createDemoDeal,
    advanceClientSentUsdt,
    merchantAcceptDemoDeal,
    merchantMarkRubSent,
    markMerchantProofUploaded,
    clientConfirmRubReceived,
    resetDemoDealFlow,
  } = useMockStore();
  const { user: authV1User, logout: logoutAuthV1 } = useAuthV1();
  const [clientMenuOpen, setClientMenuOpen] = useState(false);
  const [legacyClientAccess, setLegacyClientAccess] = useState(false);
  const clientMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const clientMenuRef = useRef<HTMLElement>(null);
  const zone = zoneForPath(pathname);
  const shellBypassed = bypassesAppShell(pathname);
  const clientAuthenticated =
    (authV1User?.role === "client" && authV1User.status === "active") ||
    (IS_EXPLICIT_MOCK_MODE && authState.user?.role === "client") ||
    legacyClientAccess;

  const beginClientLogin = () => {
    if (IS_EXPLICIT_MOCK_MODE) login("client");
    else router.push("/login");
  };

  const endAuthSession = async (nextPath = "/login") => {
    if (!authV1User && IS_EXPLICIT_MOCK_MODE) logoutMock();
    else if (!(await logoutAuthV1())) return;
    router.push(nextPath);
  };

  useEffect(() => {
    setClientMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (shellBypassed || zone !== "client" || IS_EXPLICIT_MOCK_MODE || authV1User) {
      setLegacyClientAccess(false);
      return;
    }
    let cancelled = false;
    void readClientAccessStatus().then((authenticated) => {
      if (!cancelled) setLegacyClientAccess(authenticated);
    });
    return () => {
      cancelled = true;
    };
  }, [authV1User, shellBypassed, zone]);

  useEffect(() => {
    if (!clientMenuOpen) return;

    const menu = clientMenuRef.current;
    const menuTrigger = clientMenuTriggerRef.current;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    menu?.querySelector<HTMLElement>("[data-drawer-initial-focus]")?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setClientMenuOpen(false);
        return;
      }

      if (event.key !== "Tab" || !menu) return;

      const focusableElements = Array.from(
        menu.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements.at(-1);
      if (!firstElement || !lastElement) return;

      if (!menu.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? lastElement : firstElement).focus();
        return;
      }

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      menuTrigger?.focus();
    };
  }, [clientMenuOpen]);

  if (shellBypassed) return children;

  const clientTabs: NavItem[] = [
    { href: "/", label: "Обмен", icon: CircleDollarSign },
    ...(clientAuthenticated
      ? [
          { href: "/orders", label: "Сделки", icon: Clock3 },
          { href: "/aml", label: "AML", icon: ShieldAlert },
          { href: "/support", label: "Поддержка", icon: Headphones },
        ]
      : []),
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
  const adminNav: NavItem[] = [
    { href: "/admin", label: "Очереди", icon: LayoutDashboard },
    { href: "/admin/access", label: "Команда / Доступы", icon: UserPlus },
    { href: "/admin/deals", label: "Сделки", icon: ListChecks },
    { href: "/admin/overdue", label: "Просрочки", icon: Clock3 },
    { href: "/admin/support", label: "Обращения", icon: Headphones },
  ];
  const supportNav: NavItem[] = [{ href: "/support-center", label: "Обращения", icon: Headphones }];
  const navItems =
    zone === "merchant" ? merchantNav : zone === "admin" ? adminNav : zone === "support" ? supportNav : [];
  const requiredMockRole: MockRole | null = zone === "merchant" ? "merchant" : zone === "admin" ? "admin" : null;
  const mobileNavItems =
    zone === "merchant"
      ? [
          { href: "/merchant", label: "Обзор", icon: LayoutDashboard },
          { href: "/merchant/requests", label: "Заявки", icon: ListChecks },
          { href: lastDealId ? `/merchant/deals/${lastDealId}` : "/merchant/requests", label: "Сделки", icon: Clock3 },
          { href: "/merchant/payments", label: "Платежи", icon: WalletCards },
        ]
      : zone === "admin"
        ? adminNav
        : zone === "support"
          ? supportNav
          : clientTabs;

  // Temporary mock role gate for preview only. This is not production auth or a security boundary.
  if (IS_EXPLICIT_MOCK_MODE && requiredMockRole && authState.user?.role !== requiredMockRole) {
    return <MockRoleGate role={requiredMockRole} onEnter={() => login(requiredMockRole)} />;
  }

  if (zone === "client") {
    return (
      <div className="rivant-client-bg relative min-h-screen text-slate-900">
        <div className="min-h-screen w-full max-w-none overflow-hidden bg-[#F3F5F8]">
          <header className="rivant-client-header relative z-30 border-b border-slate-200/80 bg-white/90 px-4 py-3 text-[#0A1526] shadow-[0_1px_0_rgba(15,23,42,0.02)] backdrop-blur-xl sm:px-6 lg:px-8">
            <div className="rivant-client-header-inner relative mx-auto grid max-w-[1240px] grid-cols-[1fr_auto_1fr] items-center gap-5">
              <Link
                href="/"
                className="inline-flex items-center gap-2.5 pl-1 text-xl font-black tracking-[0.28em] text-[#071427]"
              >
                <RivantBrandMark className="h-8 w-8 shrink-0 drop-shadow-[0_5px_9px_rgba(25,118,210,0.20)]" />
                <span>RIVANT</span>
              </Link>
              <nav
                className="rivant-client-nav mx-auto flex items-center rounded-full bg-[#F2F5F8] p-1"
                aria-label="Основная навигация"
              >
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
                        "inline-flex min-w-max items-center justify-center rounded-full px-5 py-2 text-sm font-bold transition duration-200",
                        active && "bg-white text-[#1768B5] shadow-[0_3px_10px_rgba(15,42,75,0.09)]",
                        !active && "text-slate-500 hover:text-slate-900",
                      )}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
              <div className="rivant-client-actions flex flex-wrap items-center justify-end gap-2">
                {clientAuthenticated ? (
                  <>
                    <Link
                      href="/account"
                      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm transition hover:border-[#9EC9ED] hover:text-[#1768B5]"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EAF4FD] text-xs text-[#1768B5]">
                        CL
                      </span>
                      Аккаунт
                    </Link>
                    <button
                      onClick={() => void endAuthSession()}
                      className="rounded-full px-2 py-2 text-sm font-bold text-slate-400 transition hover:text-slate-700"
                    >
                      Выйти
                    </button>
                  </>
                ) : (
                  <button
                    onClick={beginClientLogin}
                    className="rounded-full bg-[#1976D2] px-5 py-2.5 text-sm font-bold text-white shadow-[0_8px_20px_rgba(25,118,210,0.20)] transition hover:bg-[#1269BE]"
                  >
                    Войти
                  </button>
                )}
              </div>
            </div>
            <MobileTopBar>
              <div className="flex items-center gap-2">
                {clientAuthenticated ? (
                  <Link
                    href="/account"
                    className="inline-flex min-h-10 items-center rounded-full bg-[#F1F4F8] px-4 text-xs font-black text-[#0A1526]"
                  >
                    Кабинет
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={beginClientLogin}
                    className="inline-flex min-h-10 items-center rounded-full bg-[#F1F4F8] px-4 text-xs font-black text-[#0A1526]"
                  >
                    Войти
                  </button>
                )}
                <button
                  ref={clientMenuTriggerRef}
                  type="button"
                  onClick={() => setClientMenuOpen(true)}
                  className="grid h-10 w-10 place-items-center rounded-full text-[#0A1526] transition active:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1976D2]"
                  aria-label="Открыть меню"
                  aria-expanded={clientMenuOpen}
                  aria-controls="client-mobile-menu"
                >
                  <Menu size={23} strokeWidth={2.2} />
                </button>
              </div>
            </MobileTopBar>
          </header>
          <main
            className={cn(
              "relative mx-auto w-full",
              pathname === "/" ? "max-w-none" : "max-w-[1320px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7",
            )}
          >
            {SHOW_DEMO_CONTROLS ? (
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
            ) : null}
            {children}
          </main>
        </div>
        {mobileNavItems.length > 1 ? <MobileBottomNav pathname={pathname} items={mobileNavItems} /> : null}
        {clientMenuOpen ? (
          <div className="fixed inset-0 z-[100] flex justify-end bg-slate-950/30 backdrop-blur-sm" role="presentation">
            <button
              type="button"
              className="absolute inset-0"
              aria-label="Закрыть меню"
              onClick={() => setClientMenuOpen(false)}
            />
            <aside
              id="client-mobile-menu"
              ref={clientMenuRef}
              className="client-mobile-menu relative z-10 flex h-full w-[min(86vw,340px)] flex-col bg-white p-5 shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="Меню Rivant"
              tabIndex={-1}
            >
              <div className="flex items-center justify-between">
                <span className="text-lg font-black tracking-[0.24em] text-[#071427]">RIVANT</span>
                <button
                  type="button"
                  onClick={() => setClientMenuOpen(false)}
                  className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1976D2]"
                  aria-label="Закрыть меню"
                  data-drawer-initial-focus
                >
                  <X size={19} />
                </button>
              </div>
              <nav className="mt-8 grid gap-1" aria-label="Мобильное меню">
                {clientTabs.map((item) => {
                  const active =
                    isNavItemActive(pathname, item.href) || (item.href === "/orders" && pathname.startsWith("/deal"));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setClientMenuOpen(false)}
                      className={cn(
                        "flex min-h-12 items-center gap-3 rounded-2xl px-3 text-sm font-black text-slate-700 transition active:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1976D2]",
                        active && "bg-[#EEF6FF] text-[#1768B5]",
                      )}
                      aria-current={active ? "page" : undefined}
                    >
                      <item.icon size={19} strokeWidth={1.9} />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
              <div className="mt-auto border-t border-slate-100 pt-4">
                {clientAuthenticated ? (
                  <>
                    <Link
                      href="/account"
                      onClick={() => setClientMenuOpen(false)}
                      className="flex min-h-12 items-center gap-3 rounded-2xl px-3 text-sm font-black text-slate-700"
                    >
                      <UserCircle size={19} /> Аккаунт
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        void endAuthSession();
                        setClientMenuOpen(false);
                      }}
                      className="min-h-11 w-full text-left px-3 text-sm font-bold text-slate-400"
                    >
                      Выйти
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      beginClientLogin();
                      setClientMenuOpen(false);
                    }}
                    className="min-h-12 w-full rounded-2xl bg-[#1976D2] px-4 text-sm font-black text-white"
                  >
                    Войти
                  </button>
                )}
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "min-h-screen lg:grid lg:grid-cols-[164px_1fr]",
        zone === "merchant" ? "merchant-shell" : "merchant-shell control-shell",
      )}
    >
      {zone === "merchant" ? (
        <MobileTopBar href="/merchant" />
      ) : zone === "admin" ? (
        <MobileTopBar href="/admin" />
      ) : (
        <MobileTopBar href="/support-center" />
      )}
      <aside className="merchant-aside border-b border-line px-2.5 py-4 backdrop-blur-xl lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
        <Link
          href={zone === "merchant" ? "/merchant" : zone === "admin" ? "/admin" : "/support-center"}
          className="merchant-brand flex items-center rounded-xl px-2.5 py-0"
        >
          <span>
            <span className="merchant-logo-title block text-[22px] font-black uppercase leading-none tracking-[0.09em]">
              RIVANT
            </span>
            <span className="merchant-logo-sub mt-1 block text-[9px] font-black uppercase tracking-[0.34em]">
              {zone === "admin" ? "CONTROL CENTER" : zone === "support" ? "CASE OPERATIONS" : "DYNAMIC FINTECH"}
            </span>
          </span>
        </Link>

        <nav className="mt-5 grid gap-0.5">
          {navItems.map((item) => {
            const active = isNavItemActive(pathname, item.href);
            return (
              <Link
                key={item.label}
                href={item.disabled ? "/" : item.href}
                className={cn(
                  "merchant-nav-item flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-xs font-bold transition",
                  active && "bg-brand-500/12 text-brand-100 ring-1 ring-brand-400/25",
                  !active && "hover:bg-white/5",
                  item.disabled && "pointer-events-none opacity-45",
                )}
              >
                <item.icon size={16} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {zone === "merchant" ? (
          <Link
            href="/merchant/disputes"
            className="mt-auto flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-xs font-black text-slate-500 transition hover:bg-[#EEF5FF] hover:text-[#1C63E7]"
          >
            <Headphones size={15} /> Поддержка
          </Link>
        ) : null}
      </aside>

      <div className="min-w-0">
        <header className="merchant-header sticky top-0 z-20 border-b px-5 backdrop-blur-xl">
          <div className="merchant-header-inner flex min-h-[56px] items-center justify-between gap-4">
            <div className="merchant-top-left flex items-center gap-4">
              <h1 className="merchant-title text-sm font-black tracking-normal">{titleForPath(pathname)}</h1>
            </div>
            <div className="merchant-top-right flex items-center gap-3 text-xs font-bold">
              {zone === "admin" || zone === "support" ? (
                <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-blue-700">
                  <ShieldAlert size={14} /> Защищённая API-сессия
                </span>
              ) : null}
              {!IS_EXPLICIT_MOCK_MODE && authV1User ? (
                <button
                  type="button"
                  onClick={() => void endAuthSession(zone === "merchant" ? "/merchant/login" : "/control/login")}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-600 transition hover:border-slate-300 hover:text-slate-950"
                >
                  Выйти
                </button>
              ) : null}
            </div>
          </div>
        </header>
        {zone === "merchant" && SHOW_DEMO_CONTROLS ? (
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
        <main className="merchant-main mx-auto w-full px-4 py-4">{children}</main>
      </div>
      <MobileBottomNav pathname={pathname} items={mobileNavItems} merchant />
    </div>
  );
}

function MobileTopBar({
  dark = false,
  children,
  href = "/",
}: {
  dark?: boolean;
  children?: React.ReactNode;
  href?: string;
}) {
  return (
    <div className={cn("mobile-top-bar", dark && "is-dark")}>
      <Link href={href} className="mobile-brand" aria-label="Rivant">
        <RivantBrandMark className="mobile-brand-mark" />
        <span>Rivant</span>
      </Link>
      {children}
    </div>
  );
}

function RivantBrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 36 36" aria-hidden="true">
      <path d="M7 6h16.8L30 12.2l-5.5 5.5H13.2L7 11.5V6Z" fill="#2B8CF0" />
      <path d="M7 14.3h15.2l6.8 6.8-5.4 5.4H13.3L7 20.2v-5.9Z" fill="#1768D4" />
      <path d="M13.3 6v20.5L7 20.2V11.5L13.3 6Z" fill="#72BCFF" />
      <path d="m20.3 19.6 8.9 9.2h-8.4l-7.5-7.6v-1.6h7Z" fill="#0C4CAA" />
    </svg>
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
    <nav
      className={cn("mobile-bottom-nav", merchant && "is-merchant")}
      aria-label="Основная навигация"
      style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const active =
          isNavItemActive(pathname, item.href) || (item.href === "/orders" && pathname.startsWith("/deal"));
        return (
          <Link
            key={`${item.href}-${item.label}`}
            href={item.href}
            className={cn(active && "active")}
            aria-current={active ? "page" : undefined}
          >
            <item.icon size={20} strokeWidth={1.9} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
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
  const canMerchantAccept = activeDeal ? ["executor_assigned", "usdt_received"].includes(activeDeal.status) : false;
  const canMerchantPay = activeDeal ? activeDeal.status === "rub_payout_in_progress" : false;
  const proofIsUploaded = activeDeal?.events.some((event) => event.type === "merchant_uploaded_proof") ?? false;
  const canUploadProof = activeDeal ? !proofIsUploaded && activeDeal.status === "rub_sent" : false;
  const canClientConfirm = activeDeal ? ["rub_sent", "waiting_client_confirmation"].includes(activeDeal.status) : false;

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
            Текущий режим:{" "}
            {currentRole === "merchant" ? "Исполнитель" : currentRole === "client" ? "Клиент" : "не выбран"}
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
