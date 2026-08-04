import { SupportCaseRoom } from "@/components/control/support-control-center";

export default async function AdminSupportCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupportCaseRoom actorRole="admin" caseId={id} />;
}
