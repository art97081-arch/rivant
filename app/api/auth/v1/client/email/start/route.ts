import { NextResponse } from "next/server";

import { isSameOriginRequest, parseClientEmailOtpStart } from "@/lib/auth/auth-v1-contract";
import { getAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features";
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
  const parsed = parseClientEmailOtpStart(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    const supabase = createSupabaseServerClient();
    const result = await supabase.auth.signInWithOtp({
      email: parsed.value.email,
      options: { shouldCreateUser: true, data: { auth_v1_kind: "email_client" } },
    });
    if (result.error) throw new Error("Email OTP could not be sent.");
  } catch {
    // Do not disclose whether the address exists or which provider owns it.
  }

  return NextResponse.json(
    { ok: true, message: "If the address can be used, a one-time code has been sent." },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
