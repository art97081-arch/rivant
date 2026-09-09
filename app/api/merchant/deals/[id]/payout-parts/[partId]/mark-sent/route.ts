import { parseMarkPartSentPayload } from "@/lib/api/merchant-api-contract";
import { createMerchantSupabaseClient, markMerchantPayoutPartSent } from "@/lib/api/merchant-deals";
import { merchantApiJson, requireMerchantMutation } from "@/lib/api/merchant-route";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; partId: string }> };

export async function POST(request: Request, context: RouteContext) {
  const mutation = await requireMerchantMutation(request);
  if (!mutation.ok) return merchantApiJson({ error: mutation.error }, { status: mutation.status });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return merchantApiJson(
      { error: { code: "invalid_request", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const parsed = parseMarkPartSentPayload(payload);
  if (!parsed.ok) return merchantApiJson({ error: parsed.error }, { status: parsed.status });

  const { id, partId } = await context.params;
  try {
    const result = await markMerchantPayoutPartSent(
      createMerchantSupabaseClient(),
      id,
      mutation.value.actor.subjectId,
      partId,
      mutation.value.requestId,
      parsed.value,
    );
    if (!result.ok) return merchantApiJson({ error: result.error }, { status: result.status });
    return merchantApiJson({ deal: result.value });
  } catch {
    console.error("Merchant payout part update failed.");
    return merchantApiJson(
      { error: { code: "internal_error", message: "Failed to mark payout part sent." } },
      { status: 500 },
    );
  }
}
