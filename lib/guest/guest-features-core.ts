import { isGuestDealsRequested } from "./guest-session-core.ts";

export type GuestFeatureState = {
  requested: boolean;
  available: boolean;
  missing: readonly string[];
};

function hasValue(value: string | undefined) {
  return Boolean(value?.trim());
}

function isSupabaseUrl(value: string | undefined) {
  if (!value?.trim()) return false;
  try {
    const url = new URL(value.trim());
    const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    return (url.protocol === "https:" || localHttp) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isEncryptionKey(value: string | undefined) {
  if (!value?.trim()) return false;
  try {
    return Buffer.from(value.trim(), "base64").byteLength === 32;
  } catch {
    return false;
  }
}

export function resolveGuestDealFeature(env: Readonly<Record<string, string | undefined>>): GuestFeatureState {
  const requested = isGuestDealsRequested(env);
  if (!requested) return { requested: false, available: false, missing: [] };

  const missing: string[] = [];
  if (!isSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL)) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!hasValue(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!hasValue(env.SUPABASE_SERVICE_ROLE_KEY)) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!isEncryptionKey(env.GUEST_CONTACT_ENCRYPTION_KEY)) missing.push("GUEST_CONTACT_ENCRYPTION_KEY");
  if (env.GUEST_SUPABASE_ANONYMOUS_ENABLED?.trim() !== "true") missing.push("GUEST_SUPABASE_ANONYMOUS_ENABLED");

  return { requested, available: missing.length === 0, missing };
}
