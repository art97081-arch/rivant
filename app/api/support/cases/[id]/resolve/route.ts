import { createAdminSupabaseClient, resolveSupportAsRole } from "@/lib/api/admin-deals";
import { parseSupportResolvePayload } from "@/lib/api/support-api-contract";
import { requireSupportMutation, supportApiJson } from "@/lib/api/support-route";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const mutation = await requireSupportMutation(request);
  if (!mutation.ok) return supportApiJson({ error: mutation.error }, { status: mutation.status });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return supportApiJson(
      { error: { code: "invalid_request", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }
  const { id } = await context.params;
  const payloadWithCaseId =
    typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? { ...(payload as Record<string, unknown>), supportCaseId: id }
      : payload;
  const parsed = parseSupportResolvePayload(payloadWithCaseId);
  if (!parsed.ok) return supportApiJson({ error: parsed.error }, { status: parsed.status });
  try {
    const result = await resolveSupportAsRole(
      createAdminSupabaseClient(),
      parsed.value.dealId,
      mutation.value.actor.subjectId,
      mutation.value.requestId,
      parsed.value,
    );
    if (!result.ok) return supportApiJson({ error: result.error }, { status: result.status });
    return supportApiJson(result.value);
  } catch {
    console.error("Support case resolution failed.");
    return supportApiJson(
      { error: { code: "internal_error", message: "Failed to resolve support case." } },
      { status: 500 },
    );
  }
}
