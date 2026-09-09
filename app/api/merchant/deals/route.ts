import { createMerchantSupabaseClient, listMerchantDeals } from "@/lib/api/merchant-deals";
import { merchantApiJson, requireMerchantActor } from "@/lib/api/merchant-route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireMerchantActor(request);
  if (!actor.ok) return merchantApiJson({ error: actor.error }, { status: actor.status });

  try {
    const result = await listMerchantDeals(createMerchantSupabaseClient(), actor.value.subjectId);
    if (!result.ok) return merchantApiJson({ error: result.error }, { status: result.status });
    return merchantApiJson({ deals: result.value });
  } catch {
    console.error("Merchant deal list failed.");
    return merchantApiJson(
      { error: { code: "internal_error", message: "Failed to list merchant deals." } },
      { status: 500 },
    );
  }
}
