import { createMerchantSupabaseClient, readMerchantDeal } from "@/lib/api/merchant-deals";
import { merchantApiJson, requireMerchantActor } from "@/lib/api/merchant-route";

export const runtime = "nodejs";

type MerchantDealRouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: MerchantDealRouteContext) {
  const actor = await requireMerchantActor(request);
  if (!actor.ok) return merchantApiJson({ error: actor.error }, { status: actor.status });

  const { id } = await context.params;
  try {
    const result = await readMerchantDeal(createMerchantSupabaseClient(), id, actor.value.subjectId);
    if (!result.ok) return merchantApiJson({ error: result.error }, { status: result.status });
    return merchantApiJson({ deal: result.value });
  } catch {
    console.error("Merchant deal read failed.");
    return merchantApiJson(
      { error: { code: "internal_error", message: "Failed to read merchant deal." } },
      { status: 500 },
    );
  }
}
