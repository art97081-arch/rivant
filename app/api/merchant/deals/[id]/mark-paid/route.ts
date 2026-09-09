import { createMerchantSupabaseClient, markMerchantFiatSent } from "@/lib/api/merchant-deals";
import { merchantApiJson, requireMerchantMutation } from "@/lib/api/merchant-route";

export const runtime = "nodejs";

type MerchantMarkPaidRouteContext = { params: Promise<{ id: string }> };

/** Compatibility alias for the old UI. It executes the v1 RPC and cannot bypass payout-plan checks. */
export async function POST(request: Request, context: MerchantMarkPaidRouteContext) {
  const mutation = await requireMerchantMutation(request);
  if (!mutation.ok) return merchantApiJson({ error: mutation.error }, { status: mutation.status });

  const { id } = await context.params;
  try {
    const result = await markMerchantFiatSent(
      createMerchantSupabaseClient(),
      id,
      mutation.value.actor.subjectId,
      mutation.value.requestId,
    );
    if (!result.ok) return merchantApiJson({ error: result.error }, { status: result.status });
    return merchantApiJson({ deal: result.value });
  } catch {
    console.error("Merchant fiat-sent compatibility action failed.");
    return merchantApiJson(
      { error: { code: "internal_error", message: "Failed to mark fiat sent." } },
      { status: 500 },
    );
  }
}
