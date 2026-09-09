import "server-only";

import { resolveGuestDealFeature } from "@/lib/guest/guest-features-core";

const guestDealFeature = resolveGuestDealFeature(process.env);

export function getGuestDealFeature() {
  return guestDealFeature;
}
