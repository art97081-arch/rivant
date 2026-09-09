import { createAdminSupabaseClient, readSupportCase } from "@/lib/api/admin-deals";
import { adminApiJson, requireAdminActor } from "@/lib/api/admin-route";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const actor = await requireAdminActor(request);
  if (!actor.ok) return adminApiJson({ error: actor.error }, { status: actor.status });
  const { id } = await context.params;
  try {
    const result = await readSupportCase(createAdminSupabaseClient(), id);
    if (!result.ok) return adminApiJson({ error: result.error }, { status: result.status });
    return adminApiJson(result.value);
  } catch {
    console.error("Admin support-case read failed.");
    return adminApiJson(
      { error: { code: "internal_error", message: "Failed to read support case." } },
      { status: 500 },
    );
  }
}
