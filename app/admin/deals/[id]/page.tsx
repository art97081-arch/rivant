import { AdminDealRoom } from "@/components/control/admin-deal-room";

export default async function AdminDealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminDealRoom dealId={id} />;
}
