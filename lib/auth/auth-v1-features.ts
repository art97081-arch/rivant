import "server-only";

import { resolveAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features-core";

const authV1ClientFeatures = resolveAuthV1ClientFeatures(process.env);

export function getAuthV1ClientFeatures() {
  return authV1ClientFeatures;
}
