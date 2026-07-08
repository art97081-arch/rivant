import { NextResponse } from "next/server";

import { createDealsSupabaseClient, getClientIdFromRequest, readDealFromDatabase } from "@/lib/api/deals";

export const runtime = "nodejs";

type DealRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(request: Request, context: DealRouteContext) {
  const { id } = await context.params;
  const clientId = getClientIdFromRequest(request);

  if (!clientId) {
    return NextResponse.json(
      { error: "clientId query param or x-rivant-client-id header is required for beta deal reads." },
      { status: 400 },
    );
  }

  try {
    const result = await readDealFromDatabase(createDealsSupabaseClient(), id, clientId);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read deal.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
