import { NextResponse } from "next/server";

import { assertCredentialLogin } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parsePasswordLogin } from "@/lib/auth/auth-v1-contract";
import { authEmailForLogin } from "@/lib/auth/auth-v1-server";
import { setSupabaseFlowSession, setSupabaseMfaFactor } from "@/lib/auth/supabase-mfa-flow";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
  const parsed = parsePasswordLogin(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    const supabase = createSupabaseServerClient();
    const signedIn = await supabase.auth.signInWithPassword({
      email: authEmailForLogin(parsed.value.login),
      password: parsed.value.password,
    });
    if (signedIn.error || !signedIn.data.user || !signedIn.data.session) throw new Error("Credential login failed.");
    const state = await assertCredentialLogin(signedIn.data.user, parsed.value.login, parsed.value.zone);
    const factors = await supabase.auth.mfa.listFactors();
    if (factors.error) throw new Error("MFA factors could not be loaded.");
    const factor = factors.data.totp.find((item) => !item.status || item.status === "verified") ?? null;

    const setupPath = parsed.value.zone === "merchant" ? "/merchant/setup-2fa" : "/control/setup-2fa";
    const response = NextResponse.json({
      ok: true,
      next: factor ? "verify_mfa" : setupPath,
      role: state.profile.role,
    });
    setSupabaseFlowSession(response, signedIn.data.session, "supabase_password_mfa");
    if (factor) setSupabaseMfaFactor(response, factor.id, "login");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "Invalid credentials or account access is unavailable." }, { status: 401 });
  }
}
