import { clientApiJson, requireClientDealActor, requireSameOrigin } from "@/lib/api/client-route";
import { createDealsSupabaseClient, getRequestIdFromRequest, reportDealUsdtSent } from "@/lib/api/deals";

export const runtime = "nodejs";

type ReportUsdtRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, context: ReportUsdtRouteContext) {
  const { id } = await context.params;
  const actor = await requireClientDealActor(request, id);
  const sameOrigin = requireSameOrigin(request);
  const requestId = getRequestIdFromRequest(request);

  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });
  if (!requestId.ok) return clientApiJson({ error: requestId.error }, { status: requestId.status });

  try {
    const result = await reportDealUsdtSent(createDealsSupabaseClient(), id, actor.value.subjectId, requestId.value);
    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });

    return clientApiJson({ deal: result.value });
  } catch (error) {
    console.error("Client USDT report failed.", error);
    return clientApiJson({ error: "Failed to report USDT transfer." }, { status: 500 });
  }
}
