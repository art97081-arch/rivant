import { StaffRegister } from "@/components/auth/staff-register";

export default async function StaffRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string | string[] }>;
}) {
  const rawInvite = (await searchParams).invite;
  const invite = typeof rawInvite === "string" ? rawInvite : "";
  return <StaffRegister initialInvite={invite} />;
}
