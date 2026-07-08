import { NextResponse } from "next/server";

import { createDealInDatabase, createDealsSupabaseClient, parseCreateDealPayload } from "@/lib/api/deals";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parseCreateDealPayload(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    const result = await createDealInDatabase(createDealsSupabaseClient(), parsed.value);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create deal.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
