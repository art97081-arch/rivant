import { NextResponse } from "next/server";

import { requireAuthV1AdminAal2 } from "@/lib/api/admin-route";
import { createStaffInvite, listStaffAuthAdminData } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parseStaffInviteCreation } from "@/lib/auth/auth-v1-contract";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireAuthV1AdminAal2(request);
  if (!actor.ok) return NextResponse.json({ error: actor.error }, { status: actor.status });
  try {
    return NextResponse.json(await listStaffAuthAdminData(), {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch {
    return NextResponse.json({ error: "Team access data could not be loaded." }, { status: 500 });
  }
}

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
  const parsed = parseStaffInviteCreation(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  try {
    const invite = await createStaffInvite(
      actor.value.subjectId,
      actor.value.sessionId,
      parsed.value.role,
      parsed.value.lifetimeHours,
    );
    return NextResponse.json({ invite }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Invite could not be created." }, { status: 409 });
  }
}
