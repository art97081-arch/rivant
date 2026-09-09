import { NextResponse } from "next/server";

import { upsertClientIdentity } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parseClientEmailOtpVerify } from "@/lib/auth/auth-v1-contract";
import { getAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features";
import { setSupabaseFlowSession, setSupabaseMfaFactor } from "@/lib/auth/supabase-mfa-flow";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const feature = getAuthV1ClientFeatures().email;
  if (!feature.requested) {
    return NextResponse.json(
      { error: "Email login is unavailable." },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (!feature.available) {
    return NextResponse.json(
      { error: "Email login is unavailable." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = parseClientEmailOtpVerify(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    const supabase = createSupabaseServerClient();
    const verified = await supabase.auth.verifyOtp({
      email: parsed.value.email,
      token: parsed.value.code,
      type: "email",
    });
    if (verified.error || !verified.data.user || !verified.data.session) {
      throw new Error("Email OTP verification failed.");
    }
    await upsertClientIdentity({
      provider: "email",
      providerSubject: verified.data.user.id,
      authUserId: verified.data.user.id,
      displayName: null,
    });
    const factors = await supabase.auth.mfa.listFactors();
    if (factors.error) throw new Error("MFA factors could not be loaded.");
    const factor = factors.data.totp.find((item) => !item.status || item.status === "verified") ?? null;
    const response = NextResponse.json({
      ok: true,
      next: factor ? "/client/verify-2fa" : "/client/setup-2fa",
    });
    setSupabaseFlowSession(response, verified.data.session, "supabase_email_otp_mfa");
    if (factor) setSupabaseMfaFactor(response, factor.id, "login");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "The email code is invalid or expired." }, { status: 401 });
  }
}
