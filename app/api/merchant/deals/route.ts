import { NextResponse } from "next/server";

import { createMerchantSupabaseClient, getMerchantIdFromRequest, listMerchantDeals } from "@/lib/api/merchant-deals";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const merchantId = getMerchantIdFromRequest(request);

  if (!merchantId) {
    return NextResponse.json(
      { error: "merchantId query param or x-rivant-merchant-id header is required for beta merchant deal reads." },
      { status: 400 },
    );
  }

  try {
    const result = await listMerchantDeals(createMerchantSupabaseClient(), merchantId);

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deals: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list merchant deals.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
