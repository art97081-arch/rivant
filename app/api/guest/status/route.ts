import { NextResponse } from "next/server";

import { getGuestDealFeature } from "@/lib/guest/guest-features";

export const runtime = "nodejs";

export function GET() {
  const feature = getGuestDealFeature();
  return NextResponse.json(
    { enabled: feature.available },
    { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
  );
}
