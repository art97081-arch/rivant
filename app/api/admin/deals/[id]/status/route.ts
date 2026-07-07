import { NextResponse } from "next/server";

import { createAdminSupabaseClient, parseAdminStatusPayload, updateAdminDealStatus } from "@/lib/api/admin-deals";

export const runtime = "nodejs";

type StatusRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: StatusRouteContext) {
  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parseAdminStatusPayload(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  const { id } = await context.params;

  try {
    const result = await updateAdminDealStatus(createAdminSupabaseClient(), id, parsed.value.status, parsed.value.note);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update deal status.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
