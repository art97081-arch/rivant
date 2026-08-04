import { SupportCaseRoom } from "@/components/control/support-control-center";

export default async function SupportCenterCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupportCaseRoom actorRole="support" caseId={id} />;
}
