import { clientApiJson, requireClientDealActor, requireSameOrigin } from "@/lib/api/client-route";
import {
  createDealsSupabaseClient,
  getRequestIdFromRequest,
  openDealSupportCase,
  parseSupportCasePayload,
} from "@/lib/api/deals";

export const runtime = "nodejs";

type SupportRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: SupportRouteContext) {
  const { id } = await context.params;
  const actor = await requireClientDealActor(request, id);
  const sameOrigin = requireSameOrigin(request);
  const requestId = getRequestIdFromRequest(request);

  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });
  if (!requestId.ok) return clientApiJson({ error: requestId.error }, { status: requestId.status });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return clientApiJson({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parseSupportCasePayload(payload);
  if (!parsed.ok) return clientApiJson({ error: parsed.error }, { status: parsed.status });

  try {
    const result = await openDealSupportCase(
      createDealsSupabaseClient(),
      id,
      actor.value.subjectId,
      requestId.value,
      parsed.value,
    );
    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });

    return clientApiJson(result.value, { status: 201 });
  } catch (error) {
    console.error("Client support case creation failed.", error);
    return clientApiJson({ error: "Failed to open support case." }, { status: 500 });
  }
}
