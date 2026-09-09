import { NextResponse } from "next/server";

import { isSameOriginRequest } from "@/lib/auth/auth-v1-contract";
import { readProfileAuthState } from "@/lib/auth/auth-v1-server";
import { loadSupabaseMfaFlow, setSupabaseFlowSession, setSupabaseMfaFactor } from "@/lib/auth/supabase-mfa-flow";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  try {
    const flow = await loadSupabaseMfaFlow(request);
    const state = await readProfileAuthState(flow.user.id);
    if (!state || !["client", "merchant", "admin", "support"].includes(state.profile.role)) {
      throw new Error("Account cannot enroll mandatory MFA.");
    }
    if (
      (state.profile.role === "client" || state.profile.role === "merchant") &&
      state.accountStatus !== "pending_mfa"
    ) {
      throw new Error("MFA enrollment is not pending.");
    }
    if (state.profile.role !== "client" && state.profile.role !== "merchant" && state.mfaVerified) {
      throw new Error("Staff MFA is already enrolled.");
    }

    const listed = await flow.supabase.auth.mfa.listFactors();
    if (listed.error) throw new Error("MFA factors could not be loaded.");
    if (listed.data.totp.some((factor) => !factor.status || factor.status === "verified")) {
      throw new Error("A verified TOTP factor already exists.");
    }
    for (const factor of listed.data.all) {
      if (factor.factor_type === "totp" && factor.status === "unverified") {
        await flow.supabase.auth.mfa.unenroll({ factorId: factor.id });
      }
    }

    const enrolled = await flow.supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Rivant" });
    if (enrolled.error || !enrolled.data.totp) throw new Error("TOTP enrollment failed.");

    const audit = createSupabaseServiceRoleClient();
    const auditResult = await audit.from("auth_audit_logs").insert({
      event_type: "mfa_enrolled",
      actor_profile_id: flow.user.id,
      subject_profile_id: flow.user.id,
    });
    if (auditResult.error) {
      await flow.supabase.auth.mfa.unenroll({ factorId: enrolled.data.id });
      throw new Error("MFA enrollment audit failed.");
    }

    const response = NextResponse.json({
      factorId: enrolled.data.id,
      qrCode: enrolled.data.totp.qr_code,
      secret: enrolled.data.totp.secret,
      recovery: "backup_totp_factor",
    });
    setSupabaseFlowSession(response, flow.session, flow.authMethod);
    setSupabaseMfaFactor(response, enrolled.data.id, "enroll");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "MFA enrollment is unavailable for this session." }, { status: 401 });
  }
}
