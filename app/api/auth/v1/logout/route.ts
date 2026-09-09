import { NextResponse } from "next/server";

import { isSameOriginRequest } from "@/lib/auth/auth-v1-contract";
import { clearAuthV1SessionCookie, revokeAuthV1Session } from "@/lib/auth/auth-v1-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  try {
    await revokeAuthV1Session(request);
  } catch {
    return NextResponse.json({ error: "Session could not be revoked." }, { status: 503 });
  }
  const response = NextResponse.json({ ok: true });
  clearAuthV1SessionCookie(response);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
