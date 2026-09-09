import { clientApiJson, requireClientDealActor, requireSameOrigin } from "@/lib/api/client-route";
import { confirmDealRubReceived, createDealsSupabaseClient, getRequestIdFromRequest } from "@/lib/api/deals";

export const runtime = "nodejs";

type ConfirmRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: ConfirmRouteContext) {
  const { id } = await context.params;
  const actor = await requireClientDealActor(request, id);
  const sameOrigin = requireSameOrigin(request);
  const requestId = getRequestIdFromRequest(request);

  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });
  if (!requestId.ok) return clientApiJson({ error: requestId.error }, { status: requestId.status });

  try {
    const result = await confirmDealRubReceived(
      createDealsSupabaseClient(),
      id,
      actor.value.subjectId,
      requestId.value,
    );

    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });

    return clientApiJson({ deal: result.value });
  } catch (error) {
    console.error("Client RUB confirmation failed.", error);
    return clientApiJson({ error: "Failed to confirm RUB receipt." }, { status: 500 });
  }
}
