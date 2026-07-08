import { NextResponse } from "next/server";

import { createMerchantSupabaseClient, getMerchantIdFromRequest, markMerchantDealPaid } from "@/lib/api/merchant-deals";

export const runtime = "nodejs";

type MerchantMarkPaidRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: MerchantMarkPaidRouteContext) {
  const { id } = await context.params;
  const merchantId = getMerchantIdFromRequest(request);

  if (!merchantId) {
    return NextResponse.json(
      { error: "merchantId query param or x-rivant-merchant-id header is required for beta merchant actions." },
      { status: 400 },
    );
  }

  try {
    const result = await markMerchantDealPaid(createMerchantSupabaseClient(), id, merchantId);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to mark merchant deal paid.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
