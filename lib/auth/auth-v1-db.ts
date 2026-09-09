import "server-only";

import type { User } from "@supabase/supabase-js";

import { type ClosedRole, normalizeLoginIdentifier } from "@/lib/auth/auth-v1-contract";
import { authEmailForLogin, generateSecureToken, hashAuthToken, readProfileAuthState } from "@/lib/auth/auth-v1-server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

async function deleteAuthUserQuietly(userId: string) {
  const supabase = createSupabaseServiceRoleClient();
  await supabase.auth.admin.deleteUser(userId);
}

export async function upsertClientIdentity(input: {
  provider: "telegram" | "email" | "phone";
  providerSubject: string;
  authUserId: string;
  displayName: string | null;
}) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_upsert_client_identity", {
    p_provider: input.provider,
    p_provider_subject: input.providerSubject,
    p_auth_user_id: input.authUserId,
    p_display_name: input.displayName,
  });
  if (result.error || !result.data || typeof result.data !== "object") {
    throw new Error("Client identity could not be mapped.");
  }
  const profileId = (result.data as { profile_id?: unknown }).profile_id;
  if (typeof profileId !== "string" || profileId !== input.authUserId) {
    throw new Error("Client identity mapping is invalid.");
  }
  return { profileId };
}

export async function inspectStaffInvite(inviteToken: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_inspect_staff_invite", { p_token_hash: hashAuthToken(inviteToken) });
  const data = result.data as { role?: unknown; expires_at?: unknown } | null;
  if (
    result.error ||
    !data ||
    (data.role !== "merchant" && data.role !== "support" && data.role !== "admin") ||
    typeof data.expires_at !== "string"
  ) {
    throw new Error("Invite is invalid, expired, revoked, or already used.");
  }
  return { role: data.role, expiresAt: data.expires_at };
}

export async function createStaffRegistration(input: { inviteToken: string; login: string; password: string }) {
  const supabase = createSupabaseServiceRoleClient();
  const created = await supabase.auth.admin.createUser({
    email: authEmailForLogin(input.login),
    password: input.password,
    email_confirm: true,
    user_metadata: { auth_v1_kind: "closed_role_pending" },
  });
  if (created.error || !created.data.user) throw new Error("Closed-role credentials could not be created.");

  try {
    const registration = await supabase.rpc("auth_v1_register_staff", {
      p_token_hash: hashAuthToken(input.inviteToken),
      p_user_id: created.data.user.id,
      p_login_identifier: normalizeLoginIdentifier(input.login),
    });
    if (registration.error) throw new Error("Invite is invalid, expired, revoked, or already used.");
    const data = registration.data as { role?: unknown } | null;
    if (!data || (data.role !== "merchant" && data.role !== "support" && data.role !== "admin")) {
      throw new Error("Invite role is invalid.");
    }
    return { user: created.data.user, role: data.role };
  } catch (error) {
    await deleteAuthUserQuietly(created.data.user.id);
    throw error;
  }
}

export async function assertCredentialLogin(user: User, identifier: string, zone: "merchant" | "staff") {
  const state = await readProfileAuthState(user.id);
  if (!state || state.loginIdentifier !== normalizeLoginIdentifier(identifier)) {
    throw new Error("Credentials are not authorized for this account.");
  }
  if (zone === "merchant" && state.profile.role !== "merchant") {
    throw new Error("Credentials are not authorized for this zone.");
  }
  if (zone === "staff" && state.profile.role !== "admin" && state.profile.role !== "support") {
    throw new Error("Credentials are not authorized for this zone.");
  }
  if (state.accountStatus === "suspended") throw new Error("Account is suspended.");
  return state;
}

export async function markProfileMfaVerified(profileId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_mark_mfa_verified", { p_profile_id: profileId });
  if (result.error || typeof result.data !== "string") throw new Error("MFA state could not be recorded.");
  return result.data;
}

export async function createStaffInvite(
  adminId: string,
  adminSessionId: string,
  role: ClosedRole,
  lifetimeHours: number,
) {
  const rawToken = generateSecureToken();
  const expiresAt = new Date(Date.now() + lifetimeHours * 60 * 60 * 1000).toISOString();
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_create_staff_invite", {
    p_admin_id: adminId,
    p_admin_session_id: adminSessionId,
    p_token_hash: hashAuthToken(rawToken),
    p_role: role,
    p_expires_at: expiresAt,
    p_metadata: { source: "admin_access_center" },
  });
  if (result.error || typeof result.data !== "string") throw new Error("Staff invite could not be created.");
  return { id: result.data, token: rawToken, role, expiresAt };
}

export async function revokeStaffInvite(adminId: string, adminSessionId: string, inviteId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_revoke_staff_invite", {
    p_admin_id: adminId,
    p_admin_session_id: adminSessionId,
    p_invite_id: inviteId,
  });
  if (result.error) throw new Error("Staff invite could not be revoked.");
}

export async function activateStaff(adminId: string, adminSessionId: string, subjectId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_activate_staff", {
    p_admin_id: adminId,
    p_admin_session_id: adminSessionId,
    p_subject_id: subjectId,
  });
  if (result.error) throw new Error("Staff account is not eligible for activation.");
}

export async function suspendStaff(adminId: string, adminSessionId: string, subjectId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_suspend_staff", {
    p_admin_id: adminId,
    p_admin_session_id: adminSessionId,
    p_subject_id: subjectId,
  });
  if (result.error) throw new Error("Staff account could not be suspended.");
}

export async function reactivateStaff(adminId: string, adminSessionId: string, subjectId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("auth_v1_reactivate_staff", {
    p_admin_id: adminId,
    p_admin_session_id: adminSessionId,
    p_subject_id: subjectId,
  });
  if (result.error) throw new Error("Staff account could not be reactivated.");
}

export async function listStaffAuthAdminData() {
  const supabase = createSupabaseServiceRoleClient();
  const [accountsResult, invitesResult] = await Promise.all([
    supabase
      .from("staff_auth_accounts")
      .select(
        "profile_id, invite_id, login_identifier, role, status, mfa_required, mfa_verified_at, activated_at, suspended_at, is_bootstrap_root, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("staff_invites")
      .select("id, role, expires_at, used_at, revoked_at, created_by, created_at")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  if (accountsResult.error || invitesResult.error) throw new Error("Staff auth data could not be loaded.");
  const invites = invitesResult.data ?? [];
  const inviteById = new Map(invites.map((invite) => [invite.id, invite]));
  return {
    invites: invites.map((invite) => ({
      id: invite.id,
      role: invite.role as ClosedRole,
      expiresAt: invite.expires_at,
      usedAt: invite.used_at,
      revokedAt: invite.revoked_at,
      createdBy: invite.created_by,
      createdAt: invite.created_at,
    })),
    accounts: (accountsResult.data ?? []).map((account) => {
      const invite = account.invite_id ? inviteById.get(account.invite_id) : null;
      return {
        profileId: account.profile_id,
        login: account.login_identifier,
        role: account.role as ClosedRole,
        status: account.status as "pending_mfa" | "pending_activation" | "active" | "suspended",
        mfaRequired: account.mfa_required,
        mfaVerified: Boolean(account.mfa_verified_at),
        mfaVerifiedAt: account.mfa_verified_at,
        activatedAt: account.activated_at,
        suspendedAt: account.suspended_at,
        isBootstrapRoot: account.is_bootstrap_root,
        registeredAt: account.created_at,
        inviteId: account.invite_id,
        inviteIssuer: invite?.created_by ?? null,
      };
    }),
  };
}
