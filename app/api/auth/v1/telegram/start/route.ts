import { NextResponse } from "next/server";

import { getAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features";
import { createSupabaseTelegramAuthorization, setSupabaseTelegramFlowCookie } from "@/lib/auth/supabase-telegram-oauth";

export const runtime = "nodejs";

export async function GET() {
  const feature = getAuthV1ClientFeatures().telegram;
  if (!feature.requested) {
    return NextResponse.json(
      { error: "Telegram login is unavailable." },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (!feature.available) {
    return NextResponse.json(
      { error: "Telegram login is unavailable." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  try {
    const authorization = await createSupabaseTelegramAuthorization();
    const response = NextResponse.redirect(authorization.authorizationUrl);
    setSupabaseTelegramFlowCookie(response, authorization.flowCookie);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "Telegram login is not configured." }, { status: 503 });
  }
}
