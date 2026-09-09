import { createAdminSupabaseClient, listAssignableMerchants } from "@/lib/api/admin-deals";
import { adminApiJson, requireAdminActor } from "@/lib/api/admin-route";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await requireAdminActor(request);
  if (!actor.ok) return adminApiJson({ error: actor.error }, { status: actor.status });
  try {
    const result = await listAssignableMerchants(createAdminSupabaseClient());
    if (!result.ok) return adminApiJson({ error: result.error }, { status: result.status });
    return adminApiJson({ merchants: result.value });
  } catch {
    console.error("Admin merchant directory failed.");
    return adminApiJson({ error: { code: "internal_error", message: "Failed to list merchants." } }, { status: 500 });
  }
}
