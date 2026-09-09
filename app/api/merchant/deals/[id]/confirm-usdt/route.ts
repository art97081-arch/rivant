import { confirmMerchantUsdt, createMerchantSupabaseClient } from "@/lib/api/merchant-deals";
import { merchantApiJson, requireMerchantMutation } from "@/lib/api/merchant-route";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const mutation = await requireMerchantMutation(request);
  if (!mutation.ok) return merchantApiJson({ error: mutation.error }, { status: mutation.status });

  const { id } = await context.params;
  try {
    const result = await confirmMerchantUsdt(
      createMerchantSupabaseClient(),
      id,
      mutation.value.actor.subjectId,
      mutation.value.requestId,
    );
    if (!result.ok) return merchantApiJson({ error: result.error }, { status: result.status });
    return merchantApiJson({ deal: result.value });
  } catch {
    console.error("Merchant USDT confirmation failed.");
    return merchantApiJson(
      { error: { code: "internal_error", message: "Failed to confirm USDT receipt." } },
      { status: 500 },
    );
  }
}
