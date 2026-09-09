import { parseResolveSupportPayload } from "@/lib/api/admin-api-contract";
import { createAdminSupabaseClient, resolveAdminSupport } from "@/lib/api/admin-deals";
import { adminApiJson, requireAdminMutation } from "@/lib/api/admin-route";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const mutation = await requireAdminMutation(request);
  if (!mutation.ok) return adminApiJson({ error: mutation.error }, { status: mutation.status });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return adminApiJson(
      { error: { code: "invalid_request", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }
  const parsed = parseResolveSupportPayload(payload);
  if (!parsed.ok) return adminApiJson({ error: parsed.error }, { status: parsed.status });
  const { id } = await context.params;
  try {
    const result = await resolveAdminSupport(
      createAdminSupabaseClient(),
      id,
      mutation.value.actor.subjectId,
      mutation.value.requestId,
      parsed.value,
    );
    if (!result.ok) return adminApiJson({ error: result.error }, { status: result.status });
    return adminApiJson(result.value);
  } catch {
    console.error("Admin support resolution failed.");
    return adminApiJson(
      { error: { code: "internal_error", message: "Failed to resolve support case." } },
      { status: 500 },
    );
  }
}
