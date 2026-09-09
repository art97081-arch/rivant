export type AuthV1FeatureEnvironment = Readonly<Record<string, string | undefined>>;

export type AuthV1FeatureState = {
  requested: boolean;
  available: boolean;
  missing: readonly string[];
};

export type AuthV1ClientFeatureState = {
  email: AuthV1FeatureState;
  phone: AuthV1FeatureState;
  telegram: AuthV1FeatureState;
};

const MIN_SECRET_BYTES = 32;

function isEnabled(value: string | undefined) {
  return value?.trim() === "true";
}

function hasValue(value: string | undefined) {
  return Boolean(value?.trim());
}

function hasStrongSecret(value: string | undefined) {
  return Buffer.byteLength(value ?? "", "utf8") >= MIN_SECRET_BYTES;
}

function isCanonicalAppOrigin(value: string | undefined) {
  if (!value?.trim()) return false;
  try {
    const origin = new URL(value.trim());
    const localHttp = origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname);
    return (
      (origin.protocol === "https:" || localHttp) &&
      origin.pathname === "/" &&
      !origin.search &&
      !origin.hash &&
      !origin.username &&
      !origin.password
    );
  } catch {
    return false;
  }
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

function featureState(requested: boolean, missing: string[]): AuthV1FeatureState {
  return { requested, available: requested && missing.length === 0, missing };
}

function sharedClientAuthMissing(env: AuthV1FeatureEnvironment) {
  const missing: string[] = [];
  if (!isSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL)) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!hasValue(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!hasValue(env.SUPABASE_SERVICE_ROLE_KEY)) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!isCanonicalAppOrigin(env.AUTH_V1_APP_ORIGIN)) missing.push("AUTH_V1_APP_ORIGIN");
  if (!hasStrongSecret(env.AUTH_V1_SESSION_SECRET)) missing.push("AUTH_V1_SESSION_SECRET");
  if (!hasStrongSecret(env.AUTH_V1_LOGIN_PEPPER)) missing.push("AUTH_V1_LOGIN_PEPPER");
  return missing;
}

export function resolveAuthV1ClientFeatures(env: AuthV1FeatureEnvironment): AuthV1ClientFeatureState {
  const emailRequested = isEnabled(env.CLIENT_EMAIL_AUTH_ENABLED);
  const phoneRequested = isEnabled(env.CLIENT_PHONE_AUTH_ENABLED);
  const telegramRequested = isEnabled(env.CLIENT_TELEGRAM_AUTH_ENABLED);
  const sharedMissing = sharedClientAuthMissing(env);

  const emailMissing = emailRequested ? [...sharedMissing] : [];
  const phoneMissing = phoneRequested ? [...sharedMissing] : [];
  const telegramMissing = telegramRequested ? [...sharedMissing] : [];

  if (phoneRequested && !isEnabled(env.AUTH_V1_PHONE_SMS_CONFIGURED)) {
    phoneMissing.push("AUTH_V1_PHONE_SMS_CONFIGURED");
  }

  if (telegramRequested) {
    if (!hasStrongSecret(env.AUTH_V1_OIDC_STATE_SECRET)) telegramMissing.push("AUTH_V1_OIDC_STATE_SECRET");
    if (!/^custom:[a-z0-9][a-z0-9:-]{1,48}$/u.test(env.SUPABASE_TELEGRAM_OIDC_PROVIDER?.trim() ?? "")) {
      telegramMissing.push("SUPABASE_TELEGRAM_OIDC_PROVIDER");
    }
    if (!hasValue(env.AUTH_V1_TELEGRAM_OIDC_CLIENT_ID)) telegramMissing.push("AUTH_V1_TELEGRAM_OIDC_CLIENT_ID");
    if (!hasValue(env.AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET)) {
      telegramMissing.push("AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET");
    }
  }

  return {
    email: featureState(emailRequested, emailMissing),
    phone: featureState(phoneRequested, phoneMissing),
    telegram: featureState(telegramRequested, telegramMissing),
  };
}
