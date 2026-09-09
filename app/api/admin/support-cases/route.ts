import { createAdminSupabaseClient, listSupportCases } from "@/lib/api/admin-deals";
import { adminApiJson, requireAdminActor } from "@/lib/api/admin-route";
import { parseSupportCaseFilters } from "@/lib/api/support-api-contract";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireAdminActor(request);
  if (!actor.ok) return adminApiJson({ error: actor.error }, { status: actor.status });
  const filters = parseSupportCaseFilters(request.url);
  if (!filters.ok) return adminApiJson({ error: filters.error }, { status: filters.status });
  try {
    const result = await listSupportCases(createAdminSupabaseClient(), filters.value);
    if (!result.ok) return adminApiJson({ error: result.error }, { status: result.status });
    return adminApiJson({ cases: result.value });
  } catch {
    console.error("Admin support-case list failed.");
    return adminApiJson(
      { error: { code: "internal_error", message: "Failed to list support cases." } },
      { status: 500 },
    );
  }
}
