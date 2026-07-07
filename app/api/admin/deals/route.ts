import { NextResponse } from "next/server";

import { createAdminSupabaseClient, listAdminDeals } from "@/lib/api/admin-deals";

export const runtime = "nodejs";

export async function GET() {
  try {
    const result = await listAdminDeals(createAdminSupabaseClient());

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deals: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list admin deals.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
