import { clientApiJson, requireClientActor } from "@/lib/api/client-route";
import { createDealsSupabaseClient, readDealFromDatabase } from "@/lib/api/deals";

export const runtime = "nodejs";

type DealRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(request: Request, context: DealRouteContext) {
  const { id } = await context.params;
  const actor = requireClientActor(request);

  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });

  try {
    const result = await readDealFromDatabase(createDealsSupabaseClient(), id, actor.value.subjectId);

    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });

    return clientApiJson({ deal: result.value });
  } catch (error) {
    console.error("Client deal read failed.", error);
    return clientApiJson({ error: "Failed to read deal." }, { status: 500 });
  }
}
