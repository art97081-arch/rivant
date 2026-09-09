import { parseAdminDealFilters } from "@/lib/api/admin-api-contract";
import { createAdminSupabaseClient, listAdminDeals } from "@/lib/api/admin-deals";
import { adminApiJson, requireAdminActor } from "@/lib/api/admin-route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireAdminActor(request);
  if (!actor.ok) return adminApiJson({ error: actor.error }, { status: actor.status });
  const filters = parseAdminDealFilters(request.url);
  if (!filters.ok) return adminApiJson({ error: filters.error }, { status: filters.status });
  try {
    const result = await listAdminDeals(createAdminSupabaseClient(), filters.value);
    if (!result.ok) return adminApiJson({ error: result.error }, { status: result.status });
    return adminApiJson(result.value);
  } catch {
    console.error("Admin deal list failed.");
    return adminApiJson({ error: { code: "internal_error", message: "Failed to list deals." } }, { status: 500 });
  }
}
