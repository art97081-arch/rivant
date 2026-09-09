import { clientApiJson, requireClientActor } from "@/lib/api/client-route";
import { listClientDeals } from "@/lib/api/client-read-model";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const runtime = "nodejs";

function parsePageValue(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^\d+$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= max ? parsed : null;
}

export async function GET(request: Request) {
  const actor = await requireClientActor(request);
  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });

  const url = new URL(request.url);
  const offset = parsePageValue(url.searchParams.get("offset"), 0, 100_000);
  const limit = parsePageValue(url.searchParams.get("limit"), 20, 50);
  if (offset === null || limit === null || limit < 1) {
    return clientApiJson({ error: "Pagination parameters are invalid." }, { status: 400 });
  }

  try {
    const result = await listClientDeals(createSupabaseServiceRoleClient(), actor.value.subjectId, offset, limit);
    if (!result.ok) return clientApiJson({ error: result.error }, { status: result.status });
    return clientApiJson(result.value);
  } catch {
    return clientApiJson({ error: "Client deals are temporarily unavailable." }, { status: 503 });
  }
}
