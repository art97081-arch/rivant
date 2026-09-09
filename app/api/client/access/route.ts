import { clientApiJson, requireClientActor } from "@/lib/api/client-route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireClientActor(request);
  if (!actor.ok) return clientApiJson({ authenticated: false });
  return clientApiJson({ authenticated: true });
}
