import { NextResponse } from "next/server";

import { createMerchantSupabaseClient, getMerchantIdFromRequest, readMerchantDeal } from "@/lib/api/merchant-deals";

export const runtime = "nodejs";

type MerchantDealRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(request: Request, context: MerchantDealRouteContext) {
  const { id } = await context.params;
  const merchantId = getMerchantIdFromRequest(request);

  if (!merchantId) {
    return NextResponse.json(
      { error: "merchantId query param or x-rivant-merchant-id header is required for beta merchant deal reads." },
      { status: 400 },
    );
  }

  try {
    const result = await readMerchantDeal(createMerchantSupabaseClient(), id, merchantId);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read merchant deal.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
