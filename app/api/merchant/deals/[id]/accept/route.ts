import { acceptMerchantDeal, createMerchantSupabaseClient } from "@/lib/api/merchant-deals";
import { merchantApiJson, requireMerchantMutation } from "@/lib/api/merchant-route";

export const runtime = "nodejs";

type MerchantAcceptRouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: MerchantAcceptRouteContext) {
  const mutation = await requireMerchantMutation(request);
  if (!mutation.ok) return merchantApiJson({ error: mutation.error }, { status: mutation.status });

  const { id } = await context.params;
  try {
    const result = await acceptMerchantDeal(
      createMerchantSupabaseClient(),
      id,
      mutation.value.actor.subjectId,
      mutation.value.requestId,
    );
    if (!result.ok) return merchantApiJson({ error: result.error }, { status: result.status });
    return merchantApiJson({ deal: result.value });
  } catch {
    console.error("Merchant deal acceptance failed.");
    return merchantApiJson(
      { error: { code: "internal_error", message: "Failed to accept merchant deal." } },
      { status: 500 },
    );
  }
}
