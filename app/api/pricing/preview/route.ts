import { parsePricingPreviewPayload } from "@/lib/api/client-api-contract";
import { clientApiJson, requireSameOrigin } from "@/lib/api/client-route";
import { createDealsSupabaseClient, readPricingPreview } from "@/lib/api/deals";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return clientApiJson({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parsePricingPreviewPayload(payload);
  if (!parsed.ok) return clientApiJson({ error: parsed.error }, { status: parsed.status });

  try {
    const result = await readPricingPreview(createDealsSupabaseClient(), parsed.value.rubAmount);
    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });
    return clientApiJson({ quote: result.value });
  } catch (error) {
    console.error("Pricing preview failed.", error);
    return clientApiJson({ error: "Pricing preview is temporarily unavailable." }, { status: 500 });
  }
}
