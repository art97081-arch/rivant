import { createAdminSupabaseClient, listSupportCases } from "@/lib/api/admin-deals";
import { parseSupportCaseFilters } from "@/lib/api/support-api-contract";
import { requireSupportActor, supportApiJson } from "@/lib/api/support-route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireSupportActor(request);
  if (!actor.ok) return supportApiJson({ error: actor.error }, { status: actor.status });
  const filters = parseSupportCaseFilters(request.url);
  if (!filters.ok) return supportApiJson({ error: filters.error }, { status: filters.status });
  try {
    const result = await listSupportCases(createAdminSupabaseClient(), filters.value);
    if (!result.ok) return supportApiJson({ error: result.error }, { status: result.status });
    return supportApiJson({ cases: result.value });
  } catch {
    console.error("Support case list failed.");
    return supportApiJson(
      { error: { code: "internal_error", message: "Failed to list support cases." } },
      { status: 500 },
    );
  }
}
