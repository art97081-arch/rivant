import { createAdminSupabaseClient, reviewSupportCase } from "@/lib/api/admin-deals";
import { parseSupportReviewPayload } from "@/lib/api/support-api-contract";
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
  const parsed = parseSupportReviewPayload(payload);
  if (!parsed.ok) return supportApiJson({ error: parsed.error }, { status: parsed.status });
  const { id } = await context.params;
  try {
    const result = await reviewSupportCase(
      createAdminSupabaseClient(),
      parsed.value.dealId,
      id,
      mutation.value.actor.subjectId,
      mutation.value.requestId,
    );
    if (!result.ok) return supportApiJson({ error: result.error }, { status: result.status });
    return supportApiJson(result.value);
  } catch {
    console.error("Support case review failed.");
    return supportApiJson(
      { error: { code: "internal_error", message: "Failed to review support case." } },
      { status: 500 },
    );
  }
}
