"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";

type AuthV1User = {
  id: string;
  role: "client" | "merchant" | "admin" | "support";
  status: "pending_mfa" | "pending_activation" | "active" | "suspended";
  mfaVerified: boolean;
};

type AuthV1ContextValue = {
  user: AuthV1User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<boolean>;
};

const AuthV1Context = createContext<AuthV1ContextValue | null>(null);

export function AuthV1Provider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<AuthV1User | null>(null);
  const [loading, setLoading] = useState(true);
  const skipSessionProbe =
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
    pathname.startsWith("/control/");

  const refresh = useCallback(async () => {
    if (skipSessionProbe) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const response = await fetch("/api/auth/v1/me", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) {
        setUser(null);
        return;
      }
      const payload = (await response.json()) as { user?: AuthV1User };
      setUser(payload.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [skipSessionProbe]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    const response = await fetch("/api/auth/v1/logout", { method: "POST", credentials: "same-origin" }).catch(
      () => null,
    );
    if (!response?.ok) return false;
    setUser(null);
    return true;
  }, []);

  const value = useMemo(() => ({ user, loading, refresh, logout }), [loading, logout, refresh, user]);
  return <AuthV1Context.Provider value={value}>{children}</AuthV1Context.Provider>;
}

export function useAuthV1() {
  const context = useContext(AuthV1Context);
  if (!context) throw new Error("useAuthV1 must be used inside AuthV1Provider.");
  return context;
}
