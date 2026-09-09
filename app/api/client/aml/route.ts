import { clientApiJson, requireClientActor } from "@/lib/api/client-route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireClientActor(request);
  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });

  // AML persistence is not part of the current approved read model. Return an
  // authenticated, honest empty collection rather than demo risk records.
  return clientApiJson({ checks: [] });
}
