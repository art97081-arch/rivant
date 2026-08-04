import {
  adminApiError,
  isUuid,
  parseResolveSupportPayload,
  type ApiResult,
  type ResolveSupportInput,
} from "./admin-api-contract.ts";

export type SupportCaseFilters = { status?: "open" | "in_review" | "resolved" | "rejected"; limit: number };

export function parseSupportReviewPayload(payload: unknown): ApiResult<{ dealId: string }> {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload) ||
    Object.keys(payload).some((key) => key !== "dealId")
  ) {
    return adminApiError(400, "invalid_request", "Request body must contain only dealId.");
  }
  const dealId = (payload as Record<string, unknown>).dealId;
  if (!isUuid(dealId)) return adminApiError(400, "invalid_request", "dealId must be a UUID.");
  return { ok: true, value: { dealId } };
}

export function parseSupportCaseFilters(url: string): ApiResult<SupportCaseFilters> {
  const params = new URL(url).searchParams;
  if ([...params.keys()].some((key) => !["status", "limit"].includes(key))) {
    return adminApiError(400, "invalid_request", "Unsupported support case filter.");
  }
  const status = params.get("status") ?? undefined;
  if (status && !["open", "in_review", "resolved", "rejected"].includes(status)) {
    return adminApiError(400, "invalid_request", "status is invalid.");
  }
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return adminApiError(400, "invalid_request", "limit must be an integer from 1 to 100.");
  }
  return { ok: true, value: { ...(status ? { status: status as SupportCaseFilters["status"] } : {}), limit } };
}

export function parseSupportResolvePayload(payload: unknown): ApiResult<ResolveSupportInput & { dealId: string }> {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return adminApiError(400, "invalid_request", "Request body must be a JSON object.");
  }
  const record = payload as Record<string, unknown>;
  const allowed = new Set(["dealId", "supportCaseId", "resolution", "reason", "targetStatus", "adminOverride"]);
  if (Object.keys(record).some((key) => !allowed.has(key))) {
    return adminApiError(400, "invalid_request", "Request body contains unsupported fields.");
  }
  if (!isUuid(record.dealId)) return adminApiError(400, "invalid_request", "dealId must be a UUID.");
  const parsed = parseResolveSupportPayload({
    supportCaseId: record.supportCaseId,
    resolution: record.resolution,
    reason: record.reason,
    targetStatus: record.targetStatus,
    adminOverride: record.adminOverride,
  });
  if (!parsed.ok) return parsed;
  if (parsed.value.adminOverride) return adminApiError(403, "forbidden", "Support cannot use admin override.");
  return { ok: true, value: { ...parsed.value, dealId: record.dealId } };
}
