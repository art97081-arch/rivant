import { NextResponse } from "next/server";

import { markProfileMfaVerified } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parseTotpCode } from "@/lib/auth/auth-v1-contract";
import { createPersistedAuthV1Session, readProfileAuthState, setAuthV1SessionCookie } from "@/lib/auth/auth-v1-server";
import { clearSupabaseFlow, loadSupabaseMfaFlow } from "@/lib/auth/supabase-mfa-flow";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const code = parseTotpCode(payload);
  if (!code.ok) return NextResponse.json({ error: code.error }, { status: code.status });

  try {
    const flow = await loadSupabaseMfaFlow(request);
    if (!flow.factorId || !flow.mode) throw new Error("MFA factor is missing.");
    const factors = await flow.supabase.auth.mfa.listFactors();
    if (
      factors.error ||
      !factors.data.all.some((factor) => factor.id === flow.factorId && factor.factor_type === "totp")
    ) {
      throw new Error("MFA factor does not belong to the session.");
    }

    const verified = await flow.supabase.auth.mfa.challengeAndVerify({ factorId: flow.factorId, code: code.value });
    if (verified.error) throw new Error("TOTP verification failed.");
    const assurance = await flow.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assurance.error || assurance.data.currentLevel !== "aal2") throw new Error("AAL2 was not established.");

    await markProfileMfaVerified(flow.user.id);
    const state = await readProfileAuthState(flow.user.id);
    if (!state) throw new Error("MFA profile state is invalid.");
    const authMethod = flow.authMethod;
    const clientMethod = authMethod === "supabase_telegram_mfa" || authMethod === "supabase_email_otp_mfa";
    if ((state.profile.role === "client") !== clientMethod) {
      throw new Error("MFA authentication method is invalid for this role.");
    }
    const session = await createPersistedAuthV1Session(
      {
        profileId: flow.user.id,
        role: state.profile.role,
        authMethod,
        mfaVerified: true,
      },
      request,
    );
    let next: string;
    if (state.profile.role === "client") next = "/";
    else if (state.accountStatus !== "active") {
      next = state.profile.role === "merchant" ? "/merchant/pending-activation" : "/staff/pending-activation";
    } else if (state.profile.role === "merchant") next = "/merchant";
    else next = state.profile.role === "admin" ? "/admin" : "/support-center";
    const response = NextResponse.json({ ok: true, next, status: state.accountStatus });
    setAuthV1SessionCookie(response, session);
    clearSupabaseFlow(response);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "The TOTP code is invalid or the MFA session expired." }, { status: 401 });
  }
}
