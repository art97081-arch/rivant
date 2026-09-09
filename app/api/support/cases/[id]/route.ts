import { createAdminSupabaseClient, readSupportCase } from "@/lib/api/admin-deals";
import { requireSupportActor, supportApiJson } from "@/lib/api/support-route";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const actor = await requireSupportActor(request);
  if (!actor.ok) return supportApiJson({ error: actor.error }, { status: actor.status });
  const { id } = await context.params;
  try {
    const result = await readSupportCase(createAdminSupabaseClient(), id);
    if (!result.ok) return supportApiJson({ error: result.error }, { status: result.status });
    return supportApiJson(result.value);
  } catch {
    console.error("Support case read failed.");
    return supportApiJson(
      { error: { code: "internal_error", message: "Failed to read support case." } },
      { status: 500 },
    );
  }
}
