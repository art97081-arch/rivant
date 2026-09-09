import { NextResponse } from "next/server";

import { inspectStaffInvite } from "@/lib/auth/auth-v1-db";
import { isSameOriginRequest, parseInviteInspection } from "@/lib/auth/auth-v1-contract";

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
  const parsed = parseInviteInspection(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  try {
    const invite = await inspectStaffInvite(parsed.value);
    return NextResponse.json(invite, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Invite is invalid, expired, revoked, or already used." }, { status: 404 });
  }
}
