import { NextResponse } from "next/server";

import { upsertClientIdentity } from "@/lib/auth/auth-v1-db";
import { getAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features";
import { setSupabaseFlowSession, setSupabaseMfaFactor } from "@/lib/auth/supabase-mfa-flow";
import { clearSupabaseTelegramFlowCookie, exchangeSupabaseTelegramCode } from "@/lib/auth/supabase-telegram-oauth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const feature = getAuthV1ClientFeatures().telegram;
  if (!feature.requested || !feature.available) {
    const response = NextResponse.json(
      { error: "Telegram login is unavailable." },
      {
        status: feature.requested ? 503 : 404,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
    clearSupabaseTelegramFlowCookie(response);
    return response;
  }
  let safeOrigin: string;
  try {
    const appOrigin = process.env.AUTH_V1_APP_ORIGIN?.trim();
    if (!appOrigin) throw new Error("Canonical app origin is missing.");
    const configured = new URL(appOrigin);
    const localHttp = configured.protocol === "http:" && ["localhost", "127.0.0.1"].includes(configured.hostname);
    if (
      (configured.protocol !== "https:" && !localHttp) ||
      configured.pathname !== "/" ||
      configured.search ||
      configured.hash
    ) {
      throw new Error("Canonical app origin is invalid.");
    }
    safeOrigin = configured.origin;
  } catch {
    return NextResponse.json({ error: "Telegram login is not configured." }, { status: 503 });
  }

  try {
    const telegram = await exchangeSupabaseTelegramCode(request);
    await upsertClientIdentity({
      provider: "telegram",
      providerSubject: telegram.subject,
      authUserId: telegram.user.id,
      displayName: telegram.displayName,
    });
    const supabase = createSupabaseServerClient();
    const restored = await supabase.auth.setSession({
      access_token: telegram.session.access_token,
      refresh_token: telegram.session.refresh_token,
    });
    if (restored.error || !restored.data.session) throw new Error("Telegram Supabase session could not be restored.");
    const factors = await supabase.auth.mfa.listFactors();
    if (factors.error) throw new Error("Telegram MFA factors could not be loaded.");
    const factor = factors.data.totp.find((item) => !item.status || item.status === "verified") ?? null;
    const response = NextResponse.redirect(new URL(factor ? "/client/verify-2fa" : "/client/setup-2fa", safeOrigin));
    setSupabaseFlowSession(response, restored.data.session, "supabase_telegram_mfa");
    if (factor) setSupabaseMfaFactor(response, factor.id, "login");
    clearSupabaseTelegramFlowCookie(response);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    const response = NextResponse.redirect(new URL("/login?error=telegram", safeOrigin));
    clearSupabaseTelegramFlowCookie(response);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
