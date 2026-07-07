import { NextResponse } from "next/server";

import { assignAdminDealMerchant, createAdminSupabaseClient, parseAssignPayload } from "@/lib/api/admin-deals";

export const runtime = "nodejs";

type AssignRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: AssignRouteContext) {
  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parseAssignPayload(payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  const { id } = await context.params;

  try {
    const result = await assignAdminDealMerchant(
      createAdminSupabaseClient(),
      id,
      parsed.value.merchantId,
      parsed.value.paymentMethodId,
    );

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return NextResponse.json({ deal: result.value });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to assign merchant.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
