import { NextResponse } from "next/server";

import { createStaffRegistration } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parseStaffRegistration } from "@/lib/auth/auth-v1-contract";
import { authEmailForLogin } from "@/lib/auth/auth-v1-server";
import { setSupabaseFlowSession } from "@/lib/auth/supabase-mfa-flow";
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
  const parsed = parseStaffRegistration(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    const registration = await createStaffRegistration(parsed.value);
    const supabase = createSupabaseServerClient();
    const signedIn = await supabase.auth.signInWithPassword({
      email: authEmailForLogin(parsed.value.login),
      password: parsed.value.password,
    });
    if (signedIn.error || !signedIn.data.session || signedIn.data.user?.id !== registration.user.id) {
      throw new Error("Staff sign-in failed after registration.");
    }
    const response = NextResponse.json(
      { ok: true, next: "/staff/setup-2fa", role: registration.role },
      { status: 201 },
    );
    setSupabaseFlowSession(response, signedIn.data.session, "supabase_password_mfa");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json(
      { error: "Registration failed. Check that the invite is active and the login is not already used." },
      { status: 409 },
    );
  }
}
