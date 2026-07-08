import { NextResponse } from "next/server";

import { confirmDealRubReceived, createDealsSupabaseClient, getClientIdFromRequest } from "@/lib/api/deals";

export const runtime = "nodejs";

type ConfirmRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: ConfirmRouteContext) {
  const { id } = await context.params;
  const clientId = getClientIdFromRequest(request);

  if (!clientId) {
    return NextResponse.json(
      {
        error:
          "clientId query param or x-rivant-client-id header is required for beta confirm. This is not production auth.",
      },
      { status: 400 },
    );
  }

  try {
    const result = await confirmDealRubReceived(createDealsSupabaseClient(), id, clientId);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to confirm RUB receipt.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
