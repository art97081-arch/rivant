import { clientApiJson, requireClientActor } from "@/lib/api/client-route";
import { readClientAccount } from "@/lib/api/client-read-model";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireClientActor(request);
  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });
  if (actor.value.authPath !== "auth_v1") {
    return clientApiJson({ error: "Client Auth v1 is required for account data." }, { status: 403 });
  }

  try {
    const result = await readClientAccount(createSupabaseServiceRoleClient(), actor.value);
    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });
    return clientApiJson({ account: result.value });
  } catch {
    return clientApiJson({ error: "Client account is temporarily unavailable." }, { status: 503 });
  }
}
