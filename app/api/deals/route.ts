import { resolveCreateRequestId } from "@/lib/api/client-api-contract";
import { clientApiJson, requireClientActor, requireSameOrigin } from "@/lib/api/client-route";
import { createDealInDatabase, createDealsSupabaseClient, parseCreateDealPayload } from "@/lib/api/deals";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const actor = await requireClientActor(request);
  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });

  const sameOrigin = requireSameOrigin(request);
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });

  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return clientApiJson({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parseCreateDealPayload(payload);
  if (!parsed.ok) return clientApiJson({ error: parsed.error }, { status: parsed.status });

  const requestId = resolveCreateRequestId(request.headers.get("idempotency-key"), parsed.value.requestId);
  if (!requestId.ok) return clientApiJson({ error: requestId.error }, { status: requestId.status });

  try {
    const result = await createDealInDatabase(
      createDealsSupabaseClient(),
      parsed.value,
      actor.value.subjectId,
      requestId.value,
    );

    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });

    return clientApiJson({ deal: result.value }, { status: 201 });
  } catch (error) {
    console.error("Client deal creation failed.", error);
    return clientApiJson({ error: "Failed to create deal." }, { status: 500 });
  }
}
