import { NextResponse } from "next/server";

import { requireAuthV1AdminAal2 } from "@/lib/api/admin-route";
import { activateStaff } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parseUuidPayload } from "@/lib/auth/auth-v1-contract";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const actor = await requireAuthV1AdminAal2(request);
  if (!actor.ok) return NextResponse.json({ error: actor.error }, { status: actor.status });
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = parseUuidPayload(payload, "subjectId");
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  try {
    await activateStaff(actor.value.subjectId, actor.value.sessionId, parsed.value);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Account is not eligible for activation." }, { status: 409 });
  }
}
